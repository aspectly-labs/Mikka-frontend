import { lazy, Suspense, useEffect, useId, useRef, useState } from 'react'
import type { Components } from 'react-markdown'
import {
  isDesktop,
  serverLink,
  type ArtifactDetail,
  type ArtifactShareVisibility,
  type CreatedArtifactShare,
} from '@mikka/client'
import { Button, Input, Picker, Textarea } from '@mikka/ui'
import { Check, ChevronDown, Copy, Download, ExternalLink, Link2, Link2Off } from 'lucide-react'
import { ConfirmActionModal, Notice } from './controls'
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
  const sorted = sortArtifactVersions(detail.versions)
  const active = sorted.find((v) => v.version === selectedVersion) ?? null
  const isLatest = selectedVersion === detail.latestVersion
  return (
    <section
      data-slot="artifact-versions"
      className="flex flex-col gap-2 rounded-lg border bg-card p-3 text-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold text-muted-foreground">版本历史</h3>
        {sorted.length > 1 ? (
          <Picker
            label="切换产物版本"
            value={String(selectedVersion)}
            disabled={editing}
            items={sorted.map((v) => ({
              id: String(v.version),
              label: formatArtifactVersionOption(v, detail.latestVersion),
            }))}
            change={(next) => {
              const parsed = parseArtifactVersionSelection(next)
              if (parsed !== null) onSelectVersion(parsed)
            }}
          >
            <span className="truncate tabular-nums">
              v{selectedVersion}
              {isLatest ? '（最新）' : ''}
            </span>
            <ChevronDown aria-hidden="true" />
          </Picker>
        ) : (
          <span className="tabular-nums text-muted-foreground">共 {sorted.length || 1} 个版本</span>
        )}
      </div>
      {active && (
        <div data-slot="artifact-version-meta" className="flex flex-wrap items-center justify-between gap-2">
          <span className="truncate font-medium text-foreground">{formatArtifactVersionAuthor(active)}</span>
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
        <span className="text-xs font-semibold text-muted-foreground">编辑并保存为 v{baseVersion + 1}</span>
      </div>
      <div className="grid gap-1">
        <label htmlFor={titleId} className="text-xs font-medium text-muted-foreground">
          标题
        </label>
        <Input
          id={titleId}
          autoFocus
          required
          maxLength={200}
          disabled={saving}
          value={draftTitle}
          onChange={(e) => onTitleChange(e.currentTarget.value)}
        />
      </div>
      <div className="grid gap-1">
        <label htmlFor={contentId} className="text-xs font-medium text-muted-foreground">
          Markdown 内容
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
          取消
        </Button>
        {isConflict && (
          <Button variant="outline" disabled={saving} onClick={onReloadLatest}>
            加载最新版本
          </Button>
        )}
        <Button variant="primary" type="submit" disabled={!canSave || saving || isConflict}>
          {saving ? '保存中…' : '保存新版本'}
        </Button>
      </div>
    </form>
  )
}

export function ArtifactHtmlPreview({
  title,
  frameUrl,
  downloadUrl,
  shared = false,
}: {
  title: string
  shared?: boolean
  frameUrl: string | null
  downloadUrl: string | null
}) {
  if (!frameUrl) {
    return (
      <p role="alert" className="rounded-lg border bg-card p-3 text-xs text-destructive">
        无法生成安全的预览地址，请刷新后重试
      </p>
    )
  }
  const external = !isDesktop() || !frameUrl.startsWith('/') ? frameUrl : shared ? serverLink(frameUrl) : null
  return (
    <div data-slot="artifact-html-preview" className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-end gap-2">
        {external && (
          <a
            href={external}
            target="_blank"
            rel="noopener noreferrer"
            data-slot="button"
            data-variant="outline"
            className="btn text-sm text-foreground"
          >
            <ExternalLink aria-hidden="true" />
            新窗口打开
          </a>
        )}
        {downloadUrl && (
          <a
            href={downloadUrl}
            download
            data-slot="button"
            data-variant="outline"
            className="btn text-sm text-foreground"
          >
            <Download aria-hidden="true" />
            下载
          </a>
        )}
      </div>
      <iframe
        data-slot="artifact-html-frame"
        src={frameUrl}
        sandbox="allow-scripts"
        referrerPolicy="no-referrer"
        title={title || 'HTML 产物预览'}
        className="h-120 w-full rounded-lg border bg-background"
      />
    </div>
  )
}

function ShareCopyButton({ text }: { text: string }) {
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
        {copied ? '已复制' : '复制链接'}
      </Button>
      <span className="sr-only" role="status">
        {copied ? '分享链接已复制' : ''}
      </span>
      {failed && (
        <span role="alert" className="text-xs text-destructive">
          复制失败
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
  return (
    <ConfirmActionModal
      slot="artifact-revoke-confirm"
      title="撤销所有分享链接"
      description={`撤销后，「${title || '当前产物'}」所有已创建的分享链接都将立即失效，且无法恢复。确认继续？`}
      confirmLabel="确认撤销"
      pendingLabel="撤销中…"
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
  const sharePath = createdShare && formatArtifactShareUrl(createdShare.token)
  const shareUrl = sharePath && globalThis.location ? serverLink(sharePath) : sharePath
  return (
    <section data-slot="artifact-share" className="flex flex-col gap-2.5 border-t pt-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-semibold text-muted-foreground">分享链接</h3>
        {shared && (
          <span
            data-slot="artifact-shared-badge"
            className="rounded-md border bg-card px-1.5 py-0.5 text-xs font-medium text-status-success"
          >
            已开启分享
          </span>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Picker
          label="分享可见范围"
          value={visibility}
          disabled={sharePending || revokePending}
          items={ARTIFACT_SHARE_VISIBILITY_OPTIONS}
          change={(next) => onVisibilityChange(next as ArtifactShareVisibility)}
        >
          <span className="truncate">{artifactShareVisibilityLabel(visibility)}</span>
          <ChevronDown aria-hidden="true" />
        </Picker>
        <Button variant="outline" disabled={sharePending || revokePending} onClick={onCreateShare}>
          <Link2 aria-hidden="true" />
          {sharePending ? '创建中…' : '创建分享链接'}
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
            <span className="font-medium text-status-attention">链接仅展示一次，关闭后无法再次查看</span>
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
          {!shareUrl && <span className="text-muted-foreground">已有生效分享链接，历史链接无法再次查看</span>}
          <Button variant="outline" disabled={revokePending} onClick={onOpenRevokeConfirm}>
            <Link2Off aria-hidden="true" />
            撤销所有分享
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
