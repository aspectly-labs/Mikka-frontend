import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Check, Copy, Maximize2, Play, Square } from 'lucide-react'
import { Button, Modal, SegmentedControl } from '@mikka/ui'
import { getGenUiRuntime } from './genuiRuntime'
import { useCopyFeedback } from './useCopyFeedback'
import {
  INTERACTIVE_TIMEOUT_MS,
  OFFSCREEN_STOP_MS,
  PREVIEW_MAX_BYTES,
  buildPreviewSrcDoc,
  canRunInteractiveSandbox,
  measureUtf8Bytes,
  readHostThemeTokens,
  type PreviewThemeSnapshot,
} from './richPreviewDocument'

export type RichHtmlPreviewProps = {
  kind: 'html' | 'svg'
  source: string
  title?: string
  allowInteractive?: boolean
  codeView?: ReactNode
}

function SourceCodeFallback({ source, label }: { source: string; label: string }) {
  return (
    <div
      data-slot="rich-preview-code"
      role="region"
      tabIndex={0}
      aria-label={label}
      className="capy-scroll-x overflow-x-auto bg-muted/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
    >
      <pre className="m-0 min-w-full p-3 font-mono text-xs leading-5 text-foreground">
        <code>{source}</code>
      </pre>
    </div>
  )
}

function useHostThemeSnapshot(): PreviewThemeSnapshot {
  const [snapshot, setSnapshot] = useState<PreviewThemeSnapshot>(() => readHostThemeTokens())
  useEffect(() => {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return
    const update = () => setSnapshot(readHostThemeTokens(document))
    const observer = new MutationObserver(update)
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'data-chat-font'],
    })
    return () => observer.disconnect()
  }, [])
  return snapshot
}

function useInteractiveGuards(
  active: boolean,
  containerRef: { current: HTMLDivElement | null },
  onAutoStop: () => void,
) {
  const stopRef = useRef(onAutoStop)
  stopRef.current = onAutoStop

  useEffect(() => {
    if (!active) return
    const timeoutId = setTimeout(() => stopRef.current(), INTERACTIVE_TIMEOUT_MS)
    let offscreenId: ReturnType<typeof setTimeout> | null = null

    const onVisibility = () => {
      if (typeof document !== 'undefined' && document.hidden) stopRef.current()
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibility)
    }

    let observer: IntersectionObserver | null = null
    if (typeof IntersectionObserver !== 'undefined' && containerRef.current) {
      observer = new IntersectionObserver(
        ([entry]) => {
          if (!entry) return
          if (!entry.isIntersecting) {
            if (!offscreenId) offscreenId = setTimeout(() => stopRef.current(), OFFSCREEN_STOP_MS)
          } else if (offscreenId) {
            clearTimeout(offscreenId)
            offscreenId = null
          }
        },
        { threshold: 0 },
      )
      observer.observe(containerRef.current)
    }

    return () => {
      clearTimeout(timeoutId)
      if (offscreenId) clearTimeout(offscreenId)
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibility)
      observer?.disconnect()
    }
  }, [active, containerRef])
}

function HtmlPreviewFrame({
  interactive,
  label,
  srcDoc,
  expanded,
}: {
  interactive: boolean
  label: string
  srcDoc: string
  expanded: boolean
}) {
  const frame = interactive ? (
    <iframe
      key="interactive"
      data-slot="rich-preview-frame"
      data-mode="interactive"
      sandbox="allow-scripts"
      referrerPolicy="no-referrer"
      title={label}
      srcDoc={srcDoc}
      className="block h-full w-full"
    />
  ) : (
    <iframe
      key="static"
      data-slot="rich-preview-frame"
      data-mode="static"
      sandbox=""
      referrerPolicy="no-referrer"
      loading="lazy"
      title={label}
      srcDoc={srcDoc}
      className="block h-full w-full"
    />
  )
  if (expanded) {
    return (
      <div className="h-120 w-full max-w-full overflow-hidden rounded-lg border bg-background">{frame}</div>
    )
  }
  return (
    <div className="h-64 sm:h-96 w-full max-w-full overflow-hidden rounded-lg border bg-background">
      {frame}
    </div>
  )
}

function RichPreviewToolbar({
  mode,
  canInteractive,
  interactive,
  paused,
  source,
  onModeChange,
  onStartInteractive,
  onStopInteractive,
  onExpand,
}: {
  mode: 'preview' | 'code'
  canInteractive: boolean
  interactive: boolean
  paused: boolean
  source: string
  onModeChange: (next: 'preview' | 'code') => void
  onStartInteractive: () => void
  onStopInteractive: () => void
  onExpand?: () => void
}) {
  const { t } = useTranslation('threads')
  const copyFeedback = useCopyFeedback()
  return (
    <header className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/30 px-2.5 py-1.5">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <SegmentedControl
          label={t('Preview')}
          value={mode}
          onValueChange={(next) => onModeChange(next === 'code' ? 'code' : 'preview')}
          options={[
            { value: 'preview', label: t('Preview') },
            { value: 'code', label: t('Code') },
          ]}
        />
        {canInteractive && mode === 'preview' && !interactive && (
          <Button variant="outline" onClick={onStartInteractive}>
            <Play aria-hidden="true" />
            {t('Run interactive')}
          </Button>
        )}
        {canInteractive && mode === 'preview' && interactive && (
          <Button variant="outline" onClick={onStopInteractive}>
            <Square aria-hidden="true" />
            {t('Stop')}
          </Button>
        )}
        {interactive && (
          <span
            role="status"
            data-slot="rich-preview-status"
            className="text-xs font-medium text-status-working"
          >
            {t('Interactive')}
          </span>
        )}
        {!interactive && paused && (
          <span
            role="status"
            data-slot="rich-preview-status"
            className="text-xs font-medium text-status-attention"
          >
            {t('Paused', { ns: 'inspector' })}
          </span>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <span role="status" className="text-xs text-muted-foreground">
          {copyFeedback.statusText}
        </span>
        <Button
          variant="icon"
          aria-label={t('Copy code')}
          title={t('Copy code')}
          onClick={() => void copyFeedback.copy(source)}
        >
          {copyFeedback.state === 'copied' ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
        </Button>
        {onExpand && (
          <Button variant="icon" aria-label={t('Expand')} title={t('Expand')} onClick={onExpand}>
            <Maximize2 aria-hidden="true" />
          </Button>
        )}
      </div>
    </header>
  )
}

function RichPreviewContent({
  kind,
  svgDataUrl,
  label,
  interactive,
  srcDoc,
  expanded,
  fallbackCode,
  onSvgError,
}: {
  kind: 'html' | 'svg'
  svgDataUrl: string | null
  label: string
  interactive: boolean
  srcDoc: string
  expanded: boolean
  fallbackCode: ReactNode
  onSvgError: () => void
}) {
  if (kind === 'svg') {
    if (!svgDataUrl) return <>{fallbackCode}</>
    return (
      <div
        data-slot="rich-svg-preview"
        className="flex min-h-40 w-full max-w-full items-center justify-center overflow-hidden bg-muted/25 p-4"
      >
        <img
          src={svgDataUrl}
          alt={label}
          referrerPolicy="no-referrer"
          decoding="async"
          onError={onSvgError}
          className="mx-auto block max-h-96 max-w-full rounded-md border border-border/60 bg-background object-contain"
        />
      </div>
    )
  }
  return <HtmlPreviewFrame interactive={interactive} label={label} srcDoc={srcDoc} expanded={expanded} />
}

function usePreviewDocuments(
  kind: 'html' | 'svg',
  source: string,
  interactive: boolean,
  themeSnapshot: PreviewThemeSnapshot,
) {
  const tooLarge = useMemo(() => measureUtf8Bytes(source) > PREVIEW_MAX_BYTES, [source])
  const svgPrepared = useMemo(
    () => (kind === 'svg' && !tooLarge ? getGenUiRuntime().prepareSvgDataUrl(source) : null),
    [kind, tooLarge, source],
  )
  const srcDoc = useMemo(
    () =>
      kind === 'html' && !tooLarge
        ? buildPreviewSrcDoc(source, {
            interactive,
            theme: themeSnapshot.theme,
            variables: themeSnapshot.variables,
          })
        : '',
    [kind, tooLarge, source, interactive, themeSnapshot.theme, themeSnapshot.variables],
  )
  return { tooLarge, svgPrepared, srcDoc }
}

export function RichHtmlPreview({
  kind,
  source,
  title,
  allowInteractive = true,
  codeView,
}: RichHtmlPreviewProps) {
  const { t } = useTranslation('threads')
  const [mode, setMode] = useState<'preview' | 'code'>('preview')
  const [interactive, setInteractive] = useState(false)
  const [paused, setPaused] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [svgFailed, setSvgFailed] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)
  const themeSnapshot = useHostThemeSnapshot()

  useEffect(() => {
    setSvgFailed(false)
    setInteractive(false)
    setPaused(false)
  }, [source, kind])

  useInteractiveGuards(interactive, containerRef, () => {
    setInteractive(false)
    setPaused(true)
  })

  const label = title || t('Preview')
  const { tooLarge, svgPrepared, srcDoc } = usePreviewDocuments(kind, source, interactive, themeSnapshot)
  const fallbackCode = codeView ?? <SourceCodeFallback source={source} label={label} />

  if (tooLarge) {
    return (
      <div data-slot="rich-preview-limit" className="flex min-w-0 flex-col gap-1.5">
        <p role="status" className="text-xs text-muted-foreground">
          {t('Preview limit exceeded')}
        </p>
        {fallbackCode}
      </div>
    )
  }
  if (kind === 'svg' && (svgFailed || (svgPrepared && !svgPrepared.ok))) {
    return (
      <div data-slot="rich-preview-fallback" className="min-w-0">
        {fallbackCode}
      </div>
    )
  }

  const stopInteractive = () => {
    setInteractive(false)
    setPaused(false)
  }
  const canInteractive = kind === 'html' && allowInteractive && canRunInteractiveSandbox()
  const svgDataUrl = svgPrepared?.ok ? svgPrepared.dataUrl : null
  const renderToolbar = (withExpand: boolean) => (
    <RichPreviewToolbar
      mode={mode}
      canInteractive={canInteractive}
      interactive={interactive}
      paused={paused}
      source={source}
      onModeChange={(nextMode) => {
        setMode(nextMode)
        if (nextMode === 'code') stopInteractive()
      }}
      onStartInteractive={() => {
        setPaused(false)
        setInteractive(true)
      }}
      onStopInteractive={stopInteractive}
      onExpand={withExpand ? () => setExpanded(true) : undefined}
    />
  )
  const renderView = (inModal: boolean) =>
    mode === 'preview' ? (
      <RichPreviewContent
        kind={kind}
        svgDataUrl={svgDataUrl}
        label={label}
        interactive={interactive}
        srcDoc={srcDoc}
        expanded={inModal}
        fallbackCode={fallbackCode}
        onSvgError={() => setSvgFailed(true)}
      />
    ) : (
      fallbackCode
    )

  return (
    <section
      ref={containerRef}
      data-slot="rich-html-preview"
      data-preview-kind={kind}
      data-interactive={interactive ? 'true' : 'false'}
      className="flex min-w-0 max-w-full flex-col overflow-hidden rounded-xl border bg-card"
    >
      {renderToolbar(true)}
      {!expanded && <div className="min-w-0 max-w-full p-2.5">{renderView(false)}</div>}
      {expanded && (
        <Modal title={label} closeLabel={t('Close', { ns: 'shell' })} close={() => setExpanded(false)}>
          <div className="flex min-w-0 max-w-full flex-col gap-2.5">
            {renderToolbar(false)}
            {renderView(true)}
          </div>
        </Modal>
      )}
    </section>
  )
}

export default RichHtmlPreview
