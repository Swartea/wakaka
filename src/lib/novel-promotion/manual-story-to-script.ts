import { createClipContentMatcher } from '@/lib/novel-promotion/story-to-script/clip-matching'
import type { StoryToScriptClipCandidate } from '@/lib/novel-promotion/story-to-script/orchestrator'

export const MANUAL_STORY_TO_SCRIPT_OUTPUT_TAG = 'task_output_json'

export type ManualStoryToScriptPromptPackage = {
  taskId: string
  outputTag: typeof MANUAL_STORY_TO_SCRIPT_OUTPUT_TAG
  prompt: string
}

export type ManualStoryToScriptDraftClip = {
  id: string
  summary: string
  location: string | null
  characters: string[]
  startText: string
  endText: string
  screenplay: Record<string, unknown>
}

export type ManualStoryToScriptParseResult = {
  taskId: string
  analyzedCharacters: Record<string, unknown>[]
  analyzedLocations: Record<string, unknown>[]
  clips: ManualStoryToScriptDraftClip[]
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  return value as Record<string, unknown>
}

function readNonEmptyString(record: Record<string, unknown>, key: string, label: string): string {
  const raw = record[key]
  if (typeof raw !== 'string') {
    throw new Error(`${label} 缺少字段 ${key}`)
  }
  const value = raw.trim()
  if (!value) {
    throw new Error(`${label} 字段 ${key} 不能为空`)
  }
  return value
}

function readOptionalString(record: Record<string, unknown>, key: string): string | null {
  const value = record[key]
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed || null
}

function toStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  const result: string[] = []
  for (const item of value) {
    if (typeof item !== 'string') continue
    const next = item.trim()
    if (!next) continue
    const key = next.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    result.push(next)
  }
  return result
}

function toObjectArray(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) return []
  return value.filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
}

function dedupeNamedObjects(list: Record<string, unknown>[]): Record<string, unknown>[] {
  const seen = new Set<string>()
  const deduped: Record<string, unknown>[] = []
  for (const item of list) {
    const name = typeof item.name === 'string' ? item.name.trim() : ''
    if (!name) continue
    const key = name.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    deduped.push(item)
  }
  return deduped
}

function extractTaggedOutput(raw: string, tag: string): string {
  const escapedTag = tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const matcher = new RegExp(`<${escapedTag}>\\s*([\\s\\S]*?)\\s*<\\/${escapedTag}>`, 'i')
  const matched = raw.match(matcher)
  if (!matched?.[1]) {
    throw new Error(`模型输出缺少 <${tag}>...</${tag}> 区间`)
  }
  return matched[1]
}

function buildCharacterIntroductionText(params: {
  baseCharacterIntroductions: Array<{ name: string; introduction: string }>
}): string {
  if (params.baseCharacterIntroductions.length === 0) {
    return '暂无已有角色介绍'
  }

  return params.baseCharacterIntroductions
    .map((item, index) => `${index + 1}. ${item.name}: ${item.introduction || '无补充介绍'}`)
    .join('\n')
}

export function createManualStoryToScriptTaskId(prefix = 'story-to-script-manual'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

export function buildManualStoryToScriptPromptPackage(params: {
  taskId: string
  content: string
  baseCharacters: string[]
  baseLocations: string[]
  baseCharacterIntroductions: Array<{ name: string; introduction: string }>
}): ManualStoryToScriptPromptPackage {
  const taskId = params.taskId.trim()
  const outputTag = MANUAL_STORY_TO_SCRIPT_OUTPUT_TAG
  const content = params.content.trim()
  const baseCharactersText = params.baseCharacters.length > 0 ? params.baseCharacters.join('、') : '无'
  const baseLocationsText = params.baseLocations.length > 0 ? params.baseLocations.join('、') : '无'
  const introductionsText = buildCharacterIntroductionText({
    baseCharacterIntroductions: params.baseCharacterIntroductions,
  })

  const prompt = [
    '你是小说转剧本结构化助手。请严格输出可机器解析结果。',
    '',
    '【硬性要求】',
    `1. 必须回显 task_id，且值必须等于 "${taskId}"`,
    `2. 只能输出一个 <${outputTag}>...</${outputTag}> 区块`,
    '3. 标签内部必须是合法 JSON，结构如下（字段名必须一致）：',
    '{',
    `  "task_id": "${taskId}",`,
    '  "analyzedCharacters": [',
    '    { "name": "角色名", "introduction": "角色简介", "aliases": ["别名"] }',
    '  ],',
    '  "analyzedLocations": [',
    '    { "name": "场景名", "summary": "场景简介", "descriptions": ["场景视觉描述"] }',
    '  ],',
    '  "clips": [',
    '    {',
    '      "id": "clip_1",',
    '      "summary": "片段摘要",',
    '      "location": "场景名或空字符串",',
    '      "characters": ["角色A", "角色B"],',
    '      "startText": "原文起始锚点",',
    '      "endText": "原文结束锚点",',
    '      "screenplay": { "scenes": [] }',
    '    }',
    '  ]',
    '}',
    '4. clips 中的 startText/endText 必须可在原文定位，且顺序不交叉。',
    '5. 禁止输出任何标签外文本（解释、前后缀、Markdown 代码块都不允许）。',
    '',
    '【已有资产（用于去重与对齐）】',
    `- 角色库: ${baseCharactersText}`,
    `- 场景库: ${baseLocationsText}`,
    '- 角色介绍:',
    introductionsText,
    '',
    '【原文】',
    '<source_text>',
    content,
    '</source_text>',
    '',
    `现在直接输出 <${outputTag}> JSON </${outputTag}>。`,
  ].join('\n')

  return {
    taskId,
    outputTag,
    prompt,
  }
}

export function parseManualStoryToScriptResponse(params: {
  expectedTaskId: string
  responseText: string
  outputTag?: string
}): ManualStoryToScriptParseResult {
  const outputTag = params.outputTag?.trim() || MANUAL_STORY_TO_SCRIPT_OUTPUT_TAG
  const expectedTaskId = params.expectedTaskId.trim()
  const payloadText = extractTaggedOutput(params.responseText, outputTag)

  let parsedJson: unknown
  try {
    parsedJson = JSON.parse(payloadText)
  } catch {
    throw new Error('模型输出 JSON 不合法，请检查逗号/引号/括号是否完整')
  }

  const root = asRecord(parsedJson)
  if (!root) {
    throw new Error('模型输出 JSON 顶层必须是对象')
  }

  const taskId = readNonEmptyString(root, 'task_id', '输出结果')
  if (taskId !== expectedTaskId) {
    throw new Error(`task_id 不匹配：预期 ${expectedTaskId}，实际 ${taskId}`)
  }

  const analyzedCharacters = dedupeNamedObjects(toObjectArray(root.analyzedCharacters))
  const analyzedLocations = dedupeNamedObjects(toObjectArray(root.analyzedLocations))
  const clipsRaw = root.clips
  if (!Array.isArray(clipsRaw) || clipsRaw.length === 0) {
    throw new Error('输出结果缺少 clips，或 clips 为空数组')
  }

  const seenClipId = new Set<string>()
  const clips: ManualStoryToScriptDraftClip[] = clipsRaw.map((item, index) => {
    const label = `clip_${index + 1}`
    const record = asRecord(item)
    if (!record) {
      throw new Error(`${label} 必须是对象`)
    }

    const rawId = typeof record.id === 'string' ? record.id.trim() : ''
    const clipId = rawId || label
    if (seenClipId.has(clipId)) {
      throw new Error(`${label} 的 id 重复：${clipId}`)
    }
    seenClipId.add(clipId)

    const screenplay = asRecord(record.screenplay)
    if (!screenplay) {
      throw new Error(`${label} 缺少字段 screenplay，或字段不是对象`)
    }

    return {
      id: clipId,
      summary: readNonEmptyString(record, 'summary', label),
      location: readOptionalString(record, 'location'),
      characters: toStringArray(record.characters),
      startText: readNonEmptyString(record, 'startText', label),
      endText: readNonEmptyString(record, 'endText', label),
      screenplay,
    }
  })

  return {
    taskId,
    analyzedCharacters,
    analyzedLocations,
    clips,
  }
}

export function resolveManualStoryToScriptClips(params: {
  content: string
  clips: ManualStoryToScriptDraftClip[]
}): StoryToScriptClipCandidate[] {
  const matcher = createClipContentMatcher(params.content)
  const resolved: StoryToScriptClipCandidate[] = []
  let searchFrom = 0

  for (let index = 0; index < params.clips.length; index += 1) {
    const clip = params.clips[index]
    const label = `clip_${index + 1}`
    const match = matcher.matchBoundary(clip.startText, clip.endText, searchFrom)
    if (!match) {
      throw new Error(`${label} 的 startText/endText 无法在原文定位`)
    }

    const content = params.content.slice(match.startIndex, match.endIndex).trim()
    if (!content) {
      throw new Error(`${label} 匹配到的内容为空`)
    }

    resolved.push({
      id: clip.id,
      startText: clip.startText,
      endText: clip.endText,
      summary: clip.summary,
      location: clip.location,
      characters: clip.characters,
      content,
      matchLevel: match.level,
      matchConfidence: match.confidence,
    })

    searchFrom = match.endIndex
  }

  return resolved
}
