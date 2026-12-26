import { lazy, Suspense, useEffect, useId, useRef, useState } from 'react'
import type { Components } from 'react-markdown'
import type { ArtifactDetail, ArtifactShareVisibility, CreatedArtifactShare } from '@mikka/client'
import { Button, Input, Modal, Picker, Textarea } from '@mikka/ui'
import { Check, ChevronDown, Copy, Download, ExternalLink, Link2, Link2Off } from 'lucide-react'
import { Notice } from './controls'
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
  table: ({ children }) => (
    <div
      data-slot="markdown-table"
      tabIndex={0}
      role="region"
      aria-label="数据表格"
      className="my-3 overflow-x-auto rounded-lg border"
    >
      <table className="w-full border-collapse text-left text-sm">{children}</table>
    </div>
  ),
  thead: ({ children }) => <thead className="border-b bg-muted/50 text-xs font-medium">{children}</thead>,
  tbody: ({ children }) => <tbody className="divide-y divide-border">{children}</tbody>,
  tr: ({ children }) => <tr>{children}</tr>,
  th: ({ children }) => (
    <th scope="col" className="whitespace-nowrap px-3 py-2 font-semibold text-foreground">
      {children}
    </th>
  ),
  td: ({ children }) => <td className="px-3 py-2 align-top text-foreground">{children}</td>,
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
      className="message rounded-lg border bg-card p-3 text-sm wrap-anywhere"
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
  currentTitle,
  currentContent,
  draftTitle,
  draftContent,
  latestVersion,
  saving,
  error,
  onTitleChange,
  onContentChange,
  onCancel,
  onSave,
  onReloadLatest,
}: {
  currentTitle: string
  currentContent: string
  draftTitle: string
  draftContent: string
  latestVersion: number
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
  const canSave = canSaveArtifactDraft(currentTitle, currentContent, draftTitle, draftContent)
  const isConflict = isArtifactVersionConflictError(error)
  return (
    <form
      data-slot="artifact-editor"
      className="flex flex-col gap-3 rounded-lg border bg-card p-3"
      onSubmit={(event) => {
        event.preventDefault()
        if (canSave && !saving) onSave()
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-muted-foreground">编辑并保存为 v{latestVersion + 1}</span>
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
      <Notice error={toArtifactNoticeError(error)} retry={isConflict ? onReloadLatest : undefined} />
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button variant="outline" disabled={saving} onClick={onCancel}>
          取消
        </Button>
        <Button variant="primary" type="submit" disabled={!canSave || saving}>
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
}: {
  title: string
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
  return (
    <div data-slot="artifact-html-preview" className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-end gap-2">
        <a
          href={frameUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="btn border border-border bg-background text-xs text-foreground hover:bg-muted"
        >
          <ExternalLink aria-hidden="true" />
          新窗口打开
        </a>
        {downloadUrl && (
          <a
            href={downloadUrl}
            download
            className="btn border border-border bg-background text-xs text-foreground hover:bg-muted"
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
  return (
    <>
      <Button
        variant="outline"
        onClick={() => {
          setFailed(false)
          navigator.clipboard.writeText(text).then(
            () => {
              setCopied(true)
              setTimeout(() => setCopied(false), 1500)
            },
            () => setFailed(true),
          )
        }}
      >
        {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
        {copied ? '已复制' : '复制链接'}
      </Button>
      {failed && <span className="text-xs text-destructive">复制失败</span>}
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
  const cancelRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const frameId = requestAnimationFrame(() => cancelRef.current?.focus())
    return () => cancelAnimationFrame(frameId)
  }, [])
  return (
    <Modal title="撤销所有分享链接" close={onCancel}>
      <div data-slot="artifact-revoke-confirm" className="flex flex-col gap-3">
        <p className="text-sm text-muted-foreground">
          撤销后，「{title || '当前产物'}」所有已创建的分享链接都将立即失效，且无法恢复。确认继续？
        </p>
        <Notice error={toArtifactNoticeError(error)} />
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button ref={cancelRef} variant="outline" disabled={isPending} onClick={onCancel}>
            取消
          </Button>
          <Button variant="primary" disabled={isPending} onClick={onConfirm}>
            {isPending ? '撤销中…' : '确认撤销'}
          </Button>
        </div>
      </div>
    </Modal>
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
  const shareUrl = createdShare
    ? formatArtifactShareUrl(
        createdShare.token,
        typeof window !== 'undefined' ? window.location.origin : undefined,
      )
    : null
  const displayValue = shareUrl ?? createdShare?.token ?? ''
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
      {createdShare && displayValue && (
        <div
          data-slot="artifact-share-once"
          role="status"
          className="flex flex-col gap-2 rounded-lg border bg-card p-3 text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium text-status-attention">链接仅展示一次，关闭后无法再次查看</span>
            <span className="rounded-md bg-muted px-1.5 py-0.5 text-muted-foreground">
              {artifactShareVisibilityLabel(createdShare.scope.visibility)} ·{' '}
              {artifactShareSourceLabel(createdShare.source)}
            </span>
          </div>
          <code className="break-all rounded-md bg-muted px-2 py-1.5 font-mono text-xs text-foreground">
            {displayValue}
          </code>
          <div className="flex items-center justify-end gap-2">
            <ShareCopyButton text={displayValue} />
          </div>
        </div>
      )}
      {shared && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card px-3 py-2 text-xs">
          <span className="text-muted-foreground">已有生效分享链接，历史链接无法再次查看</span>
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
