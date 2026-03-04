import type { StoryboardPanel } from '@/lib/storyboard-phases'
import type { ClipPanelsResult } from '@/lib/workers/handlers/script-to-storyboard-helpers'

export const MANUAL_SCRIPT_TO_STORYBOARD_OUTPUT_TAG = 'task_output_json'

export type ManualScriptToStoryboardPromptPackage = {
  taskId: string
  outputTag: typeof MANUAL_SCRIPT_TO_STORYBOARD_OUTPUT_TAG
  prompt: string
}

export type ManualScriptToStoryboardClipSource = {
  clipId: string
  clipOrder: number
  summary: string
  content: string
  characters: string | null
  location: string | null
  screenplay: string | null
}

export type ManualScriptToStoryboardExpectedClip = {
  clipId: string
  clipOrder: number
}

export type ManualScriptToStoryboardPanelRef = {
  clipId: string
  panelIndex: number
}

export type ManualScriptToStoryboardVoiceLine = {
  lineIndex: number
  speaker: string
  content: string
  emotionStrength: number
  matchedPanel: ManualScriptToStoryboardPanelRef | null
}

export type ManualScriptToStoryboardParseResult = {
  taskId: string
  clipPanels: ClipPanelsResult[]
  voiceLines: ManualScriptToStoryboardVoiceLine[]
  panelCount: number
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
  const raw = record[key]
  if (typeof raw !== 'string') return null
  const value = raw.trim()
  return value || null
}

function readNonNegativeInt(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`${label} 必须是非负整数`)
  }
  const next = Math.floor(value)
  if (next < 0) {
    throw new Error(`${label} 必须是非负整数`)
  }
  return next
}

function toStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  const result: string[] = []
  for (const item of value) {
    const raw = typeof item === 'string'
      ? item
      : (typeof item === 'object' && item !== null && typeof (item as { name?: unknown }).name === 'string'
          ? String((item as { name: string }).name)
          : '')
    const trimmed = raw.trim()
    if (!trimmed) continue
    const key = trimmed.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    result.push(trimmed)
  }
  return result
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

function parseScreenplayForPrompt(raw: string | null): unknown {
  if (!raw || !raw.trim()) return null
  try {
    return JSON.parse(raw)
  } catch {
    return raw
  }
}

function parsePhotographyPlan(raw: unknown, label: string): Record<string, string> | undefined {
  if (raw === undefined || raw === null) return undefined
  const plan = asRecord(raw)
  if (!plan) {
    throw new Error(`${label}.photographyPlan 必须是对象`)
  }

  const composition = readOptionalString(plan, 'composition')
  const lighting = readOptionalString(plan, 'lighting')
  const colorPalette = readOptionalString(plan, 'colorPalette') || readOptionalString(plan, 'color_palette')
  const atmosphere = readOptionalString(plan, 'atmosphere')
  const technicalNotes = readOptionalString(plan, 'technicalNotes') || readOptionalString(plan, 'technical_notes')

  const output: Record<string, string> = {}
  if (composition) output.composition = composition
  if (lighting) output.lighting = lighting
  if (colorPalette) output.colorPalette = colorPalette
  if (atmosphere) output.atmosphere = atmosphere
  if (technicalNotes) output.technicalNotes = technicalNotes
  return Object.keys(output).length > 0 ? output : undefined
}

function parsePanelRecord(record: Record<string, unknown>, label: string): StoryboardPanel {
  const panelNumberRaw = record.panel_number
  let panelNumber: number | undefined
  if (panelNumberRaw !== undefined) {
    panelNumber = readNonNegativeInt(panelNumberRaw, `${label}.panel_number`)
    if (panelNumber <= 0) {
      throw new Error(`${label}.panel_number 必须是正整数`)
    }
  }

  const durationRaw = record.duration
  let duration: number | undefined
  if (durationRaw !== undefined && durationRaw !== null) {
    if (typeof durationRaw !== 'number' || !Number.isFinite(durationRaw) || durationRaw <= 0) {
      throw new Error(`${label}.duration 必须是正数`)
    }
    duration = durationRaw
  }

  const actingNotesRaw = record.actingNotes
  let actingNotes: unknown
  if (actingNotesRaw !== undefined && actingNotesRaw !== null) {
    if (typeof actingNotesRaw !== 'object') {
      throw new Error(`${label}.actingNotes 必须是对象或数组`)
    }
    actingNotes = actingNotesRaw
  }

  const shotType = readOptionalString(record, 'shot_type')
  const cameraMove = readOptionalString(record, 'camera_move')
  const videoPrompt = readOptionalString(record, 'video_prompt')
  const location = readOptionalString(record, 'location')
  const sourceText = readNonEmptyString(record, 'source_text', label)
  const description = readNonEmptyString(record, 'description', label)
  const photographyPlan = parsePhotographyPlan(record.photographyPlan, label)
  const characters = toStringArray(record.characters)

  return {
    panel_number: panelNumber,
    description,
    location: location || undefined,
    source_text: sourceText,
    characters,
    shot_type: shotType || undefined,
    camera_move: cameraMove || undefined,
    video_prompt: videoPrompt || undefined,
    duration,
    photographyPlan,
    actingNotes,
  }
}

export function createManualScriptToStoryboardTaskId(prefix = 'script-to-storyboard-manual'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

export function buildManualScriptToStoryboardPromptPackage(params: {
  taskId: string
  clips: ManualScriptToStoryboardClipSource[]
}): ManualScriptToStoryboardPromptPackage {
  const taskId = params.taskId.trim()
  if (!taskId) {
    throw new Error('taskId 不能为空')
  }
  if (!Array.isArray(params.clips) || params.clips.length === 0) {
    throw new Error('clips 不能为空')
  }

  const seen = new Set<string>()
  const clips = params.clips.map((clip, index) => {
    const clipId = clip.clipId.trim()
    if (!clipId) {
      throw new Error(`clip_${index + 1} 缺少 clipId`)
    }
    if (seen.has(clipId)) {
      throw new Error(`clips 中 clipId 重复: ${clipId}`)
    }
    seen.add(clipId)

    const content = clip.content.trim()
    if (!content) {
      throw new Error(`clip_${index + 1} (${clipId}) content 不能为空`)
    }

    return {
      clipId,
      clipOrder: clip.clipOrder,
      summary: clip.summary.trim(),
      content,
      characters: clip.characters,
      location: clip.location,
      screenplay: parseScreenplayForPrompt(clip.screenplay),
    }
  })

  const outputTag = MANUAL_SCRIPT_TO_STORYBOARD_OUTPUT_TAG
  const clipContextText = JSON.stringify(clips, null, 2)

  const prompt = [
    '你是剧本转分镜结构化助手。请严格输出可机器解析结果。',
    '',
    '【硬性要求】',
    `1. 必须回显 task_id，且值必须等于 "${taskId}"`,
    `2. 只能输出一个 <${outputTag}>...</${outputTag}> 区块`,
    '3. 标签内部必须是合法 JSON，对象结构如下（字段名必须一致）：',
    '{',
    `  "task_id": "${taskId}",`,
    '  "clipPanels": [',
    '    {',
    '      "clipId": "片段ID",',
    '      "panels": [',
    '        {',
    '          "panel_number": 1,',
    '          "description": "镜头描述",',
    '          "location": "场景名",',
    '          "source_text": "对应原文片段",',
    '          "characters": ["角色A"],',
    '          "shot_type": "中景",',
    '          "camera_move": "固定",',
    '          "video_prompt": "视频提示词",',
    '          "duration": 4,',
    '          "photographyPlan": {',
    '            "composition": "构图",',
    '            "lighting": "光线",',
    '            "colorPalette": "色彩",',
    '            "atmosphere": "氛围",',
    '            "technicalNotes": "技术要点"',
    '          },',
    '          "actingNotes": [',
    '            { "character": "角色A", "action": "动作", "emotion": "情绪", "notes": "备注" }',
    '          ]',
    '        }',
    '      ]',
    '    }',
    '  ],',
    '  "voiceLines": [',
    '    {',
    '      "lineIndex": 1,',
    '      "speaker": "角色A/旁白",',
    '      "content": "台词内容",',
    '      "emotionStrength": 0.8,',
    '      "matchedPanel": { "clipId": "片段ID", "panelIndex": 0 }',
    '    }',
    '  ]',
    '}',
    '4. clipPanels 必须覆盖所有输入片段，每个 clipId 只出现一次，不得遗漏。',
    '5. matchedPanel.panelIndex 为 0 基索引（对应该 clip 的 panels 数组下标）。',
    '6. 禁止输出任何标签外文本（解释、前后缀、Markdown 代码块都不允许）。',
    '',
    '【片段输入】',
    '<clip_context>',
    clipContextText,
    '</clip_context>',
    '',
    `现在直接输出 <${outputTag}> JSON </${outputTag}>。`,
  ].join('\n')

  return {
    taskId,
    outputTag,
    prompt,
  }
}

export function parseManualScriptToStoryboardResponse(params: {
  expectedTaskId: string
  responseText: string
  expectedClips: ManualScriptToStoryboardExpectedClip[]
  outputTag?: string
}): ManualScriptToStoryboardParseResult {
  const outputTag = params.outputTag?.trim() || MANUAL_SCRIPT_TO_STORYBOARD_OUTPUT_TAG
  const expectedTaskId = params.expectedTaskId.trim()
  const expectedClips = params.expectedClips

  if (!Array.isArray(expectedClips) || expectedClips.length === 0) {
    throw new Error('expectedClips 不能为空')
  }

  const expectedClipMap = new Map<string, ManualScriptToStoryboardExpectedClip>()
  for (const clip of expectedClips) {
    const clipId = clip.clipId.trim()
    if (!clipId) {
      throw new Error('expectedClips 含有空 clipId')
    }
    if (expectedClipMap.has(clipId)) {
      throw new Error(`expectedClips 包含重复 clipId: ${clipId}`)
    }
    expectedClipMap.set(clipId, {
      clipId,
      clipOrder: clip.clipOrder,
    })
  }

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

  const clipPanelsRaw = root.clipPanels
  if (!Array.isArray(clipPanelsRaw) || clipPanelsRaw.length === 0) {
    throw new Error('输出结果缺少 clipPanels，或 clipPanels 为空数组')
  }

  const seenClipIds = new Set<string>()
  const parsedClipPanels: ClipPanelsResult[] = clipPanelsRaw.map((item, index) => {
    const label = `clipPanels[${index}]`
    const record = asRecord(item)
    if (!record) {
      throw new Error(`${label} 必须是对象`)
    }

    const clipId = readNonEmptyString(record, 'clipId', label)
    const expectedClip = expectedClipMap.get(clipId)
    if (!expectedClip) {
      throw new Error(`${label}.clipId 不在当前剧集片段列表中: ${clipId}`)
    }
    if (seenClipIds.has(clipId)) {
      throw new Error(`${label}.clipId 重复: ${clipId}`)
    }
    seenClipIds.add(clipId)

    const panelsRaw = record.panels
    if (!Array.isArray(panelsRaw) || panelsRaw.length === 0) {
      throw new Error(`${label}.panels 不能为空数组`)
    }

    const finalPanels = panelsRaw.map((panelItem, panelIndex) => {
      const panelLabel = `${label}.panels[${panelIndex}]`
      const panelRecord = asRecord(panelItem)
      if (!panelRecord) {
        throw new Error(`${panelLabel} 必须是对象`)
      }
      return parsePanelRecord(panelRecord, panelLabel)
    })

    return {
      clipId,
      clipIndex: expectedClip.clipOrder,
      finalPanels,
    }
  })

  for (const expectedClip of expectedClipMap.values()) {
    if (!seenClipIds.has(expectedClip.clipId)) {
      throw new Error(`输出结果缺少 clipPanels 条目: ${expectedClip.clipId}`)
    }
  }

  parsedClipPanels.sort((left, right) => left.clipIndex - right.clipIndex)

  const panelCountByClip = new Map<string, number>()
  for (const clipEntry of parsedClipPanels) {
    panelCountByClip.set(clipEntry.clipId, clipEntry.finalPanels.length)
  }

  const voiceLinesRaw = root.voiceLines
  const voiceLines: ManualScriptToStoryboardVoiceLine[] = []
  if (voiceLinesRaw !== undefined && voiceLinesRaw !== null) {
    if (!Array.isArray(voiceLinesRaw)) {
      throw new Error('voiceLines 必须是数组')
    }

    const seenLineIndex = new Set<number>()
    for (let index = 0; index < voiceLinesRaw.length; index += 1) {
      const label = `voiceLines[${index}]`
      const row = asRecord(voiceLinesRaw[index])
      if (!row) {
        throw new Error(`${label} 必须是对象`)
      }

      const lineIndex = readNonNegativeInt(row.lineIndex, `${label}.lineIndex`)
      if (lineIndex <= 0) {
        throw new Error(`${label}.lineIndex 必须是正整数`)
      }
      if (seenLineIndex.has(lineIndex)) {
        throw new Error(`${label}.lineIndex 重复: ${lineIndex}`)
      }
      seenLineIndex.add(lineIndex)

      const speaker = readNonEmptyString(row, 'speaker', label)
      const content = readNonEmptyString(row, 'content', label)
      const emotionStrengthRaw = row.emotionStrength
      if (
        typeof emotionStrengthRaw !== 'number' ||
        !Number.isFinite(emotionStrengthRaw) ||
        emotionStrengthRaw < 0 ||
        emotionStrengthRaw > 1
      ) {
        throw new Error(`${label}.emotionStrength 必须是 0~1 之间的数字`)
      }

      const matchedPanelRaw = row.matchedPanel
      let matchedPanel: ManualScriptToStoryboardPanelRef | null = null
      if (matchedPanelRaw !== undefined && matchedPanelRaw !== null) {
        const matchedPanelRecord = asRecord(matchedPanelRaw)
        if (!matchedPanelRecord) {
          throw new Error(`${label}.matchedPanel 必须是对象或 null`)
        }
        const matchedClipId = readNonEmptyString(matchedPanelRecord, 'clipId', `${label}.matchedPanel`)
        const expectedPanelCount = panelCountByClip.get(matchedClipId)
        if (!expectedPanelCount || expectedPanelCount <= 0) {
          throw new Error(`${label}.matchedPanel.clipId 无效: ${matchedClipId}`)
        }
        const panelIndex = readNonNegativeInt(matchedPanelRecord.panelIndex, `${label}.matchedPanel.panelIndex`)
        if (panelIndex >= expectedPanelCount) {
          throw new Error(`${label}.matchedPanel.panelIndex 越界: ${panelIndex}`)
        }
        matchedPanel = {
          clipId: matchedClipId,
          panelIndex,
        }
      }

      voiceLines.push({
        lineIndex,
        speaker,
        content,
        emotionStrength: emotionStrengthRaw,
        matchedPanel,
      })
    }
  }

  voiceLines.sort((left, right) => left.lineIndex - right.lineIndex)

  return {
    taskId,
    clipPanels: parsedClipPanels,
    voiceLines,
    panelCount: parsedClipPanels.reduce((total, clipEntry) => total + clipEntry.finalPanels.length, 0),
  }
}
