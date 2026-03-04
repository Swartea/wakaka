'use client'

import ScriptView from './ScriptView'
import { useWorkspaceStageRuntime } from '../WorkspaceStageRuntimeContext'
import { useWorkspaceEpisodeStageData } from '../hooks/useWorkspaceEpisodeStageData'
import { useWorkspaceProvider } from '../WorkspaceProvider'

export default function ScriptStage() {
  const runtime = useWorkspaceStageRuntime()
  const { projectId, episodeId } = useWorkspaceProvider()
  const { clips, storyboards } = useWorkspaceEpisodeStageData()
  const handleGenerateStoryboard = async () => {
    await runtime.onRunScriptToStoryboard(clips)
  }
  const handleRegenerateManualTask = async () => {
    await runtime.onRegenerateManualScriptToStoryboardTask(clips)
  }

  return (
    <ScriptView
      projectId={projectId}
      episodeId={episodeId}
      clips={clips}
      storyboards={storyboards}
      assetsLoading={runtime.assetsLoading}
      onClipUpdate={runtime.onClipUpdate}
      onOpenAssetLibrary={runtime.onOpenAssetLibrary}
      onGenerateStoryboard={handleGenerateStoryboard}
      isSubmittingStoryboardBuild={runtime.isConfirmingAssets}
      manualScriptToStoryboardTask={runtime.manualScriptToStoryboardTask}
      manualScriptToStoryboardResponse={runtime.manualScriptToStoryboardResponse}
      isSubmittingManualScriptToStoryboard={runtime.isSubmittingManualScriptToStoryboard}
      onRegenerateManualScriptToStoryboardTask={handleRegenerateManualTask}
      onManualScriptToStoryboardResponseChange={runtime.onManualScriptToStoryboardResponseChange}
      onSubmitManualScriptToStoryboard={runtime.onSubmitManualScriptToStoryboard}
    />
  )
}
