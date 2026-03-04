import { describe, expect, it } from 'vitest'
import {
  MANUAL_SCRIPT_TO_STORYBOARD_OUTPUT_TAG,
  buildManualScriptToStoryboardPromptPackage,
  parseManualScriptToStoryboardResponse,
} from '@/lib/novel-promotion/manual-script-to-storyboard'

describe('manual script-to-storyboard helpers', () => {
  it('builds prompt package with fixed task_id and clip context', () => {
    const taskId = 'script-to-storyboard-manual-test-1'
    const pkg = buildManualScriptToStoryboardPromptPackage({
      taskId,
      clips: [
        {
          clipId: 'clip_a',
          clipOrder: 1,
          summary: '开场',
          content: '主角登场',
          characters: '["主角"]',
          location: '街道',
          screenplay: '{"scenes":[]}',
        },
      ],
    })

    expect(pkg.taskId).toBe(taskId)
    expect(pkg.outputTag).toBe(MANUAL_SCRIPT_TO_STORYBOARD_OUTPUT_TAG)
    expect(pkg.prompt).toContain(taskId)
    expect(pkg.prompt).toContain('clip_a')
  })

  it('parses tagged payload and validates clip coverage', () => {
    const response = `
<task_output_json>
{
  "task_id": "script-to-storyboard-manual-test-2",
  "clipPanels": [
    {
      "clipId": "clip_1",
      "panels": [
        {
          "panel_number": 1,
          "description": "开场全景",
          "location": "街道",
          "source_text": "主角走在街上",
          "characters": ["主角"],
          "shot_type": "全景",
          "camera_move": "推进",
          "video_prompt": "晨光街道，主角行走"
        }
      ]
    },
    {
      "clipId": "clip_2",
      "panels": [
        {
          "panel_number": 1,
          "description": "冲突爆发",
          "location": "路口",
          "source_text": "两人对峙",
          "characters": ["主角", "对手"],
          "shot_type": "中景",
          "camera_move": "固定",
          "video_prompt": "路口对峙"
        }
      ]
    }
  ],
  "voiceLines": [
    {
      "lineIndex": 1,
      "speaker": "主角",
      "content": "你终于来了",
      "emotionStrength": 0.8,
      "matchedPanel": { "clipId": "clip_1", "panelIndex": 0 }
    }
  ]
}
</task_output_json>
`

    const parsed = parseManualScriptToStoryboardResponse({
      expectedTaskId: 'script-to-storyboard-manual-test-2',
      responseText: response,
      expectedClips: [
        { clipId: 'clip_1', clipOrder: 1 },
        { clipId: 'clip_2', clipOrder: 2 },
      ],
    })

    expect(parsed.taskId).toBe('script-to-storyboard-manual-test-2')
    expect(parsed.clipPanels).toHaveLength(2)
    expect(parsed.panelCount).toBe(2)
    expect(parsed.clipPanels[0]?.clipId).toBe('clip_1')
    expect(parsed.clipPanels[1]?.clipId).toBe('clip_2')
    expect(parsed.voiceLines).toHaveLength(1)
    expect(parsed.voiceLines[0]?.matchedPanel).toEqual({ clipId: 'clip_1', panelIndex: 0 })
  })

  it('throws readable error when task_id mismatches', () => {
    const response = `
<task_output_json>
{
  "task_id": "wrong-task-id",
  "clipPanels": [
    {
      "clipId": "clip_1",
      "panels": [
        {
          "description": "开场",
          "source_text": "主角登场"
        }
      ]
    }
  ],
  "voiceLines": []
}
</task_output_json>
`

    expect(() =>
      parseManualScriptToStoryboardResponse({
        expectedTaskId: 'script-to-storyboard-manual-test-3',
        responseText: response,
        expectedClips: [{ clipId: 'clip_1', clipOrder: 1 }],
      }))
      .toThrow('task_id 不匹配')
  })

  it('throws readable error when one clip is missing', () => {
    const response = `
<task_output_json>
{
  "task_id": "script-to-storyboard-manual-test-4",
  "clipPanels": [
    {
      "clipId": "clip_1",
      "panels": [
        {
          "description": "开场",
          "source_text": "主角登场"
        }
      ]
    }
  ],
  "voiceLines": []
}
</task_output_json>
`

    expect(() =>
      parseManualScriptToStoryboardResponse({
        expectedTaskId: 'script-to-storyboard-manual-test-4',
        responseText: response,
        expectedClips: [
          { clipId: 'clip_1', clipOrder: 1 },
          { clipId: 'clip_2', clipOrder: 2 },
        ],
      }))
      .toThrow('缺少 clipPanels 条目')
  })

  it('throws readable error when voice line references invalid panel index', () => {
    const response = `
<task_output_json>
{
  "task_id": "script-to-storyboard-manual-test-5",
  "clipPanels": [
    {
      "clipId": "clip_1",
      "panels": [
        {
          "description": "开场",
          "source_text": "主角登场"
        }
      ]
    }
  ],
  "voiceLines": [
    {
      "lineIndex": 1,
      "speaker": "主角",
      "content": "台词",
      "emotionStrength": 0.7,
      "matchedPanel": { "clipId": "clip_1", "panelIndex": 3 }
    }
  ]
}
</task_output_json>
`

    expect(() =>
      parseManualScriptToStoryboardResponse({
        expectedTaskId: 'script-to-storyboard-manual-test-5',
        responseText: response,
        expectedClips: [{ clipId: 'clip_1', clipOrder: 1 }],
      }))
      .toThrow('panelIndex 越界')
  })
})
