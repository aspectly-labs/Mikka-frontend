import { i18n } from '@mikka/i18n'
import {
  ApiError,
  artifactDownloadUrl,
  artifactFrameUrl,
  artifactShareToken,
  type ArtifactDetail,
  type ArtifactShareVisibility,
  type ArtifactVersionInfo,
  type CreatedArtifactShare,
} from '@mikka/client'
import { inferArtifactPreviewKind } from './workAreaModel'

const HARNESS_LABELS: Record<string, string> = {
  claude_code: 'Claude Code',
  codex: 'Codex',
}

const SHARE_VISIBILITY_KEYS = {
  link: 'Anyone with the link',
  workspace: 'Workspace members only',
  private: 'Only me',
} as const satisfies Record<ArtifactShareVisibility, string>

const SHARE_SOURCE_KEYS = {
  explicit: 'Set here',
  workspace: 'Workspace default',
  default: 'System default',
} as const satisfies Record<CreatedArtifactShare['source'], string>

const ARTIFACT_ERROR_KEYS = {
  artifactVersionConflict: 'Newer version available. Copy edits, then load latest.',
  artifactNotFound: 'Artifact not found or inaccessible.',
  artifactNotEditable: 'Cannot edit this artifact inline',
  artifactContentTooLarge: 'Content too large. Shorten and retry.',
  artifactContentEmpty: 'Artifact content cannot be empty',
} as const

export const ARTIFACT_SHARE_VISIBILITY_OPTIONS: { id: ArtifactShareVisibility; label: string }[] = (
  ['link', 'workspace', 'private'] as const
).map((id) => ({
  id,
  get label() {
    return artifactShareVisibilityLabel(id)
  },
}))

export function formatArtifactTitle(title?: string | null): string {
  const trimmed = title?.trim()
  return trimmed || i18n.t('Untitled artifact', { ns: 'inspector' })
}

export function artifactKindLabel(kind: string): string {
  if (kind === 'markdown') return 'Markdown'
  if (kind === 'html') return 'HTML'
  const trimmed = kind.trim()
  return trimmed || i18n.t('Document', { ns: 'factory' })
}

export function artifactDisplayKindLabel(
  title: string | null | undefined,
  kind: string,
  format?: string,
  t: (key: 'CSV' | 'Code') => string = (key) => i18n.t(key, { ns: 'inspector' }),
): string {
  const previewKind = inferArtifactPreviewKind(title ?? '', kind, format)
  if (previewKind === 'csv') return t('CSV')
  if (previewKind === 'code') return t('Code')
  return artifactKindLabel(kind)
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
  return new Intl.DateTimeFormat(i18n.language, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date)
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
  return author || harness || i18n.t('Unknown author', { ns: 'inspector' })
}

export function formatArtifactVersionOption(
  version: Pick<ArtifactVersionInfo, 'version' | 'authorName' | 'authorHarness'>,
  latestVersion: number,
): string {
  const tag =
    version.version === latestVersion
      ? i18n.t('v{{version}} (latest)', { ns: 'inspector', version: version.version })
      : 'v' + version.version
  return tag + ' · ' + formatArtifactVersionAuthor(version)
}

export function formatArtifactVersionSubtitle(
  detail: Pick<ArtifactDetail, 'versions'>,
  selectedVersion: number,
  options?: { includeVersion?: boolean },
): string {
  const active = detail.versions.find((v) => v.version === selectedVersion)
  const parts = options?.includeVersion === false ? [] : ['v' + selectedVersion]
  if (active) {
    parts.push(formatArtifactVersionAuthor(active))
    if (active.createdAt) parts.push(formatArtifactTimestamp(active.createdAt))
  }
  return parts.join(' · ')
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

export function formatArtifactShareUrl(token: string): string | null {
  const trimmed = token.trim()
  if (!artifactShareToken.test(trimmed)) return null
  return '/mikka/a/' + encodeURIComponent(trimmed)
}

export function artifactShareVisibilityLabel(visibility: ArtifactShareVisibility): string {
  return i18n.t(SHARE_VISIBILITY_KEYS[visibility], { ns: 'inspector' })
}

export function artifactShareSourceLabel(source: CreatedArtifactShare['source']): string {
  return i18n.t(SHARE_SOURCE_KEYS[source], { ns: 'inspector' })
}

export function formatArtifactSaveStatus(version: number): string {
  return i18n.t('Saved as v{{version}}', { ns: 'inspector', version })
}

export function formatArtifactRevokeStatus(revoked: number): string {
  return revoked > 0
    ? i18n.t('Revoked {{count, number}} share links', { ns: 'inspector', count: revoked })
    : i18n.t('Revoked all share links', { ns: 'inspector' })
}

export function isArtifactVersionConflictError(error: unknown): boolean {
  return error instanceof ApiError && error.code === 'artifactVersionConflict'
}

export function formatArtifactError(error: unknown): string | null {
  if (!(error instanceof ApiError) || !error.code) return null
  return Object.hasOwn(ARTIFACT_ERROR_KEYS, error.code)
    ? i18n.t(ARTIFACT_ERROR_KEYS[error.code as keyof typeof ARTIFACT_ERROR_KEYS], { ns: 'inspector' })
    : null
}

export function toArtifactNoticeError(error: unknown): unknown {
  if (!error) return null
  const message = formatArtifactError(error)
  if (message && error instanceof ApiError) {
    return new ApiError(error.status, 'workspaceOperationFailed', error.requestId, message)
  }
  return error
}

export function isArtifactEditable(
  detail: Pick<ArtifactDetail, 'kind' | 'engine' | 'acceptanceTaskId'>,
): boolean {
  return detail.kind === 'markdown' && detail.engine !== 'open_artifact' && !detail.acceptanceTaskId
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

export type ArtifactDrawerStatus =
  | null
  | { kind: 'saved'; version: number }
  | { kind: 'shared' }
  | { kind: 'revoked'; revoked: number }

export function formatArtifactStatus(status: ArtifactDrawerStatus): string {
  if (!status) return ''
  if (status.kind === 'saved') return formatArtifactSaveStatus(status.version)
  if (status.kind === 'shared') return i18n.t('Share link created', { ns: 'inspector' })
  return formatArtifactRevokeStatus(status.revoked)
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
  status: ArtifactDrawerStatus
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
  | { type: 'hideTab' }
  | { type: 'saved'; version: number }
  | { type: 'reloadLatest' }
  | { type: 'setVisibility'; visibility: ArtifactShareVisibility }
  | { type: 'startShare' }
  | { type: 'shared'; share: CreatedArtifactShare }
  | { type: 'setConfirmRevoke'; open: boolean }
  | { type: 'revoked'; revoked: number }

const emptyEdit = {
  editing: false,
  editBaseVersion: null,
  editBaseTitle: '',
  editBaseContent: '',
  draftTitle: '',
  draftContent: '',
}

export function initialArtifactDrawerState(artifactId: string): ArtifactDrawerUiState {
  return {
    artifactId,
    requestedVersion: null,
    ...emptyEdit,
    visibility: 'link',
    createdShare: null,
    confirmRevoke: false,
    status: null,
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
    case 'hideTab':
      return { ...state, createdShare: null, confirmRevoke: false, status: null }
    case 'selectVersion':
      return { ...state, ...emptyEdit, requestedVersion: action.version }
    case 'startEdit':
      return {
        ...state,
        editing: true,
        editBaseVersion: action.baseVersion,
        editBaseTitle: action.title,
        editBaseContent: action.content,
        status: null,
        draftTitle: action.title,
        draftContent: action.content,
      }
    case 'setDraftTitle':
      return { ...state, draftTitle: action.title }
    case 'setDraftContent':
      return { ...state, draftContent: action.content }
    case 'cancelEdit':
      return { ...state, ...emptyEdit }
    case 'saved':
      return {
        ...state,
        ...emptyEdit,
        requestedVersion: null,
        status: { kind: 'saved', version: action.version },
      }
    case 'reloadLatest':
      return {
        ...state,
        ...emptyEdit,
        requestedVersion: null,
        status: null,
      }
    case 'setVisibility':
      return { ...state, visibility: action.visibility }
    case 'startShare':
      return { ...state, status: null }
    case 'shared':
      return {
        ...state,
        shareNonce: state.shareNonce + 1,
        createdShare: action.share,
        status: { kind: 'shared' },
      }
    case 'setConfirmRevoke':
      return { ...state, confirmRevoke: action.open }
    case 'revoked':
      return {
        ...state,
        revokeNonce: state.revokeNonce + 1,
        createdShare: null,
        confirmRevoke: false,
        status: { kind: 'revoked', revoked: action.revoked },
      }
  }
}
