import { Suspense, useEffect, useLayoutEffect, useRef, useState, type Dispatch, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { ArtifactDetail } from '@mikka/client'
import { Button } from '@mikka/ui'
import { Image as ImageIcon, Maximize2, RefreshCw } from 'lucide-react'
import {
  ArtifactDetailModal,
  ArtifactEditorBinding,
  ArtifactLoadBoundary,
  ArtifactShareBinding,
  ArtifactStatusBanner,
  ArtifactEditTrigger,
} from './ArtifactDetailDrawer'
import { useArtifactDetailState, useArtifactEditor, type ArtifactDetailState } from './useArtifactEditor'
import { renderArtifactVersionPicker } from './ArtifactDetailSections'
import { ArtifactQuoteAction } from './ArtifactQuoteAction'
import { ArtifactHtmlPreview } from './ArtifactHtmlPreview'
import {
  artifactDisplayKindLabel,
  formatArtifactStatus,
  formatArtifactTitle,
  formatArtifactVersionSubtitle,
  isArtifactEditable,
  safeArtifactDownloadUrl,
  safeArtifactFrameUrl,
  toArtifactNoticeError,
} from './artifactHelpers'
import { Icon, Notice } from './controls'
import { LazyRichHtmlPreview } from './lazyGenUi'
import { ViewerHeader } from './WorkAreaViewerHeader'
import { CodeViewer, CsvTableViewer, DocumentViewer } from './WorkAreaViewers'
import {
  detectLanguageFromPath,
  fileExtension,
  inferArtifactPreviewKind,
  isWorkAreaAccessDenied,
  type WorkAreaAction,
  type WorkAreaTab,
} from './workAreaModel'

function renderArtifactTextViewer({
  detail,
  selectedVersion,
  text,
  format,
  downloadUrl,
  kindLabel,
  issueChip,
  headerActions,
}: {
  detail: ArtifactDetail
  selectedVersion: number
  text: string
  format?: string
  downloadUrl: string | null
  kindLabel: string
  issueChip: ReactNode
  headerActions: ReactNode
}) {
  const title = formatArtifactTitle(detail.title)
  const ext = fileExtension(title)
  const previewKind = inferArtifactPreviewKind(title, detail.kind, format)
  const subtitle = formatArtifactVersionSubtitle(detail, selectedVersion, {
    includeVersion: detail.versions.length <= 1,
  })
  if (ext === 'svg') {
    return (
      <div data-slot="work-area-svg-viewer" className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <ViewerHeader
          icon={<ImageIcon aria-hidden="true" />}
          title={title}
          subtitle={subtitle}
          meta={issueChip}
          downloadUrl={downloadUrl}
          actions={headerActions}
        />
        <div className="min-h-0 flex-1 overflow-auto p-3">
          <Suspense fallback={<pre className="p-3 font-mono text-xs">{text}</pre>}>
            <LazyRichHtmlPreview kind="svg" source={text} title={title} allowInteractive={false} />
          </Suspense>
        </div>
      </div>
    )
  }
  if (previewKind === 'csv') {
    return (
      <CsvTableViewer
        key={selectedVersion}
        title={title}
        content={text}
        subtitle={subtitle}
        meta={issueChip}
        delimiter={ext === 'tsv' ? '\t' : ','}
        downloadUrl={downloadUrl}
        actions={headerActions}
      />
    )
  }
  if (previewKind === 'code') {
    return (
      <CodeViewer
        title={title}
        content={text}
        subtitle={subtitle}
        meta={issueChip}
        language={detectLanguageFromPath(title)}
        downloadUrl={downloadUrl}
        actions={headerActions}
      />
    )
  }
  return (
    <DocumentViewer
      title={title}
      content={text}
      subtitle={subtitle}
      meta={
        <>
          <span
            data-slot="artifact-kind-badge"
            className="rounded-md bg-muted px-1.5 py-0.5 font-medium text-foreground"
          >
            {kindLabel}
          </span>
          {issueChip}
        </>
      }
      downloadUrl={downloadUrl}
      actions={headerActions}
    />
  )
}

function WorkAreaArtifactTextSection({
  s,
  detail,
  selectedVersion,
  format,
  kindLabel,
  issueChip,
  versionPicker,
  utilityIcons,
}: {
  s: ArtifactDetailState
  detail: ArtifactDetail
  selectedVersion: number
  format?: string
  kindLabel: string
  issueChip: ReactNode
  versionPicker: ReactNode
  utilityIcons: ReactNode
}) {
  const { t } = useTranslation('inspector')
  const { ui, textQuery, text } = s
  // Returning to an editor should keep focus on the tab that activated it.
  const [restored, setRestored] = useState(ui.editing)
  if (restored && !ui.editing) setRestored(false)
  const downloadUrl = safeArtifactDownloadUrl(detail.id, selectedVersion)

  if (ui.editBaseVersion !== null && isArtifactEditable(detail) && typeof text === 'string') {
    return (
      <section data-slot="artifact-markdown-section" className="flex flex-col gap-2">
        <ArtifactEditorBinding s={s} editBaseVersion={ui.editBaseVersion} autoFocus={!restored} />
      </section>
    )
  }

  return (
    <section data-slot="artifact-markdown-section" className="flex flex-col gap-2">
      <Notice error={toArtifactNoticeError(textQuery.error)} retry={() => void textQuery.refetch()} />
      {!textQuery.error && text === undefined && (
        <p role="status" className="text-xs text-muted-foreground">
          {t('Loading document…')}
        </p>
      )}
      {text === null && (
        <p className="rounded-lg border bg-card p-4 text-center text-xs text-muted-foreground">
          {t('No document content available')}
        </p>
      )}
      {typeof text === 'string' &&
        renderArtifactTextViewer({
          detail,
          selectedVersion,
          text,
          format,
          downloadUrl,
          kindLabel,
          issueChip,
          headerActions: (
            <>
              <ArtifactQuoteAction key={selectedVersion} s={s} />
              <ArtifactEditTrigger s={s} detail={detail} />
              {versionPicker}
              {utilityIcons}
            </>
          ),
        })}
    </section>
  )
}

function ArtifactMetaBar({
  kindLabel,
  versionNode,
  issueChip,
  utilityIcons,
}: {
  kindLabel: string
  versionNode: ReactNode
  issueChip: ReactNode
  utilityIcons: ReactNode
}) {
  return (
    <div
      data-slot="artifact-meta"
      className="work-area-meta-bar flex flex-wrap items-center justify-between gap-2 text-xs"
    >
      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
        <span
          data-slot="artifact-kind-badge"
          className="rounded-md bg-muted px-1.5 py-0.5 font-medium text-foreground"
        >
          {kindLabel}
        </span>
        {versionNode}
        {issueChip}
      </div>
      <div className="flex shrink-0 items-center gap-1">{utilityIcons}</div>
    </div>
  )
}

type ArtifactTabProps = {
  scope: string
  tab: Extract<WorkAreaTab, { kind: 'artifact' }>
}

// The keyed tab owns one mutation session. Only its visible view reads artifact data.
export default function WorkAreaArtifactPane({
  scope,
  tab,
  show,
  dispatch,
}: ArtifactTabProps & { show?: (body: ReactNode) => void; dispatch: Dispatch<WorkAreaAction> }) {
  const editor = useArtifactEditor(scope, tab.artifactId)
  const { ui, actions } = editor
  const dirty = ui.editing && (ui.draftContent !== ui.editBaseContent || ui.draftTitle !== ui.editBaseTitle)
  const edit = actions.save.isPending ? 'saving' : dirty ? 'unsaved' : undefined
  // A save can finish after leaving the workspace tab, when no reader is mounted.
  useEffect(() => {
    if (ui.editing && isWorkAreaAccessDenied(actions.save.error)) {
      editor.dispatch({ type: 'switchArtifact', artifactId: ui.artifactId })
    }
  }, [ui.editing, actions.save.error, editor.dispatch, ui.artifactId])
  useLayoutEffect(() => {
    if (tab.edit !== edit) dispatch({ type: 'edit', id: tab.id, edit })
  }, [dispatch, tab.id, tab.edit, edit])
  if (!show && (editor.ui.createdShare || editor.ui.confirmRevoke)) editor.dispatch({ type: 'hideTab' })
  useLayoutEffect(() => () => show?.(null), [show])
  useLayoutEffect(() => {
    show?.(<WorkAreaArtifactBody key={tab.id} scope={scope} tab={tab} editor={editor} />)
  })
  return null
}

function useClearUnavailableDraft(s: ArtifactDetailState) {
  const { ui, dispatch, detail, detailQuery, textQuery } = s
  const error = detailQuery.error ?? textQuery.error
  const unavailable =
    isWorkAreaAccessDenied(error) ||
    detailQuery.data === null ||
    (detail && (!isArtifactEditable(detail) || s.text === null))
  useEffect(() => {
    if (ui.editing && unavailable) dispatch({ type: 'switchArtifact', artifactId: ui.artifactId })
  }, [ui.editing, unavailable, dispatch, ui.artifactId])
}

function WorkAreaArtifactBody({
  scope,
  tab,
  editor,
}: ArtifactTabProps & { editor: ReturnType<typeof useArtifactEditor> }) {
  const { t } = useTranslation('inspector')
  const [drawerOpen, setDrawerOpen] = useState(false)
  const expand = useRef<HTMLButtonElement>(null)
  const s = useArtifactDetailState(scope, editor, tab.recorded)
  useClearUnavailableDraft(s)
  function closeDrawer() {
    setDrawerOpen(false)
    requestAnimationFrame(() => expand.current?.focus({ preventScroll: true }))
  }
  if (isWorkAreaAccessDenied(s.actions.save.error)) {
    return <Notice error={toArtifactNoticeError(s.actions.save.error)} retry={s.reloadLatest} />
  }
  if (drawerOpen) return <ArtifactDetailModal s={s} close={closeDrawer} />
  const { ui, dispatch, detail, selectedVersion, actions } = s
  const statusMessage = formatArtifactStatus(ui.status)
  const fetching = s.detailQuery.isFetching || s.textQuery.isFetching
  const hasRichViewer =
    detail?.kind === 'markdown' && selectedVersion !== null && !ui.editing && typeof s.text === 'string'
  const kindLabel = detail ? artifactDisplayKindLabel(detail.title, detail.kind, tab.format, t) : ''
  const issueChip = detail?.issueKey ? (
    <span className="rounded-md border bg-card px-1.5 py-0.5 font-mono text-muted-foreground">
      {detail.issueKey}
    </span>
  ) : null
  const versionPicker =
    s.recorded || (detail && detail.versions.length <= 1 && !hasRichViewer) ? (
      <span
        title={s.recorded ? t('Recorded version') : undefined}
        className="rounded-md border bg-card px-1.5 py-0.5 text-xs tabular-nums text-muted-foreground"
      >
        v{selectedVersion}
      </span>
    ) : detail && selectedVersion !== null ? (
      renderArtifactVersionPicker({
        detail,
        selectedVersion,
        editing: ui.editing,
        onSelectVersion: (next) => {
          actions.save.reset()
          dispatch({ type: 'selectVersion', version: next === detail.latestVersion ? null : next })
        },
        t,
      })
    ) : null
  const utilityIcons = (
    <>
      <Button
        ref={expand}
        variant="icon"
        title={t('Open in drawer')}
        aria-label={t('Open in drawer')}
        onClick={() => setDrawerOpen(true)}
      >
        <Maximize2 aria-hidden="true" />
      </Button>
      <Icon label={t('Refresh artifact')} action={s.reloadLatest} disabled={fetching || ui.editing}>
        <RefreshCw aria-hidden="true" />
      </Icon>
    </>
  )

  return (
    <div data-slot="artifact-detail" className="flex flex-col gap-3 wrap-anywhere">
      <ArtifactLoadBoundary s={s} />
      {detail && selectedVersion !== null && (
        <>
          {!hasRichViewer && (
            <ArtifactMetaBar
              kindLabel={kindLabel}
              versionNode={versionPicker}
              issueChip={issueChip}
              utilityIcons={utilityIcons}
            />
          )}
          <ArtifactStatusBanner message={statusMessage} />
          {detail.kind === 'markdown' ? (
            <WorkAreaArtifactTextSection
              s={s}
              detail={detail}
              selectedVersion={selectedVersion}
              format={tab.format}
              kindLabel={kindLabel}
              issueChip={issueChip}
              versionPicker={versionPicker}
              utilityIcons={utilityIcons}
            />
          ) : (
            <ArtifactHtmlPreview
              title={detail.title}
              frameUrl={safeArtifactFrameUrl(detail.id, selectedVersion)}
              downloadUrl={safeArtifactDownloadUrl(detail.id, selectedVersion)}
            />
          )}
          <ArtifactShareBinding s={s} detail={detail} />
        </>
      )}
    </div>
  )
}
