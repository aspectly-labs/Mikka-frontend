import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, SegmentedControl } from '@mikka/ui'
import { FileCode2 } from 'lucide-react'
import { Notice } from './controls'
import { FileStatusBadge, type ParsedDiffFile } from './DiffViewer'
import { DiffViewSection } from './InspectorDiffTab'
import { CodeViewer, CsvTableViewer, DocumentViewer } from './WorkAreaViewers'
import {
  detectLanguageFromPath,
  extractCodeFromDiffFile,
  fileExtension,
  inferArtifactPreviewKind,
  type WorkAreaTab,
} from './workAreaModel'

export function WorkAreaFilePreview({
  tab,
  diffFile,
  changesLoading,
  changesError,
  refetchChanges,
  onOpenDiffTab,
}: {
  tab: Extract<WorkAreaTab, { kind: 'file' }>
  diffFile?: ParsedDiffFile
  changesLoading?: boolean
  changesError?: unknown
  refetchChanges?: () => void
  onOpenDiffTab?: () => void
}) {
  const { t } = useTranslation('inspector')
  const [mode, setMode] = useState<'diff' | 'code'>('diff')
  const directContent = tab.content
  if (typeof directContent === 'string') {
    const kind = inferArtifactPreviewKind(tab.path, 'markdown')
    if (kind === 'csv') {
      return (
        <CsvTableViewer
          title={tab.path}
          content={directContent}
          delimiter={fileExtension(tab.path) === 'tsv' ? '\t' : ','}
        />
      )
    }
    if (kind === 'document') return <DocumentViewer title={tab.path} content={directContent} />
    return <CodeViewer title={tab.path} content={directContent} language={tab.language} />
  }

  const extractedCode = diffFile ? extractCodeFromDiffFile(diffFile) : null
  return (
    <div data-slot="work-area-file-preview" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card px-3 py-2 text-xs">
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          <FileCode2 aria-hidden="true" />
          <code className="min-w-0 truncate text-foreground" title={tab.path}>
            {tab.path}
          </code>
          {tab.status && <FileStatusBadge status={tab.status} />}
        </div>
        {diffFile && extractedCode && (
          <SegmentedControl
            label={t('File view')}
            value={mode}
            onValueChange={(next) => setMode(next === 'code' ? 'code' : 'diff')}
            options={[
              { value: 'diff', label: t('Diff') },
              { value: 'code', label: t('Code') },
            ]}
          />
        )}
      </div>
      {changesError ? <Notice error={changesError} retry={refetchChanges} /> : null}
      {changesLoading && !diffFile && (
        <p role="status" className="text-xs text-muted-foreground">
          {t('Loading file preview…')}
        </p>
      )}
      {diffFile ? (
        mode === 'code' && extractedCode ? (
          <CodeViewer title={tab.path} content={extractedCode} language={detectLanguageFromPath(tab.path)} />
        ) : (
          <DiffViewSection files={[diffFile]} source="checkpoint" />
        )
      ) : (
        !changesLoading &&
        !changesError && (
          <div className="flex flex-col items-center gap-2 rounded-lg border bg-card p-4 text-center text-xs text-muted-foreground">
            <p>{t('No text diff available for this file')}</p>
            {onOpenDiffTab && (
              <Button variant="outline" onClick={onOpenDiffTab}>
                {t('View in Diff tab')}
              </Button>
            )}
          </div>
        )
      )}
    </div>
  )
}
