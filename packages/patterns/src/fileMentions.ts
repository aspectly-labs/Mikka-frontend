import { ApiError, loadComposerApi, type FileMentionTarget, type StructuredMention } from '@mikka/client'

export function sameFileTarget(a?: FileMentionTarget, b?: FileMentionTarget) {
  return !!a && !!b && a.runId === b.runId && a.workspaceId === b.workspaceId && a.repoId === b.repoId
}

export async function sendFileMentions(
  files: StructuredMention[],
  workspaceId: string,
  runId: string | null | undefined,
  steer: boolean,
  text: string,
  requestId: string,
) {
  const target = files[0].fileTarget
  if (
    !steer ||
    !target ||
    target.workspaceId !== workspaceId ||
    target.runId !== runId ||
    files.some((file) => !file.id || !sameFileTarget(file.fileTarget, target))
  ) {
    throw new ApiError(409, 'referenceBroken')
  }
  const { composerApi } = await loadComposerApi()
  try {
    return await composerApi.submitFileMentions(
      target,
      [...new Set(files.map((file) => file.id))],
      text,
      requestId,
    )
  } catch (error) {
    if (
      error instanceof ApiError &&
      ['workspace_request_expired', 'workspace_version_conflict'].includes(error.code)
    )
      throw Object.assign(new ApiError(error.status, 'referenceBroken', error.requestId), { cause: error })
    throw error
  }
}
