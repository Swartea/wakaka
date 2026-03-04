'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { logInfo as _ulogInfo } from '@/lib/logging/core'
import {
  buildManualScriptToStoryboardPromptPackage,
  createManualScriptToStoryboardTaskId,
  type ManualScriptToStoryboardClipSource,
  type ManualScriptToStoryboardPromptPackage,
} from '@/lib/novel-promotion/manual-script-to-storyboard'
import {
  buildManualStoryToScriptPromptPackage,
  createManualStoryToScriptTaskId,
  type ManualStoryToScriptPromptPackage,
} from '@/lib/novel-promotion/manual-story-to-script'
import {
  useAnalyzeProjectAssets,
  useScriptToStoryboardRunStream,
  useStoryToScriptRunStream,
} from '@/lib/query/hooks'

interface UseWorkspaceExecutionParams {
  projectId: string
  episodeId?: string
  novelText: string
  baseCharacters: string[]
  baseLocations: string[]
  baseCharacterIntroductions: Array<{ name: string; introduction: string }>
  t: (key: string) => string
  onRefresh: (options?: { scope?: string; mode?: string }) => Promise<void>
  onUpdateConfig: (key: string, value: unknown) => Promise<void>
  onStageChange: (stage: string) => void
  onOpenAssetLibrary: (focusCharacterId?: string | null, refreshAssets?: boolean) => void
}

type ManualStoryToScriptTask = ManualStoryToScriptPromptPackage & {
  contentSnapshot: string
}

type ManualScriptToStoryboardTask = ManualScriptToStoryboardPromptPackage & {
  clipSnapshot: string
}

type ScriptToStoryboardClipInput = {
  id: string
  summary?: string | null
  content?: string | null
  characters?: string | null
  location?: string | null
  screenplay?: string | null
}

function isAbortError(err: unknown): boolean {
  if (!(err instanceof Error)) return false
  return err.name === 'AbortError' || err.message === 'Failed to fetch'
}

function getErrorMessage(err: unknown): string {
  if (err instanceof Error) return err.message
  return String(err)
}

function resolveResponseErrorMessage(payload: unknown, fallback: string): string {
  if (!payload || typeof payload !== 'object') return fallback
  const record = payload as Record<string, unknown>
  if (typeof record.message === 'string' && record.message.trim()) return record.message.trim()
  if (typeof record.error === 'string' && record.error.trim()) return record.error.trim()
  return fallback
}

function normalizeScriptToStoryboardClips(rawClips: ScriptToStoryboardClipInput[]): ManualScriptToStoryboardClipSource[] {
  if (!Array.isArray(rawClips) || rawClips.length === 0) {
    throw new Error('script clips 不能为空')
  }

  const seen = new Set<string>()
  return rawClips.map((clip, index) => {
    const clipId = typeof clip.id === 'string' ? clip.id.trim() : ''
    if (!clipId) {
      throw new Error(`片段 ${index + 1} 缺少 id`)
    }
    if (seen.has(clipId)) {
      throw new Error(`片段 id 重复: ${clipId}`)
    }
    seen.add(clipId)

    const content = typeof clip.content === 'string' ? clip.content.trim() : ''
    if (!content) {
      throw new Error(`片段 ${index + 1} (${clipId}) 内容为空`)
    }

    const summary = typeof clip.summary === 'string' ? clip.summary.trim() : ''
    return {
      clipId,
      clipOrder: index + 1,
      summary,
      content,
      characters: typeof clip.characters === 'string' ? clip.characters : null,
      location: typeof clip.location === 'string' ? clip.location : null,
      screenplay: typeof clip.screenplay === 'string' ? clip.screenplay : null,
    }
  })
}

function buildClipSnapshot(clips: ManualScriptToStoryboardClipSource[]): string {
  return JSON.stringify(clips.map((clip) => ({
    clipId: clip.clipId,
    clipOrder: clip.clipOrder,
    summary: clip.summary,
    content: clip.content,
    characters: clip.characters || '',
    location: clip.location || '',
    screenplay: clip.screenplay || '',
  })))
}

export function useWorkspaceExecution({
  projectId,
  episodeId,
  novelText,
  baseCharacters,
  baseLocations,
  baseCharacterIntroductions,
  t,
  onRefresh,
  onUpdateConfig,
  onStageChange,
  onOpenAssetLibrary,
}: UseWorkspaceExecutionParams) {
  const analyzeProjectAssetsMutation = useAnalyzeProjectAssets(projectId)

  const [isSubmittingTTS] = useState(false)
  const [isAssetAnalysisRunning, setIsAssetAnalysisRunning] = useState(false)
  const [isConfirmingAssets, setIsConfirmingAssets] = useState(false)
  const [isTransitioning, setIsTransitioning] = useState(false)
  const [transitionProgress, setTransitionProgress] = useState({ message: '', step: '' })
  const [storyToScriptConsoleMinimized, setStoryToScriptConsoleMinimized] = useState(false)
  const [scriptToStoryboardConsoleMinimized, setScriptToStoryboardConsoleMinimized] = useState(false)
  const [manualStoryToScriptTask, setManualStoryToScriptTask] = useState<ManualStoryToScriptTask | null>(null)
  const [manualStoryToScriptResponse, setManualStoryToScriptResponse] = useState('')
  const [isSubmittingManualStoryToScript, setIsSubmittingManualStoryToScript] = useState(false)
  const [manualScriptToStoryboardTask, setManualScriptToStoryboardTask] = useState<ManualScriptToStoryboardTask | null>(null)
  const [manualScriptToStoryboardResponse, setManualScriptToStoryboardResponse] = useState('')
  const [isSubmittingManualScriptToStoryboard, setIsSubmittingManualScriptToStoryboard] = useState(false)

  const storyToScriptStream = useStoryToScriptRunStream({ projectId, episodeId })
  const scriptToStoryboardStream = useScriptToStoryboardRunStream({ projectId, episodeId })

  const handleGenerateTTS = useCallback(async () => {
    _ulogInfo('[NovelPromotionWorkspace] TTS is disabled, skip generate request')
  }, [])

  const handleAnalyzeAssets = useCallback(async () => {
    if (!episodeId) return
    if (isAssetAnalysisRunning) {
      _ulogInfo('[WorkspaceExecution] asset analysis already running, skip duplicate trigger')
      return
    }

    try {
      setIsAssetAnalysisRunning(true)
      await analyzeProjectAssetsMutation.mutateAsync({ episodeId })
      await onRefresh({ scope: 'assets' })
    } catch (err: unknown) {
      if (isAbortError(err)) {
        _ulogInfo(t('execution.requestAborted'))
        return
      }
      alert(`${t('execution.analysisFailed')}: ${getErrorMessage(err)}`)
    } finally {
      setIsAssetAnalysisRunning(false)
    }
  }, [analyzeProjectAssetsMutation, episodeId, isAssetAnalysisRunning, onRefresh, t])

  useEffect(() => {
    if (!manualStoryToScriptTask) return
    if (manualStoryToScriptTask.contentSnapshot === novelText) return
    setManualStoryToScriptTask(null)
    setManualStoryToScriptResponse('')
  }, [manualStoryToScriptTask, novelText])

  const ensureManualStoryToScriptTask = useCallback((forceNewTaskId = false): ManualStoryToScriptTask => {
    const storyContent = (novelText || '').trim()
    if (!storyContent) {
      throw new Error(t('execution.fillContentFirst'))
    }

    if (!forceNewTaskId && manualStoryToScriptTask && manualStoryToScriptTask.contentSnapshot === novelText) {
      return manualStoryToScriptTask
    }

    const nextTask: ManualStoryToScriptTask = {
      ...buildManualStoryToScriptPromptPackage({
        taskId: createManualStoryToScriptTaskId(),
        content: storyContent,
        baseCharacters,
        baseLocations,
        baseCharacterIntroductions,
      }),
      contentSnapshot: novelText,
    }
    setManualStoryToScriptTask(nextTask)
    setManualStoryToScriptResponse('')
    return nextTask
  }, [
    baseCharacterIntroductions,
    baseCharacters,
    baseLocations,
    manualStoryToScriptTask,
    novelText,
    t,
  ])

  const regenerateManualStoryToScriptTask = useCallback(async () => {
    if (!episodeId) {
      alert(t('execution.selectEpisode'))
      return
    }
    try {
      void ensureManualStoryToScriptTask(true)
    } catch (err: unknown) {
      alert(`${t('execution.prepareFailed')}: ${getErrorMessage(err)}`)
    }
  }, [ensureManualStoryToScriptTask, episodeId, t])

  const runStoryToScriptFlow = useCallback(async () => {
    if (!episodeId) {
      alert(t('execution.selectEpisode'))
      return
    }

    const storyContent = (novelText || '').trim()
    if (!storyContent) {
      alert(`${t('execution.prepareFailed')}: ${t('execution.fillContentFirst')}`)
      return
    }

    try {
      await onUpdateConfig('workflowMode', 'agent')
      void ensureManualStoryToScriptTask(false)
    } catch (err: unknown) {
      alert(`${t('execution.prepareFailed')}: ${getErrorMessage(err)}`)
    }
  }, [ensureManualStoryToScriptTask, episodeId, novelText, onUpdateConfig, t])

  const submitManualStoryToScriptResult = useCallback(async () => {
    if (!episodeId) {
      alert(t('execution.selectEpisode'))
      return
    }
    if (!manualStoryToScriptTask) {
      alert(`${t('execution.prepareFailed')}: ${t('storyInput.manualLoop.errors.taskNotReady')}`)
      return
    }

    const storyContent = (novelText || '').trim()
    if (!storyContent) {
      alert(`${t('execution.prepareFailed')}: ${t('execution.fillContentFirst')}`)
      return
    }
    const responseText = manualStoryToScriptResponse.trim()
    if (!responseText) {
      alert(`${t('execution.prepareFailed')}: ${t('storyInput.manualLoop.errors.responseRequired')}`)
      return
    }

    try {
      setIsTransitioning(true)
      setIsSubmittingManualStoryToScript(true)
      setTransitionProgress({ message: t('execution.storyToScriptRunning'), step: 'manual_story_to_script_parse' })

      const response = await fetch(`/api/novel-promotion/${projectId}/story-to-script-stream`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          episodeId,
          content: storyContent,
          manualMode: true,
          manualTaskId: manualStoryToScriptTask.taskId,
          manualResponseText: manualStoryToScriptResponse,
        }),
      })
      const payload = await response.json().catch(() => null)
      if (!response.ok) {
        throw new Error(resolveResponseErrorMessage(payload, t('execution.storyToScriptFailed')))
      }

      setManualStoryToScriptTask(null)
      setManualStoryToScriptResponse('')
      await onRefresh()
      onStageChange('script')
      onOpenAssetLibrary()
    } catch (err: unknown) {
      if (isAbortError(err) || (err instanceof Error && err.message === 'aborted')) {
        _ulogInfo(t('execution.requestAborted'))
        return
      }
      alert(`${t('execution.prepareFailed')}: ${getErrorMessage(err)}`)
    } finally {
      setIsSubmittingManualStoryToScript(false)
      setIsTransitioning(false)
      setTransitionProgress({ message: '', step: '' })
    }
  }, [
    episodeId,
    manualStoryToScriptResponse,
    manualStoryToScriptTask,
    novelText,
    onOpenAssetLibrary,
    onRefresh,
    onStageChange,
    projectId,
    t,
  ])

  const ensureManualScriptToStoryboardTask = useCallback((
    rawClips: ScriptToStoryboardClipInput[],
    forceNewTaskId = false,
  ): ManualScriptToStoryboardTask => {
    const clips = normalizeScriptToStoryboardClips(rawClips)
    const clipSnapshot = buildClipSnapshot(clips)

    if (!forceNewTaskId && manualScriptToStoryboardTask && manualScriptToStoryboardTask.clipSnapshot === clipSnapshot) {
      return manualScriptToStoryboardTask
    }

    const nextTask: ManualScriptToStoryboardTask = {
      ...buildManualScriptToStoryboardPromptPackage({
        taskId: createManualScriptToStoryboardTaskId(),
        clips,
      }),
      clipSnapshot,
    }
    setManualScriptToStoryboardTask(nextTask)
    setManualScriptToStoryboardResponse('')
    return nextTask
  }, [manualScriptToStoryboardTask])

  const regenerateManualScriptToStoryboardTask = useCallback(async (clips: ScriptToStoryboardClipInput[] = []) => {
    if (!episodeId) {
      alert(t('execution.selectEpisode'))
      return
    }
    if (!clips.length) {
      alert(`${t('execution.prepareFailed')}: ${t('execution.scriptClipsMissing')}`)
      return
    }

    try {
      void ensureManualScriptToStoryboardTask(clips, true)
    } catch (err: unknown) {
      alert(`${t('execution.prepareFailed')}: ${getErrorMessage(err)}`)
    }
  }, [ensureManualScriptToStoryboardTask, episodeId, t])

  const runScriptToStoryboardFlow = useCallback(async (clips: ScriptToStoryboardClipInput[] = []) => {
    if (!episodeId) {
      alert(t('execution.selectEpisode'))
      return
    }
    if (!clips.length) {
      alert(`${t('execution.prepareFailed')}: ${t('execution.scriptClipsMissing')}`)
      return
    }

    try {
      await onUpdateConfig('workflowMode', 'agent')
      void ensureManualScriptToStoryboardTask(clips, false)
    } catch (err: unknown) {
      alert(`${t('execution.prepareFailed')}: ${getErrorMessage(err)}`)
    }
  }, [ensureManualScriptToStoryboardTask, episodeId, onUpdateConfig, t])

  const submitManualScriptToStoryboardResult = useCallback(async () => {
    if (!episodeId) {
      alert(t('execution.selectEpisode'))
      return
    }
    if (!manualScriptToStoryboardTask) {
      alert(`${t('execution.prepareFailed')}: ${t('storyInput.manualLoop.errors.taskNotReady')}`)
      return
    }

    const responseText = manualScriptToStoryboardResponse.trim()
    if (!responseText) {
      alert(`${t('execution.prepareFailed')}: ${t('storyInput.manualLoop.errors.responseRequired')}`)
      return
    }

    try {
      setIsTransitioning(true)
      setIsConfirmingAssets(true)
      setIsSubmittingManualScriptToStoryboard(true)
      setTransitionProgress({ message: t('execution.scriptToStoryboardRunning'), step: 'manual_script_to_storyboard_parse' })

      const response = await fetch(`/api/novel-promotion/${projectId}/script-to-storyboard-stream`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          episodeId,
          manualMode: true,
          manualTaskId: manualScriptToStoryboardTask.taskId,
          manualResponseText: manualScriptToStoryboardResponse,
        }),
      })
      const payload = await response.json().catch(() => null)
      if (!response.ok) {
        throw new Error(resolveResponseErrorMessage(payload, t('execution.scriptToStoryboardFailed')))
      }

      setManualScriptToStoryboardTask(null)
      setManualScriptToStoryboardResponse('')
      await onRefresh()
      onStageChange('storyboard')
    } catch (err: unknown) {
      if (isAbortError(err) || (err instanceof Error && err.message === 'aborted')) {
        _ulogInfo(t('execution.requestAborted'))
        return
      }
      alert(`${t('execution.prepareFailed')}: ${getErrorMessage(err)}`)
    } finally {
      setIsSubmittingManualScriptToStoryboard(false)
      setIsTransitioning(false)
      setIsConfirmingAssets(false)
      setTransitionProgress({ message: '', step: '' })
    }
  }, [
    episodeId,
    manualScriptToStoryboardResponse,
    manualScriptToStoryboardTask,
    onRefresh,
    onStageChange,
    projectId,
    t,
  ])

  const showCreatingToast = useMemo(() => (
    storyToScriptStream.isRunning ||
    storyToScriptStream.isRecoveredRunning ||
    scriptToStoryboardStream.isRunning ||
    scriptToStoryboardStream.isRecoveredRunning ||
    isTransitioning ||
    isConfirmingAssets ||
    isSubmittingManualStoryToScript ||
    isSubmittingManualScriptToStoryboard
  ), [
    isConfirmingAssets,
    isSubmittingManualScriptToStoryboard,
    isSubmittingManualStoryToScript,
    isTransitioning,
    scriptToStoryboardStream.isRecoveredRunning,
    scriptToStoryboardStream.isRunning,
    storyToScriptStream.isRecoveredRunning,
    storyToScriptStream.isRunning,
  ])

  return {
    isSubmittingTTS,
    isAssetAnalysisRunning,
    isConfirmingAssets,
    isTransitioning,
    transitionProgress,
    manualStoryToScriptTask,
    manualStoryToScriptResponse,
    isSubmittingManualStoryToScript,
    manualScriptToStoryboardTask,
    manualScriptToStoryboardResponse,
    isSubmittingManualScriptToStoryboard,
    storyToScriptConsoleMinimized,
    setStoryToScriptConsoleMinimized,
    scriptToStoryboardConsoleMinimized,
    setScriptToStoryboardConsoleMinimized,
    setManualStoryToScriptResponse,
    setManualScriptToStoryboardResponse,
    storyToScriptStream,
    scriptToStoryboardStream,
    handleGenerateTTS,
    handleAnalyzeAssets,
    runStoryToScriptFlow,
    regenerateManualStoryToScriptTask,
    submitManualStoryToScriptResult,
    runScriptToStoryboardFlow,
    regenerateManualScriptToStoryboardTask,
    submitManualScriptToStoryboardResult,
    showCreatingToast,
  }
}
