import { countWords } from '@/lib/word-count'
import { createTextMarkerMatcher } from '@/lib/novel-promotion/story-to-script/clip-matching'

export const MANUAL_EPISODE_SPLIT_OUTPUT_TAG = 'task_output_json'

export type ManualEpisodeSplitPromptPackage = {
  taskId: string
  outputTag: typeof MANUAL_EPISODE_SPLIT_OUTPUT_TAG
  prompt: string
}

export type ManualEpisodeSplitDraftEpisode = {
  number: number
  title: string
  summary: string
  startMarker: string
  endMarker: string
}

export type ManualEpisodeSplitParseResult = {
  taskId: string
  episodes: ManualEpisodeSplitDraftEpisode[]
}

export type ManualEpisodeSplitResolvedEpisode = {
  number: number
  title: string
  summary: string
  content: string
  wordCount: number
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

function readEpisodeNumber(record: Record<string, unknown>, label: string): number {
  const value = record.number
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    throw new Error(`${label} 字段 number 必须是正整数`)
  }
  return Math.floor(value)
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

export function createManualEpisodeSplitTaskId(prefix = 'episode-split-manual'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

export function buildManualEpisodeSplitPromptPackage(params: {
  taskId: string
  content: string
}): ManualEpisodeSplitPromptPackage {
  const content = params.content.trim()
  const taskId = params.taskId.trim()
  const outputTag = MANUAL_EPISODE_SPLIT_OUTPUT_TAG
  const prompt = [
    '你是小说分集助手。请根据原文给出结构化分集结果。',
    '',
    '【硬性要求】',
    `1. 必须回显 task_id，且值必须等于 "${taskId}"`,
    `2. 只能输出一个 <${outputTag}>...</${outputTag}> 区块`,
    '3. 标签内部必须是合法 JSON，对象结构如下：',
    '{',
    `  "task_id": "${taskId}",`,
    '  "episodes": [',
    '    {',
    '      "number": 1,',
    '      "title": "第1集标题",',
    '      "summary": "第1集摘要",',
    '      "startMarker": "原文中的起始锚点短语",',
    '      "endMarker": "原文中的结束锚点短语"',
    '    }',
    '  ]',
    '}',
    '4. 禁止输出任何标签外文本（包括解释、前后缀、Markdown 代码块）。',
    '5. 每集必须包含 startMarker 与 endMarker，且锚点必须能在原文定位。',
    '',
    '【原文】',
    '<source_text>',
    content,
    '</source_text>',
    '',
    `现在直接输出 <${outputTag}> JSON </${outputTag}>。`,
  ].join('\n')

  return { taskId, outputTag, prompt }
}

export function parseManualEpisodeSplitResponse(params: {
  expectedTaskId: string
  responseText: string
  outputTag?: string
}): ManualEpisodeSplitParseResult {
  const outputTag = params.outputTag?.trim() || MANUAL_EPISODE_SPLIT_OUTPUT_TAG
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

  const episodesRaw = root.episodes
  if (!Array.isArray(episodesRaw) || episodesRaw.length === 0) {
    throw new Error('输出结果缺少 episodes，或 episodes 为空数组')
  }

  const episodes: ManualEpisodeSplitDraftEpisode[] = episodesRaw.map((item, index) => {
    const label = `episode_${index + 1}`
    const record = asRecord(item)
    if (!record) {
      throw new Error(`${label} 必须是对象`)
    }
    return {
      number: readEpisodeNumber(record, label),
      title: readNonEmptyString(record, 'title', label),
      summary: typeof record.summary === 'string' ? record.summary.trim() : '',
      startMarker: readNonEmptyString(record, 'startMarker', label),
      endMarker: readNonEmptyString(record, 'endMarker', label),
    }
  })

  return { taskId, episodes }
}

export function resolveManualEpisodeSplitEpisodes(params: {
  content: string
  episodes: ManualEpisodeSplitDraftEpisode[]
}): ManualEpisodeSplitResolvedEpisode[] {
  const content = params.content
  const markerMatcher = createTextMarkerMatcher(content)
  const resolved: ManualEpisodeSplitResolvedEpisode[] = []
  let searchFrom = 0

  for (let idx = 0; idx < params.episodes.length; idx += 1) {
    const label = `episode_${idx + 1}`
    const episode = params.episodes[idx]

    const startMatch = markerMatcher.matchMarker(episode.startMarker, searchFrom)
    if (!startMatch) {
      throw new Error(`${label} 的 startMarker 无法在原文定位`)
    }

    const endMatch = markerMatcher.matchMarker(episode.endMarker, startMatch.endIndex)
    if (!endMatch) {
      throw new Error(`${label} 的 endMarker 无法在原文定位`)
    }

    const startPos = startMatch.startIndex
    const endPos = endMatch.endIndex
    if (startPos < searchFrom || endPos <= startPos || endPos > content.length) {
      throw new Error(`${label} 的边界区间无效`)
    }

    const episodeContent = content.slice(startPos, endPos).trim()
    if (!episodeContent) {
      throw new Error(`${label} 匹配到的内容为空`)
    }

    resolved.push({
      number: episode.number,
      title: episode.title,
      summary: episode.summary,
      content: episodeContent,
      wordCount: countWords(episodeContent),
    })
    searchFrom = endPos
  }

  return resolved
}
