import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { connectedAssets } from '@mikka/client'
import { Button } from '@mikka/ui'
import { Check, Copy } from 'lucide-react'
import { artifactAction } from './ArtifactHtmlPreview'
import { useCopyFeedback } from './useCopyFeedback'
import { safeWorkAreaDownloadUrl, type WorkAreaPreviewKind } from './workAreaModel'

function CopyContentButton({ text, label }: { text: string; label?: string }) {
  const { t } = useTranslation('inspector')
  const { state, statusText, copy } = useCopyFeedback()
  const copied = state === 'copied'
  const failed = state === 'failed'
  const buttonLabel = label ?? t('Copy content')
  return (
    <span className="inline-flex items-center gap-1" data-copied={copied || undefined}>
      <Button
        variant="icon"
        aria-label={buttonLabel}
        title={buttonLabel}
        disabled={!text}
        onClick={() => void copy(text)}
      >
        {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
      </Button>
      <span
        role="status"
        data-failed={failed || undefined}
        className="sr-only text-xs text-muted-foreground data-failed:text-destructive"
      >
        {statusText}
      </span>
    </span>
  )
}

export function ViewerHeader({
  icon,
  title,
  subtitle,
  meta,
  previewKind,
  surface = 'card',
  copyText,
  downloadUrl,
  actions,
}: {
  icon: ReactNode
  title: string
  subtitle?: ReactNode
  meta?: ReactNode
  previewKind?: WorkAreaPreviewKind
  surface?: 'card' | 'flush'
  copyText?: string
  downloadUrl?: string | null
  actions?: ReactNode
}) {
  const safeDownload = safeWorkAreaDownloadUrl(downloadUrl)
  return (
    <header
      data-slot="work-area-viewer-header"
      data-surface={surface}
      className="work-area-viewer-header flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-xs"
    >
      <div className="flex min-w-0 flex-1 items-center gap-2.5">
        <span
          aria-hidden="true"
          data-preview-kind={previewKind}
          className="work-area-viewer-tile inline-flex size-7 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground"
        >
          {icon}
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <span className="min-w-0 truncate text-sm font-medium text-foreground" title={title}>
              {title}
            </span>
            {meta}
          </div>
          {subtitle && (
            <div
              data-slot="work-area-viewer-subtitle"
              className="truncate text-xs tabular-nums text-muted-foreground"
            >
              {subtitle}
            </div>
          )}
        </div>
      </div>
      <div className="work-area-viewer-actions flex shrink-0 flex-wrap items-center gap-1">
        {copyText !== undefined && <CopyContentButton text={copyText} />}
        {safeDownload && artifactAction(safeDownload, 'download', connectedAssets())}
        {actions}
      </div>
    </header>
  )
}
