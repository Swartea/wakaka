import { describe, expect, it } from 'vitest'
import {
  MANUAL_EPISODE_SPLIT_OUTPUT_TAG,
  buildManualEpisodeSplitPromptPackage,
  parseManualEpisodeSplitResponse,
  resolveManualEpisodeSplitEpisodes,
} from '@/lib/novel-promotion/manual-episode-split'

describe('manual episode split helpers', () => {
  it('builds prompt package with fixed task_id and output tag', () => {
    const taskId = 'episode-split-manual-test-1'
    const promptPackage = buildManualEpisodeSplitPromptPackage({
      taskId,
      content: '原文内容',
    })

    expect(promptPackage.taskId).toBe(taskId)
    expect(promptPackage.outputTag).toBe(MANUAL_EPISODE_SPLIT_OUTPUT_TAG)
    expect(promptPackage.prompt).toContain(`"${taskId}"`)
    expect(promptPackage.prompt).toContain(`<${MANUAL_EPISODE_SPLIT_OUTPUT_TAG}>`)
  })

  it('parses tagged json payload and validates task_id', () => {
    const response = `
解释性文字会被忽略
<task_output_json>
{
  "task_id": "episode-split-manual-test-2",
  "episodes": [
    {
      "number": 1,
      "title": "第一集",
      "summary": "开场",
      "startMarker": "START_1",
      "endMarker": "END_1"
    }
  ]
}
</task_output_json>
`
    const parsed = parseManualEpisodeSplitResponse({
      expectedTaskId: 'episode-split-manual-test-2',
      responseText: response,
    })

    expect(parsed.taskId).toBe('episode-split-manual-test-2')
    expect(parsed.episodes).toHaveLength(1)
    expect(parsed.episodes[0]).toEqual({
      number: 1,
      title: '第一集',
      summary: '开场',
      startMarker: 'START_1',
      endMarker: 'END_1',
    })
  })

  it('throws readable error when task_id mismatches', () => {
    const response = `
<task_output_json>
{
  "task_id": "wrong-task-id",
  "episodes": [
    { "number": 1, "title": "x", "summary": "", "startMarker": "A", "endMarker": "B" }
  ]
}
</task_output_json>`

    expect(() =>
      parseManualEpisodeSplitResponse({
        expectedTaskId: 'episode-split-manual-test-3',
        responseText: response,
      }))
      .toThrow('task_id 不匹配')
  })

  it('throws readable error when tagged payload is missing', () => {
    const response = '{"task_id":"episode-split-manual-test-4","episodes":[]}'

    expect(() =>
      parseManualEpisodeSplitResponse({
        expectedTaskId: 'episode-split-manual-test-4',
        responseText: response,
      }))
      .toThrow(`<${MANUAL_EPISODE_SPLIT_OUTPUT_TAG}>`)
  })

  it('throws readable error when required fields are missing', () => {
    const response = `
<task_output_json>
{
  "task_id": "episode-split-manual-test-5",
  "episodes": [
    { "number": 1, "title": "第一集", "summary": "开场", "startMarker": "A" }
  ]
}
</task_output_json>`

    expect(() =>
      parseManualEpisodeSplitResponse({
        expectedTaskId: 'episode-split-manual-test-5',
        responseText: response,
      }))
      .toThrow('endMarker')
  })

  it('resolves split content by start/end markers', () => {
    const content = [
      '前言',
      'START_1',
      '第一集内容，剧情推进。',
      'END_1',
      '中间',
      'START_2',
      '第二集内容，冲突升级。',
      'END_2',
      '尾声',
    ].join('')
    const resolved = resolveManualEpisodeSplitEpisodes({
      content,
      episodes: [
        {
          number: 1,
          title: '第一集',
          summary: '开场',
          startMarker: 'START_1',
          endMarker: 'END_1',
        },
        {
          number: 2,
          title: '第二集',
          summary: '升级',
          startMarker: 'START_2',
          endMarker: 'END_2',
        },
      ],
    })

    expect(resolved).toHaveLength(2)
    expect(resolved[0]?.content).toContain('START_1')
    expect(resolved[0]?.content).toContain('END_1')
    expect(resolved[1]?.content).toContain('START_2')
    expect(resolved[1]?.content).toContain('END_2')
    expect(resolved[0]?.wordCount).toBeGreaterThan(0)
  })
})
