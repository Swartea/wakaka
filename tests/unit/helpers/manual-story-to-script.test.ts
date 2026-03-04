import { describe, expect, it } from 'vitest'
import {
  MANUAL_STORY_TO_SCRIPT_OUTPUT_TAG,
  buildManualStoryToScriptPromptPackage,
  parseManualStoryToScriptResponse,
  resolveManualStoryToScriptClips,
} from '@/lib/novel-promotion/manual-story-to-script'

describe('manual story-to-script helpers', () => {
  it('builds prompt package with fixed task_id', () => {
    const taskId = 'story-to-script-manual-test-1'
    const pkg = buildManualStoryToScriptPromptPackage({
      taskId,
      content: '原文内容',
      baseCharacters: ['孙悟空', '猪八戒'],
      baseLocations: ['花果山'],
      baseCharacterIntroductions: [
        { name: '孙悟空', introduction: '齐天大圣' },
      ],
    })

    expect(pkg.taskId).toBe(taskId)
    expect(pkg.outputTag).toBe(MANUAL_STORY_TO_SCRIPT_OUTPUT_TAG)
    expect(pkg.prompt).toContain(taskId)
    expect(pkg.prompt).toContain('孙悟空')
    expect(pkg.prompt).toContain('<source_text>')
  })

  it('parses tagged response and validates task_id', () => {
    const response = `
<task_output_json>
{
  "task_id": "story-to-script-manual-test-2",
  "analyzedCharacters": [
    { "name": "孙悟空", "introduction": "主角" },
    { "name": "孙悟空", "introduction": "重复应去重" }
  ],
  "analyzedLocations": [
    { "name": "花果山", "summary": "初始场景" }
  ],
  "clips": [
    {
      "id": "clip_1",
      "summary": "开场冲突",
      "location": "花果山",
      "characters": ["孙悟空", "孙悟空"],
      "startText": "START_1",
      "endText": "END_1",
      "screenplay": { "scenes": [] }
    }
  ]
}
</task_output_json>`

    const parsed = parseManualStoryToScriptResponse({
      expectedTaskId: 'story-to-script-manual-test-2',
      responseText: response,
    })

    expect(parsed.taskId).toBe('story-to-script-manual-test-2')
    expect(parsed.analyzedCharacters).toHaveLength(1)
    expect(parsed.analyzedLocations).toHaveLength(1)
    expect(parsed.clips).toHaveLength(1)
    expect(parsed.clips[0]?.characters).toEqual(['孙悟空'])
  })

  it('throws readable error when task_id mismatches', () => {
    const response = `
<task_output_json>
{
  "task_id": "wrong-task-id",
  "analyzedCharacters": [],
  "analyzedLocations": [],
  "clips": [
    {
      "id": "clip_1",
      "summary": "开场",
      "location": "",
      "characters": [],
      "startText": "A",
      "endText": "B",
      "screenplay": {}
    }
  ]
}
</task_output_json>`

    expect(() =>
      parseManualStoryToScriptResponse({
        expectedTaskId: 'story-to-script-manual-test-3',
        responseText: response,
      }))
      .toThrow('task_id 不匹配')
  })

  it('throws readable error when screenplay is missing', () => {
    const response = `
<task_output_json>
{
  "task_id": "story-to-script-manual-test-4",
  "analyzedCharacters": [],
  "analyzedLocations": [],
  "clips": [
    {
      "id": "clip_1",
      "summary": "开场",
      "location": "",
      "characters": [],
      "startText": "A",
      "endText": "B"
    }
  ]
}
</task_output_json>`

    expect(() =>
      parseManualStoryToScriptResponse({
        expectedTaskId: 'story-to-script-manual-test-4',
        responseText: response,
      }))
      .toThrow('screenplay')
  })

  it('resolves clips by boundary anchors', () => {
    const content = [
      '前文',
      'START_1',
      '第一段剧情',
      'END_1',
      '中段',
      'START_2',
      '第二段剧情',
      'END_2',
      '后文',
    ].join('')

    const clips = resolveManualStoryToScriptClips({
      content,
      clips: [
        {
          id: 'clip_1',
          summary: '第一段',
          location: '花果山',
          characters: ['孙悟空'],
          startText: 'START_1',
          endText: 'END_1',
          screenplay: { scenes: [] },
        },
        {
          id: 'clip_2',
          summary: '第二段',
          location: '天庭',
          characters: ['孙悟空', '太白金星'],
          startText: 'START_2',
          endText: 'END_2',
          screenplay: { scenes: [] },
        },
      ],
    })

    expect(clips).toHaveLength(2)
    expect(clips[0]?.content).toContain('START_1')
    expect(clips[0]?.content).toContain('END_1')
    expect(clips[1]?.content).toContain('START_2')
    expect(clips[1]?.content).toContain('END_2')
  })
})
