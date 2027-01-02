import {
  ApiError,
  loadComposerApi,
  type FileMentionTarget,
  type ReferencedFile,
  type StructuredMention,
} from '@mikka/client'

export function canonicalRepoKeys(keys?: readonly string[]): string[] {
  return keys?.length ? [...new Set(keys)].sort((a, b) => a.localeCompare(b)) : []
}

function effectiveRepoKeys(target: Extract<FileMentionTarget, { kind: 'repo' }>): string[] {
  if (target.repositoryKeys?.length) return canonicalRepoKeys(target.repositoryKeys)
  return target.repositoryKey ? [target.repositoryKey] : []
}

export function fileTargetKey(target?: FileMentionTarget): string {
  if (!target) return ''
  if (target.kind === 'live') {
    return JSON.stringify(['live', target.workspaceId, target.runId, target.repoId])
  }
  return JSON.stringify([
    'repo',
    target.workspaceId,
    target.threadId ?? '',
    target.environmentId ?? '',
    effectiveRepoKeys(target),
  ])
}

export function parseFileTargetKey(key: string): FileMentionTarget | undefined {
  if (!key) return undefined
  const parsed = JSON.parse(key) as
    | ['live', string, string, string]
    | ['repo', string, string, string, string[]]
  if (parsed[0] === 'live') {
    return { kind: 'live', workspaceId: parsed[1], runId: parsed[2], repoId: parsed[3] }
  }
  const repos = parsed[4]
  return {
    kind: 'repo',
    workspaceId: parsed[1],
    threadId: parsed[2] || undefined,
    environmentId: parsed[3] || undefined,
    repositoryKeys: repos.length ? repos : undefined,
    repositoryKey: repos.length === 1 ? repos[0] : undefined,
  }
}

export function sameFileTarget(a?: FileMentionTarget, b?: FileMentionTarget): boolean {
  return Boolean(a && b && fileTargetKey(a) === fileTargetKey(b))
}

export function extractReferencedFiles(mentions?: readonly StructuredMention[]): ReferencedFile[] {
  const out: ReferencedFile[] = []
  const seen = new Set<string>()
  for (const item of mentions ?? []) {
    if (item.kind !== 'file' || item.fileTarget?.kind !== 'repo' || !item.repositoryKey || !item.path) {
      continue
    }
    const key = `${item.repositoryKey}::${item.path}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ repositoryKey: item.repositoryKey, path: item.path })
    if (out.length >= 5) break
  }
  return out
}

export function validateRepoFileMentions(
  files: readonly StructuredMention[],
  workspaceId: string,
  threadId: string,
): ReferencedFile[] {
  const target = files[0]?.fileTarget
  if (
    target?.kind !== 'repo' ||
    target.workspaceId !== workspaceId ||
    target.threadId !== threadId ||
    files.some((file) => !file.repositoryKey || !file.path || !sameFileTarget(file.fileTarget, target))
  ) {
    throw new ApiError(409, 'referenceBroken')
  }
  return extractReferencedFiles(files)
}

export async function sendFileMentions(
  files: StructuredMention[],
  workspaceId: string,
  runId: string | null | undefined,
  steer: boolean,
  text: string,
  requestId: string,
) {
  const target = files[0]?.fileTarget
  if (
    !steer ||
    target?.kind !== 'live' ||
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
