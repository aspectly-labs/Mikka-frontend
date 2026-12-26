import {
  ApiError,
  artifactDownloadUrl,
  artifactFrameUrl,
  type ArtifactDetail,
  type ArtifactShareVisibility,
  type ArtifactVersionInfo,
  type CreatedArtifactShare,
} from '@mikka/client'

const ARTIFACT_TIMESTAMP_FORMATTER = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})

const SAFE_SHARE_TOKEN = /^[A-Za-z0-9._-]{1,128}$/

const HARNESS_LABELS: Record<string, string> = {
  claude_code: 'Claude Code',
  codex: 'Codex',
}

const SHARE_VISIBILITY_LABELS: Record<ArtifactShareVisibility, string> = {
  link: '拿到链接的人可查看',
  workspace: '仅工作区成员可查看',
  private: '仅自己可查看',
}

const SHARE_SOURCE_LABELS: Record<CreatedArtifactShare['source'], string> = {
  explicit: '本次指定',
  workspace: '工作区默认',
  default: '系统默认',
}

const ARTIFACT_ERROR_MESSAGES: Record<string, string> = {
  artifactVersionConflict:
    '该产物已更新到新版本，当前编辑未覆盖服务器内容。请先复制保留修改，再点击「加载最新版本」同步。',
  artifactNotFound: '未找到该产物，可能已被删除或无权访问',
  artifactNotEditable: '当前产物类型不支持在线编辑',
  artifactContentTooLarge: '内容超出大小限制，请精简后再保存',
  artifactContentEmpty: '产物内容不能为空',
}

export const ARTIFACT_SHARE_VISIBILITY_OPTIONS: { id: ArtifactShareVisibility; label: string }[] = [
  { id: 'link', label: SHARE_VISIBILITY_LABELS.link },
  { id: 'workspace', label: SHARE_VISIBILITY_LABELS.workspace },
  { id: 'private', label: SHARE_VISIBILITY_LABELS.private },
]

export function formatArtifactTitle(title?: string | null): string {
  const trimmed = title?.trim()
  return trimmed || '未命名产物'
}

export function artifactKindLabel(kind: string): string {
  if (kind === 'markdown') return 'Markdown'
  if (kind === 'html') return 'HTML'
  const trimmed = kind.trim()
  return trimmed || '文档'
}

export function sortArtifactVersions(versions: readonly ArtifactVersionInfo[]): ArtifactVersionInfo[] {
  return [...versions].sort((a, b) => b.version - a.version)
}

export function resolveSelectedArtifactVersion(
  detail: Pick<ArtifactDetail, 'latestVersion' | 'versions'>,
  requested: number | null,
): number {
  if (requested !== null && detail.versions.some((v) => v.version === requested)) return requested
  return detail.latestVersion
}

export function parseArtifactVersionSelection(value: string): number | null {
  const parsed = Number(value)
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null
}

export function formatArtifactTimestamp(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return ARTIFACT_TIMESTAMP_FORMATTER.format(date)
}

export function formatArtifactHarness(harness?: string | null): string | null {
  const trimmed = harness?.trim()
  if (!trimmed) return null
  return Object.hasOwn(HARNESS_LABELS, trimmed) ? HARNESS_LABELS[trimmed] : trimmed
}

export function formatArtifactVersionAuthor(
  version: Pick<ArtifactVersionInfo, 'authorName' | 'authorHarness'>,
): string {
  const author = version.authorName.trim()
  const harness = formatArtifactHarness(version.authorHarness)
  if (author && harness && author.toLowerCase() !== harness.toLowerCase()) return author + ' · ' + harness
  return author || harness || '未知作者'
}

export function formatArtifactVersionOption(
  version: Pick<ArtifactVersionInfo, 'version' | 'authorName' | 'authorHarness'>,
  latestVersion: number,
): string {
  const tag = version.version === latestVersion ? 'v' + version.version + '（最新）' : 'v' + version.version
  return tag + ' · ' + formatArtifactVersionAuthor(version)
}

export function safeArtifactFrameUrl(artifactId: string, version: number): string | null {
  try {
    return artifactFrameUrl(artifactId, version)
  } catch (error) {
    if (error instanceof RangeError) return null
    throw error
  }
}

export function safeArtifactDownloadUrl(artifactId: string, version: number): string | null {
  try {
    return artifactDownloadUrl(artifactId, version)
  } catch (error) {
    if (error instanceof RangeError) return null
    throw error
  }
}

export function isSafeArtifactMarkdownHref(href?: string): boolean {
  const trimmed = href?.trim()
  if (!trimmed) return false
  const parsed = URL.parse(trimmed)
  return Boolean(parsed && (parsed.protocol === 'https:' || parsed.protocol === 'http:'))
}

export function formatArtifactShareUrl(token: string, origin?: string): string | null {
  const trimmed = token.trim()
  if (!SAFE_SHARE_TOKEN.test(trimmed) || trimmed.includes('..')) return null
  const path = '/mikka/a/' + encodeURIComponent(trimmed)
  if (!origin) return path
  const parsed = URL.parse(path, origin)
  if (!parsed || (parsed.protocol !== 'https:' && parsed.protocol !== 'http:')) return path
  return parsed.href
}

export function artifactShareVisibilityLabel(visibility: ArtifactShareVisibility): string {
  return SHARE_VISIBILITY_LABELS[visibility]
}

export function artifactShareSourceLabel(source: CreatedArtifactShare['source']): string {
  return SHARE_SOURCE_LABELS[source]
}

export function formatArtifactSaveStatus(version: number): string {
  return '已保存为 v' + version
}

export function formatArtifactRevokeStatus(revoked: number): string {
  return revoked > 0 ? '已撤销 ' + revoked + ' 条分享链接' : '已撤销所有分享链接'
}

export function isArtifactVersionConflictError(error: unknown): boolean {
  return error instanceof ApiError && error.code === 'artifactVersionConflict'
}

export function formatArtifactError(error: unknown): string | null {
  if (!(error instanceof ApiError) || !error.code) return null
  return Object.hasOwn(ARTIFACT_ERROR_MESSAGES, error.code) ? ARTIFACT_ERROR_MESSAGES[error.code] : null
}

export function toArtifactNoticeError(error: unknown): unknown {
  if (!error) return null
  const message = formatArtifactError(error)
  if (message && error instanceof ApiError) {
    return new ApiError(error.status, 'workspaceOperationFailed', error.requestId, message)
  }
  return error
}

export function canSaveArtifactDraft(
  currentTitle: string,
  currentContent: string,
  draftTitle: string,
  draftContent: string,
): boolean {
  const nextTitle = draftTitle.trim()
  if (!nextTitle || !draftContent.trim()) return false
  return nextTitle !== currentTitle.trim() || draftContent !== currentContent
}

export type ArtifactDrawerUiState = {
  artifactId: string
  requestedVersion: number | null
  editing: boolean
  editBaseVersion: number | null
  editBaseTitle: string
  editBaseContent: string
  draftTitle: string
  draftContent: string
  visibility: ArtifactShareVisibility
  createdShare: CreatedArtifactShare | null
  confirmRevoke: boolean
  statusMessage: string
  shareNonce: number
  revokeNonce: number
}

export type ArtifactDrawerUiAction =
  | { type: 'switchArtifact'; artifactId: string }
  | { type: 'selectVersion'; version: number | null }
  | { type: 'startEdit'; title: string; content: string; baseVersion: number }
  | { type: 'setDraftTitle'; title: string }
  | { type: 'setDraftContent'; content: string }
  | { type: 'cancelEdit' }
  | { type: 'saved'; version: number }
  | { type: 'reloadLatest' }
  | { type: 'setVisibility'; visibility: ArtifactShareVisibility }
  | { type: 'startShare' }
  | { type: 'shared'; share: CreatedArtifactShare }
  | { type: 'setConfirmRevoke'; open: boolean }
  | { type: 'revoked'; revoked: number }

export function initialArtifactDrawerState(artifactId: string): ArtifactDrawerUiState {
  return {
    artifactId,
    requestedVersion: null,
    editing: false,
    editBaseVersion: null,
    editBaseTitle: '',
    editBaseContent: '',
    draftTitle: '',
    draftContent: '',
    visibility: 'link',
    createdShare: null,
    confirmRevoke: false,
    statusMessage: '',
    shareNonce: 0,
    revokeNonce: 0,
  }
}

export function artifactDrawerReducer(
  state: ArtifactDrawerUiState,
  action: ArtifactDrawerUiAction,
): ArtifactDrawerUiState {
  switch (action.type) {
    case 'switchArtifact':
      return { ...initialArtifactDrawerState(action.artifactId), visibility: state.visibility }
    case 'selectVersion':
      return { ...state, editing: false, editBaseVersion: null, requestedVersion: action.version }
    case 'startEdit':
      return {
        ...state,
        editing: true,
        editBaseVersion: action.baseVersion,
        editBaseTitle: action.title,
        editBaseContent: action.content,
        statusMessage: '',
        draftTitle: action.title,
        draftContent: action.content,
      }
    case 'setDraftTitle':
      return { ...state, draftTitle: action.title }
    case 'setDraftContent':
      return { ...state, draftContent: action.content }
    case 'cancelEdit':
      return { ...state, editing: false, editBaseVersion: null }
    case 'saved':
      return {
        ...state,
        editing: false,
        editBaseVersion: null,
        requestedVersion: null,
        statusMessage: formatArtifactSaveStatus(action.version),
      }
    case 'reloadLatest':
      return {
        ...state,
        editing: false,
        editBaseVersion: null,
        requestedVersion: null,
        statusMessage: '',
      }
    case 'setVisibility':
      return { ...state, visibility: action.visibility }
    case 'startShare':
      return { ...state, statusMessage: '' }
    case 'shared':
      return {
        ...state,
        shareNonce: state.shareNonce + 1,
        createdShare: action.share,
        statusMessage: '已创建新分享链接',
      }
    case 'setConfirmRevoke':
      return { ...state, confirmRevoke: action.open }
    case 'revoked':
      return {
        ...state,
        revokeNonce: state.revokeNonce + 1,
        createdShare: null,
        confirmRevoke: false,
        statusMessage: formatArtifactRevokeStatus(action.revoked),
      }
  }
}
