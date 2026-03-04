import { NextRequest, NextResponse } from 'next/server'
import { requireProjectAuth, isErrorResponse } from '@/lib/api-auth'
import { apiHandler, ApiError } from '@/lib/api-errors'
import { TASK_TYPE } from '@/lib/task/types'
import { maybeSubmitLLMTask } from '@/lib/llm-observe/route-task'
import { prisma } from '@/lib/prisma'
import { parseManualScriptToStoryboardResponse } from '@/lib/novel-promotion/manual-script-to-storyboard'
import { persistStoryboardsAndPanels } from '@/lib/workers/handlers/script-to-storyboard-helpers'

export const runtime = 'nodejs'

export const POST = apiHandler(async (
  request: NextRequest,
  context: { params: Promise<{ projectId: string }> },
) => {
  const { projectId } = await context.params
  const body = await request.json().catch(() => ({}))
  const episodeId = typeof body?.episodeId === 'string' ? body.episodeId.trim() : ''
  const manualMode = body?.manualMode === true

  if (!episodeId) {
    throw new ApiError('INVALID_PARAMS')
  }

  const authResult = await requireProjectAuth(projectId, {
    include: { characters: true, locations: true },
  })
  if (isErrorResponse(authResult)) return authResult
  const { session, project } = authResult

  if (project.mode !== 'novel-promotion') {
    throw new ApiError('INVALID_PARAMS')
  }

  if (manualMode) {
    const manualTaskId = typeof body?.manualTaskId === 'string' ? body.manualTaskId.trim() : ''
    const manualResponseText = typeof body?.manualResponseText === 'string' ? body.manualResponseText : ''
    if (!manualTaskId || !manualResponseText.trim()) {
      throw new ApiError('INVALID_PARAMS')
    }

    const novelData = await prisma.novelPromotionProject.findUnique({
      where: { projectId },
      select: { id: true },
    })
    if (!novelData) {
      throw new ApiError('NOT_FOUND')
    }

    const episode = await prisma.novelPromotionEpisode.findUnique({
      where: { id: episodeId },
      select: {
        id: true,
        novelPromotionProjectId: true,
        clips: {
          select: {
            id: true,
          },
          orderBy: { createdAt: 'asc' },
        },
      },
    })
    if (!episode || episode.novelPromotionProjectId !== novelData.id) {
      throw new ApiError('NOT_FOUND')
    }
    if (!episode.clips || episode.clips.length === 0) {
      throw new ApiError('INVALID_PARAMS')
    }

    const parsed = parseManualScriptToStoryboardResponse({
      expectedTaskId: manualTaskId,
      responseText: manualResponseText,
      expectedClips: episode.clips.map((clip, index) => ({
        clipId: clip.id,
        clipOrder: index + 1,
      })),
    })

    const persistedStoryboards = await persistStoryboardsAndPanels({
      episodeId,
      clipPanels: parsed.clipPanels,
    })

    const panelRefByClipAndIndex = new Map<string, { panelId: string; storyboardId: string; panelIndex: number }>()
    for (const storyboard of persistedStoryboards) {
      for (const panel of storyboard.panels) {
        panelRefByClipAndIndex.set(`${storyboard.clipId}:${panel.panelIndex}`, {
          panelId: panel.id,
          storyboardId: storyboard.storyboardId,
          panelIndex: panel.panelIndex,
        })
      }
    }

    const createdVoiceLines = await prisma.$transaction(async (tx) => {
      await tx.novelPromotionVoiceLine.deleteMany({ where: { episodeId } })
      const created: Array<{ id: string }> = []
      for (let i = 0; i < parsed.voiceLines.length; i += 1) {
        const line = parsed.voiceLines[i]
        let matchedPanelId: string | null = null
        let matchedStoryboardId: string | null = null
        let matchedPanelIndex: number | null = null

        if (line.matchedPanel) {
          const panelKey = `${line.matchedPanel.clipId}:${line.matchedPanel.panelIndex}`
          const panelRef = panelRefByClipAndIndex.get(panelKey)
          if (!panelRef) {
            throw new Error(`voice line ${line.lineIndex} references non-existent panel ${panelKey}`)
          }
          matchedPanelId = panelRef.panelId
          matchedStoryboardId = panelRef.storyboardId
          matchedPanelIndex = panelRef.panelIndex
        }

        const createdRow = await tx.novelPromotionVoiceLine.create({
          data: {
            episodeId,
            lineIndex: line.lineIndex,
            speaker: line.speaker,
            content: line.content,
            emotionStrength: line.emotionStrength,
            matchedPanelId,
            matchedStoryboardId,
            matchedPanelIndex,
          },
          select: { id: true },
        })
        created.push(createdRow)
      }
      return created
    }, { timeout: 15000 })

    return NextResponse.json({
      success: true,
      manualMode: true,
      episodeId,
      storyboardCount: persistedStoryboards.length,
      panelCount: parsed.panelCount,
      voiceLineCount: createdVoiceLines.length,
    })
  }

  const asyncTaskResponse = await maybeSubmitLLMTask({
    request,
    userId: session.user.id,
    projectId,
    episodeId,
    type: TASK_TYPE.SCRIPT_TO_STORYBOARD_RUN,
    targetType: 'NovelPromotionEpisode',
    targetId: episodeId,
    routePath: `/api/novel-promotion/${projectId}/script-to-storyboard-stream`,
    body: {
      ...body,
      displayMode: 'detail',
    },
    dedupeKey: `script_to_storyboard_run:${episodeId}`,
    priority: 2,
  })
  if (asyncTaskResponse) return asyncTaskResponse

  throw new ApiError('INVALID_PARAMS')
})
