'use client'

import NovelInputStage from './NovelInputStage'
import { useWorkspaceStageRuntime } from '../WorkspaceStageRuntimeContext'
import { useWorkspaceEpisodeStageData } from '../hooks/useWorkspaceEpisodeStageData'

export default function ConfigStage() {
  const runtime = useWorkspaceStageRuntime()
  const { episodeName, novelText } = useWorkspaceEpisodeStageData()

  return (
    <NovelInputStage
      novelText={novelText}
      episodeName={episodeName}
      onNovelTextChange={runtime.onNovelTextChange}
      isSubmittingTask={runtime.isSubmittingTTS}
      isSwitchingStage={runtime.isTransitioning}
      videoRatio={runtime.videoRatio ?? undefined}
      artStyle={runtime.artStyle ?? undefined}
      onVideoRatioChange={runtime.onVideoRatioChange}
      onArtStyleChange={runtime.onArtStyleChange}
      onNext={runtime.onRunStoryToScript}
      manualStoryToScriptTask={runtime.manualStoryToScriptTask}
      manualStoryToScriptResponse={runtime.manualStoryToScriptResponse}
      isSubmittingManualStoryToScript={runtime.isSubmittingManualStoryToScript}
      onRegenerateManualStoryToScriptTask={runtime.onRegenerateManualStoryToScriptTask}
      onManualStoryToScriptResponseChange={runtime.onManualStoryToScriptResponseChange}
      onSubmitManualStoryToScript={runtime.onSubmitManualStoryToScript}
    />
  )
}
