'use client'

import { useMemo } from 'react'
import type {
  WorkspaceScriptToStoryboardClipInput,
  WorkspaceStageRuntimeValue,
} from '../WorkspaceStageRuntimeContext'
import type { CapabilitySelections, ModelCapabilities } from '@/lib/model-config-contract'
import type { VideoPricingTier } from '@/lib/model-pricing/video-tier'
import type { BatchVideoGenerationParams, VideoGenerationOptions } from '../components/video'

interface UseWorkspaceStageRuntimeParams {
  assetsLoading: boolean
  isSubmittingTTS: boolean
  isTransitioning: boolean
  isConfirmingAssets: boolean
  videoRatio: string | undefined
  artStyle: string | undefined
  videoModel: string | undefined
  capabilityOverrides: CapabilitySelections
  userVideoModels: Array<{
    value: string
    label: string
    provider?: string
    providerName?: string
    capabilities?: ModelCapabilities
    videoPricingTiers?: VideoPricingTier[]
  }> | undefined
  handleUpdateEpisode: (key: string, value: unknown) => Promise<void>
  handleUpdateConfig: (key: string, value: unknown) => Promise<void>
  runWithRebuildConfirm: (action: 'storyToScript' | 'scriptToStoryboard', operation: () => Promise<void>) => Promise<void>
  runStoryToScriptFlow: () => Promise<void>
  runScriptToStoryboardFlow: (clips?: WorkspaceScriptToStoryboardClipInput[]) => Promise<void>
  manualStoryToScriptTask: {
    taskId: string
    outputTag: string
    prompt: string
  } | null
  manualStoryToScriptResponse: string
  isSubmittingManualStoryToScript: boolean
  regenerateManualStoryToScriptTask: () => Promise<void>
  setManualStoryToScriptResponse: (value: string) => void
  submitManualStoryToScriptResult: () => Promise<void>
  manualScriptToStoryboardTask: {
    taskId: string
    outputTag: string
    prompt: string
  } | null
  manualScriptToStoryboardResponse: string
  isSubmittingManualScriptToStoryboard: boolean
  regenerateManualScriptToStoryboardTask: (clips?: WorkspaceScriptToStoryboardClipInput[]) => Promise<void>
  setManualScriptToStoryboardResponse: (value: string) => void
  submitManualScriptToStoryboardResult: () => Promise<void>
  handleUpdateClip: (clipId: string, updates: Record<string, unknown>) => Promise<void>
  openAssetLibrary: (characterId?: string | null, refreshAssets?: boolean) => void
  handleStageChange: (stage: string) => void
  handleGenerateVideo: (
    storyboardId: string,
    panelIndex: number,
    videoModel?: string,
    firstLastFrame?: {
      lastFrameStoryboardId: string
      lastFramePanelIndex: number
      flModel: string
      customPrompt?: string
    },
    generationOptions?: VideoGenerationOptions,
    panelId?: string,
  ) => Promise<void>
  handleGenerateAllVideos: (options?: BatchVideoGenerationParams) => Promise<void>
  handleUpdateVideoPrompt: (
    storyboardId: string,
    panelIndex: number,
    value: string,
    field?: 'videoPrompt' | 'firstLastFramePrompt',
  ) => Promise<void>
  handleUpdatePanelVideoModel: (storyboardId: string, panelIndex: number, model: string) => Promise<void>
}

export function useWorkspaceStageRuntime({
  assetsLoading,
  isSubmittingTTS,
  isTransitioning,
  isConfirmingAssets,
  videoRatio,
  artStyle,
  videoModel,
  capabilityOverrides,
  userVideoModels,
  handleUpdateEpisode,
  handleUpdateConfig,
  runWithRebuildConfirm,
  runStoryToScriptFlow,
  runScriptToStoryboardFlow,
  manualStoryToScriptTask,
  manualStoryToScriptResponse,
  isSubmittingManualStoryToScript,
  regenerateManualStoryToScriptTask,
  setManualStoryToScriptResponse,
  submitManualStoryToScriptResult,
  manualScriptToStoryboardTask,
  manualScriptToStoryboardResponse,
  isSubmittingManualScriptToStoryboard,
  regenerateManualScriptToStoryboardTask,
  setManualScriptToStoryboardResponse,
  submitManualScriptToStoryboardResult,
  handleUpdateClip,
  openAssetLibrary,
  handleStageChange,
  handleGenerateVideo,
  handleGenerateAllVideos,
  handleUpdateVideoPrompt,
  handleUpdatePanelVideoModel,
}: UseWorkspaceStageRuntimeParams) {
  const resolvedUserVideoModels = useMemo(
    () => userVideoModels || [],
    [userVideoModels],
  )

  return useMemo<WorkspaceStageRuntimeValue>(() => ({
    assetsLoading,
    isSubmittingTTS,
    isTransitioning,
    isConfirmingAssets,
    videoRatio,
    artStyle,
    videoModel,
    capabilityOverrides,
    userVideoModels: resolvedUserVideoModels,
    onNovelTextChange: (value) => handleUpdateEpisode('novelText', value),
    onVideoRatioChange: (value) => handleUpdateConfig('videoRatio', value),
    onArtStyleChange: (value) => handleUpdateConfig('artStyle', value),
    onRunStoryToScript: () => runWithRebuildConfirm('storyToScript', runStoryToScriptFlow),
    manualStoryToScriptTask,
    manualStoryToScriptResponse,
    isSubmittingManualStoryToScript,
    onRegenerateManualStoryToScriptTask: regenerateManualStoryToScriptTask,
    onManualStoryToScriptResponseChange: setManualStoryToScriptResponse,
    onSubmitManualStoryToScript: submitManualStoryToScriptResult,
    manualScriptToStoryboardTask,
    manualScriptToStoryboardResponse,
    isSubmittingManualScriptToStoryboard,
    onRegenerateManualScriptToStoryboardTask: regenerateManualScriptToStoryboardTask,
    onManualScriptToStoryboardResponseChange: setManualScriptToStoryboardResponse,
    onSubmitManualScriptToStoryboard: submitManualScriptToStoryboardResult,
    onClipUpdate: (clipId, data) => {
      if (!data || typeof data !== 'object' || Array.isArray(data)) {
        throw new Error('onClipUpdate requires a plain object payload')
      }
      return handleUpdateClip(clipId, data as Record<string, unknown>)
    },
    onOpenAssetLibrary: () => openAssetLibrary(),
    onRunScriptToStoryboard: (clips) =>
      runWithRebuildConfirm('scriptToStoryboard', async () => {
        await runScriptToStoryboardFlow(clips)
      }),
    onStageChange: handleStageChange,
    onGenerateVideo: handleGenerateVideo,
    onGenerateAllVideos: handleGenerateAllVideos,
    onUpdateVideoPrompt: handleUpdateVideoPrompt,
    onUpdatePanelVideoModel: handleUpdatePanelVideoModel,
    onOpenAssetLibraryForCharacter: (characterId, refreshAssets) => openAssetLibrary(characterId, refreshAssets),
  }), [
    artStyle,
    assetsLoading,
    handleGenerateAllVideos,
    handleGenerateVideo,
    handleStageChange,
    handleUpdateClip,
    handleUpdateConfig,
    handleUpdateEpisode,
    handleUpdatePanelVideoModel,
    handleUpdateVideoPrompt,
    isConfirmingAssets,
    isSubmittingManualScriptToStoryboard,
    isSubmittingTTS,
    isSubmittingManualStoryToScript,
    isTransitioning,
    openAssetLibrary,
    manualScriptToStoryboardTask,
    manualScriptToStoryboardResponse,
    manualStoryToScriptTask,
    manualStoryToScriptResponse,
    regenerateManualScriptToStoryboardTask,
    regenerateManualStoryToScriptTask,
    runScriptToStoryboardFlow,
    runStoryToScriptFlow,
    runWithRebuildConfirm,
    setManualScriptToStoryboardResponse,
    setManualStoryToScriptResponse,
    submitManualScriptToStoryboardResult,
    submitManualStoryToScriptResult,
    resolvedUserVideoModels,
    capabilityOverrides,
    videoModel,
    videoRatio,
  ])
}
