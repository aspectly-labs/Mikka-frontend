import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { connectedAssets } from '@mikka/client'
import { Button } from '@mikka/ui'
import { Check, Copy, Maximize2 } from 'lucide-react'
import { artifactAction } from './ArtifactHtmlPreview'
import { Icon } from './controls'
import { useCopyFeedback } from './useCopyFeedback'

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
  meta,
  copyText,
  downloadUrl,
  actions,
  onOpenDrawer,
}: {
  icon: ReactNode
  title: string
  meta?: ReactNode
  copyText?: string
  downloadUrl?: string | null
  actions?: ReactNode
  onOpenDrawer?: () => void
}) {
  const { t } = useTranslation('inspector')
  return (
    <div
      data-slot="work-area-viewer-header"
      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card px-3 py-2 text-xs"
    >
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
        <span aria-hidden="true" className="inline-flex shrink-0 text-muted-foreground">
          {icon}
        </span>
        <span className="min-w-0 truncate font-medium text-foreground" title={title}>
          {title}
        </span>
        {meta}
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-1">
        {copyText !== undefined && <CopyContentButton text={copyText} />}
        {downloadUrl && artifactAction(downloadUrl, 'download', connectedAssets())}
        {actions}
        {onOpenDrawer && (
          <Icon label={t('Open in drawer')} action={onOpenDrawer}>
            <Maximize2 aria-hidden="true" />
          </Icon>
        )}
      </div>
    </div>
  )
}
