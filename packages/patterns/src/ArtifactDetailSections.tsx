import { lazy, Suspense, useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Components } from 'react-markdown'
import {
  serverLink,
  type ArtifactDetail,
  type ArtifactShareVisibility,
  type CreatedArtifactShare,
} from '@mikka/client'
import { Button, Input, Picker, Textarea } from '@mikka/ui'
import { Check, ChevronDown, Copy, Link2, Link2Off } from 'lucide-react'
import { ConfirmActionModal, Notice } from './controls'
import { AgentBrandMark, harnessBrand } from './ProviderMark'
import {
  ARTIFACT_SHARE_VISIBILITY_OPTIONS,
  artifactShareSourceLabel,
  artifactShareVisibilityLabel,
  canSaveArtifactDraft,
  formatArtifactShareUrl,
  formatArtifactTimestamp,
  formatArtifactVersionAuthor,
  formatArtifactVersionOption,
  isArtifactVersionConflictError,
  isSafeArtifactMarkdownHref,
  parseArtifactVersionSelection,
  sortArtifactVersions,
  toArtifactNoticeError,
} from './artifactHelpers'

const Markdown = lazy(() => import('react-markdown'))

export const artifactMarkdownComponents: Components = {
  img: () => null,
  a: ({ href, children }) =>
    isSafeArtifactMarkdownHref(href) ? (
      <a href={href} target="_blank" rel="noopener noreferrer">
        {children}
      </a>
    ) : (
      <span>{children}</span>
    ),
}

export function renderArtifactVersionPicker({
  detail,
  selectedVersion,
  editing,
  onSelectVersion,
  t,
}: {
  detail: ArtifactDetail
  selectedVersion: number
  editing: boolean
  onSelectVersion: (version: number) => void
  t: ReturnType<typeof useTranslation<'inspector'>>['t']
}) {
  const sorted = sortArtifactVersions(detail.versions)
  if (sorted.length <= 1) return null
  const isLatest = selectedVersion === detail.latestVersion
  return (
    <Picker
      label={t('Switch artifact version')}
      value={String(selectedVersion)}
      disabled={editing}
      items={sorted.map((v) => ({
        id: String(v.version),
        label: formatArtifactVersionOption(v, detail.latestVersion),
        icon: v.authorHarness && <AgentBrandMark brand={harnessBrand(v.authorHarness)} />,
      }))}
      change={(next) => {
        const parsed = parseArtifactVersionSelection(next)
        if (parsed !== null) onSelectVersion(parsed)
      }}
    >
      <span className="truncate tabular-nums">
        {isLatest ? t('v{{version}} (latest)', { version: selectedVersion }) : `v${selectedVersion}`}
      </span>
      <ChevronDown aria-hidden="true" />
    </Picker>
  )
}

export function ArtifactVersionSection({
  detail,
  selectedVersion,
  editing,
  onSelectVersion,
}: {
  detail: ArtifactDetail
  selectedVersion: number
  editing: boolean
  onSelectVersion: (version: number) => void
}) {
  const { t } = useTranslation('inspector')
  const sorted = sortArtifactVersions(detail.versions)
  const active = sorted.find((v) => v.version === selectedVersion) ?? null
  return (
    <section
      data-slot="artifact-versions"
      className="flex flex-col gap-2 rounded-lg border bg-card p-3 text-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold text-muted-foreground">{t('Version history')}</h3>
        {sorted.length > 1 ? (
          renderArtifactVersionPicker({ detail, selectedVersion, editing, onSelectVersion, t })
        ) : (
          <span className="tabular-nums text-muted-foreground">
            {t('{{count, number}} versions', { count: sorted.length || 1 })}
          </span>
        )}
      </div>
      {active && (
        <div data-slot="artifact-version-meta" className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex min-w-0 items-center gap-1.5 font-medium text-foreground">
            {active.authorHarness && <AgentBrandMark brand={harnessBrand(active.authorHarness)} />}
            <span className="truncate">{formatArtifactVersionAuthor(active)}</span>
          </span>
          <span className="shrink-0 tabular-nums text-muted-foreground">
            {formatArtifactTimestamp(active.createdAt)}
          </span>
        </div>
      )}
    </section>
  )
}

export function ArtifactMarkdownReader({ content }: { content: string }) {
  return (
    <div
      data-slot="artifact-markdown-preview"
      className="message rounded-lg border bg-card p-3 text-sm leading-6 wrap-anywhere"
    >
      <Suspense fallback={<pre className="whitespace-pre-wrap text-xs text-muted-foreground">{content}</pre>}>
        <Markdown skipHtml components={artifactMarkdownComponents}>
          {content}
        </Markdown>
      </Suspense>
    </div>
  )
}

export function ArtifactMarkdownEditor({
  autoFocus = true,
  baseTitle,
  baseContent,
  draftTitle,
  draftContent,
  baseVersion,
  saving,
  error,
  onTitleChange,
  onContentChange,
  onCancel,
  onSave,
  onReloadLatest,
}: {
  autoFocus?: boolean
  baseTitle: string
  baseContent: string
  draftTitle: string
  draftContent: string
  baseVersion: number
  saving: boolean
  error: unknown
  onTitleChange: (next: string) => void
  onContentChange: (next: string) => void
  onCancel: () => void
  onSave: () => void
  onReloadLatest: () => void
}) {
  const { t } = useTranslation('inspector')
  const titleId = useId()
  const contentId = useId()
  const canSave = canSaveArtifactDraft(baseTitle, baseContent, draftTitle, draftContent)
  const isConflict = isArtifactVersionConflictError(error)
  return (
    <form
      data-slot="artifact-editor"
      className="flex flex-col gap-3 rounded-lg border bg-card p-3"
      onSubmit={(event) => {
        event.preventDefault()
        if (canSave && !saving && !isConflict) onSave()
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-muted-foreground">
          {t('Edit and save as v{{version}}', { version: baseVersion + 1 })}
        </span>
      </div>
      <div className="grid gap-1">
        <label htmlFor={titleId} className="text-xs font-medium text-muted-foreground">
          {t('Title', { ns: 'threads' })}
        </label>
        <Input
          id={titleId}
          autoFocus={autoFocus}
          required
          maxLength={200}
          disabled={saving}
          value={draftTitle}
          onChange={(e) => onTitleChange(e.currentTarget.value)}
        />
      </div>
      <div className="grid gap-1">
        <label htmlFor={contentId} className="text-xs font-medium text-muted-foreground">
          {t('Markdown content')}
        </label>
        <Textarea
          id={contentId}
          rows={12}
          required
          disabled={saving}
          value={draftContent}
          onChange={(e) => onContentChange(e.currentTarget.value)}
        />
      </div>
      <Notice error={toArtifactNoticeError(error)} />
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button variant="outline" disabled={saving} onClick={onCancel}>
          {t('Cancel', { ns: 'common' })}
        </Button>
        {isConflict && (
          <Button variant="outline" disabled={saving} onClick={onReloadLatest}>
            {t('Load latest version')}
          </Button>
        )}
        <Button variant="primary" type="submit" disabled={!canSave || saving || isConflict}>
          {saving ? t('Saving…') : t('Save new version')}
        </Button>
      </div>
    </form>
  )
}

function ShareCopyButton({ text }: { text: string }) {
  const { t } = useTranslation('inspector')
  const [copied, setCopied] = useState(false)
  const [failed, setFailed] = useState(false)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const mountedRef = useRef(true)
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      if (timerRef.current) clearTimeout(timerRef.current)
    }
  }, [])
  return (
    <>
      <Button
        variant="outline"
        onClick={() => {
          setFailed(false)
          const clipboard = typeof navigator !== 'undefined' ? navigator.clipboard : undefined
          if (!clipboard?.writeText) {
            setFailed(true)
            return
          }
          clipboard.writeText(text).then(
            () => {
              if (!mountedRef.current) return
              setCopied(true)
              if (timerRef.current) clearTimeout(timerRef.current)
              timerRef.current = setTimeout(() => {
                if (mountedRef.current) setCopied(false)
              }, 1500)
            },
            () => {
              if (mountedRef.current) setFailed(true)
            },
          )
        }}
      >
        {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
        {copied ? t('Copied', { ns: 'common' }) : t('Copy link', { ns: 'shell' })}
      </Button>
      <span className="sr-only" role="status">
        {copied ? t('Share link copied') : ''}
      </span>
      {failed && (
        <span role="alert" className="text-xs text-destructive">
          {t('Copy failed', { ns: 'common' })}
        </span>
      )}
    </>
  )
}

export function RevokeSharesConfirmModal({
  title,
  error,
  isPending,
  onCancel,
  onConfirm,
}: {
  title: string
  error: unknown
  isPending: boolean
  onCancel: () => void
  onConfirm: () => void
}) {
  const { t } = useTranslation('inspector')
  return (
    <ConfirmActionModal
      slot="artifact-revoke-confirm"
      title={t('Revoke all share links')}
      description={t('Revoke all share links for "{{title}}"? Links stop working immediately.', {
        title: title || t('this artifact'),
      })}
      confirmLabel={t('Revoke all')}
      pendingLabel={t('Revoking…')}
      isPending={isPending}
      banner={<Notice error={toArtifactNoticeError(error)} />}
      onCancel={onCancel}
      onConfirm={onConfirm}
    />
  )
}

export function ArtifactShareSection({
  title,
  shared,
  visibility,
  createdShare,
  sharePending,
  shareError,
  revokePending,
  revokeError,
  confirmRevoke,
  onVisibilityChange,
  onCreateShare,
  onOpenRevokeConfirm,
  onCloseRevokeConfirm,
  onConfirmRevoke,
}: {
  title: string
  shared: boolean
  visibility: ArtifactShareVisibility
  createdShare: CreatedArtifactShare | null
  sharePending: boolean
  shareError: unknown
  revokePending: boolean
  revokeError: unknown
  confirmRevoke: boolean
  onVisibilityChange: (next: ArtifactShareVisibility) => void
  onCreateShare: () => void
  onOpenRevokeConfirm: () => void
  onCloseRevokeConfirm: () => void
  onConfirmRevoke: () => void
}) {
  const { t } = useTranslation('inspector')
  const sharePath = createdShare && formatArtifactShareUrl(createdShare.token)
  const shareUrl = sharePath && globalThis.location ? serverLink(sharePath) : sharePath
  return (
    <section data-slot="artifact-share" className="flex flex-col gap-2.5 border-t pt-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-semibold text-muted-foreground">{t('Share link')}</h3>
        {shared && (
          <span
            data-slot="artifact-shared-badge"
            className="rounded-md border bg-card px-1.5 py-0.5 text-xs font-medium text-status-success"
          >
            {t('Shared')}
          </span>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Picker
          label={t('Share visibility')}
          value={visibility}
          disabled={sharePending || revokePending}
          items={ARTIFACT_SHARE_VISIBILITY_OPTIONS.map(({ id, label }) => ({ id, label }))}
          change={(next) => onVisibilityChange(next as ArtifactShareVisibility)}
        >
          <span className="truncate">{artifactShareVisibilityLabel(visibility)}</span>
          <ChevronDown aria-hidden="true" />
        </Picker>
        <Button variant="outline" disabled={sharePending || revokePending} onClick={onCreateShare}>
          <Link2 aria-hidden="true" />
          {sharePending ? t('Creating…') : t('Create share link')}
        </Button>
      </div>
      <Notice error={toArtifactNoticeError(shareError)} />
      {createdShare && shareUrl && (
        <div
          data-slot="artifact-share-once"
          role="status"
          className="flex flex-col gap-2 rounded-lg border bg-card p-3 text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium text-status-attention">{t('Shown once. Save before closing.')}</span>
            <span className="rounded-md bg-muted px-1.5 py-0.5 text-foreground">
              {artifactShareVisibilityLabel(createdShare.scope.visibility)} ·{' '}
              {artifactShareSourceLabel(createdShare.source)}
            </span>
          </div>
          <code className="break-all rounded-md bg-muted px-2 py-1.5 font-mono text-xs text-foreground">
            {shareUrl}
          </code>
          <div className="flex items-center justify-end gap-2">
            <ShareCopyButton text={shareUrl} />
          </div>
        </div>
      )}
      {shared && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card px-3 py-2 text-xs">
          {!shareUrl && (
            <span className="text-muted-foreground">
              {t('Active link exists. Prior links cannot be viewed.')}
            </span>
          )}
          <Button variant="outline" disabled={revokePending} onClick={onOpenRevokeConfirm}>
            <Link2Off aria-hidden="true" />
            {t('Revoke all shares')}
          </Button>
        </div>
      )}
      {confirmRevoke && (
        <RevokeSharesConfirmModal
          title={title}
          error={revokeError}
          isPending={revokePending}
          onCancel={onCloseRevokeConfirm}
          onConfirm={onConfirmRevoke}
        />
      )}
    </section>
  )
}
