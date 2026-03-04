import { NextRequest, NextResponse } from 'next/server'
import { requireProjectAuth, isErrorResponse } from '@/lib/api-auth'
import { apiHandler, ApiError } from '@/lib/api-errors'
import { TASK_TYPE } from '@/lib/task/types'
import { maybeSubmitLLMTask } from '@/lib/llm-observe/route-task'
import { prisma } from '@/lib/prisma'
import {
  parseManualStoryToScriptResponse,
  resolveManualStoryToScriptClips,
} from '@/lib/novel-promotion/manual-story-to-script'
import {
  persistAnalyzedCharacters,
  persistAnalyzedLocations,
  persistClips,
  resolveClipRecordId,
} from '@/lib/workers/handlers/story-to-script-helpers'

export const runtime = 'nodejs'

export const POST = apiHandler(async (
  request: NextRequest,
  context: { params: Promise<{ projectId: string }> },
) => {
  const { projectId } = await context.params
  const body = await request.json().catch(() => ({}))
  const episodeId = typeof body?.episodeId === 'string' ? body.episodeId.trim() : ''
  const content = typeof body?.content === 'string' ? body.content.trim() : ''
  const manualMode = body?.manualMode === true

  if (!episodeId) {
    throw new ApiError('INVALID_PARAMS')
  }
  if (!content) {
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
      include: {
        characters: true,
        locations: true,
      },
    })
    if (!novelData) {
      throw new ApiError('NOT_FOUND')
    }

    const episode = await prisma.novelPromotionEpisode.findUnique({
      where: { id: episodeId },
      select: {
        id: true,
        novelPromotionProjectId: true,
      },
    })
    if (!episode || episode.novelPromotionProjectId !== novelData.id) {
      throw new ApiError('NOT_FOUND')
    }

    const parsed = parseManualStoryToScriptResponse({
      expectedTaskId: manualTaskId,
      responseText: manualResponseText,
    })
    const clipList = resolveManualStoryToScriptClips({
      content,
      clips: parsed.clips,
    })

    const existingCharacterNames = new Set<string>(
      (novelData.characters || []).map((item) => String(item.name || '').toLowerCase()),
    )
    const existingLocationNames = new Set<string>(
      (novelData.locations || []).map((item) => String(item.name || '').toLowerCase()),
    )

    const createdCharacters = await persistAnalyzedCharacters({
      projectInternalId: novelData.id,
      existingNames: existingCharacterNames,
      analyzedCharacters: parsed.analyzedCharacters,
    })
    const createdLocations = await persistAnalyzedLocations({
      projectInternalId: novelData.id,
      existingNames: existingLocationNames,
      analyzedLocations: parsed.analyzedLocations,
    })
    const createdClipRows = await persistClips({
      episodeId,
      clipList,
    })
    const clipIdMap = new Map(createdClipRows.map((item) => [item.clipKey, item.id]))

    for (const clip of parsed.clips) {
      const clipRecordId = resolveClipRecordId(clipIdMap, clip.id)
      if (!clipRecordId) continue
      await prisma.novelPromotionClip.update({
        where: { id: clipRecordId },
        data: {
          screenplay: JSON.stringify(clip.screenplay),
        },
      })
    }

    return NextResponse.json({
      success: true,
      manualMode: true,
      episodeId,
      clipCount: clipList.length,
      persistedCharacters: createdCharacters.length,
      persistedLocations: createdLocations.length,
      persistedClips: createdClipRows.length,
    })
  }

  const asyncTaskResponse = await maybeSubmitLLMTask({
    request,
    userId: session.user.id,
    projectId,
    episodeId,
    type: TASK_TYPE.STORY_TO_SCRIPT_RUN,
    targetType: 'NovelPromotionEpisode',
    targetId: episodeId,
    routePath: `/api/novel-promotion/${projectId}/story-to-script-stream`,
    body: {
      ...body,
      displayMode: 'detail',
    },
    dedupeKey: `story_to_script_run:${episodeId}`,
    priority: 2,
  })
  if (asyncTaskResponse) return asyncTaskResponse

  throw new ApiError('INVALID_PARAMS')
})
