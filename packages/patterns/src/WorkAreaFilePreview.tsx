import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, SegmentedControl } from '@mikka/ui'
import { FileCode2 } from 'lucide-react'
import { Notice } from './controls'
import { FileStatusBadge, type ParsedDiffFile } from './DiffViewer'
import { DiffViewSection } from './InspectorDiffTab'
import { OpenInIdeMenu } from './OpenInIdeMenu'
import type { WorkspaceOpenTarget } from './openInIdeModel'
import { CodeViewer, ImageViewer } from './WorkAreaViewers'
import { extractCodeExcerpts, type WorkAreaTab } from './workAreaModel'

export default function WorkAreaFilePreview({
  scope,
  tab,
  diffFile,
  changesLoading,
  changesError,
  tooLarge,
  workspaceTarget,
  refetchChanges,
  onOpenDiffTab,
}: {
  scope: string
  tab: Exclude<WorkAreaTab, { kind: 'artifact' }>
  diffFile?: ParsedDiffFile
  changesLoading: boolean
  changesError: unknown
  tooLarge: boolean
  workspaceTarget?: WorkspaceOpenTarget
  refetchChanges: () => void
  onOpenDiffTab: () => void
}) {
  const { t } = useTranslation('inspector')
  const [mode, setMode] = useState<'diff' | 'code'>('diff')
  if (tab.kind === 'image') return <ImageViewer scope={scope} tab={tab} />
  const excerpts = diffFile ? extractCodeExcerpts(diffFile) : []
  const fileTarget: WorkspaceOpenTarget = workspaceTarget
    ? { ...workspaceTarget, filePath: tab.path, copyPath: tab.path }
    : {
        localPath: null,
        filePath: tab.path,
        copyPath: tab.path,
        branch: null,
        gitCheckoutCommand: null,
        canOpenLocally: false,
        isMacPlatform: true,
      }

  return (
    <div data-slot="work-area-file-preview" className="flex flex-col gap-3">
      <div className="work-area-file-bar flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card px-3 py-2 text-xs">
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          <FileCode2 aria-hidden="true" />
          <code className="min-w-0 truncate text-foreground" title={tab.path}>
            {tab.path}
          </code>
          {tab.status && <FileStatusBadge status={tab.status} />}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {excerpts.length > 0 && (
            <SegmentedControl
              label={t('File view')}
              value={mode}
              onValueChange={(next) => setMode(next === 'code' ? 'code' : 'diff')}
              options={[
                { value: 'diff', label: t('Diff') },
                { value: 'code', label: t('Code excerpts') },
              ]}
            />
          )}
          <OpenInIdeMenu target={fileTarget} label={t('Open file actions')} />
        </div>
      </div>
      {changesError ? <Notice error={changesError} retry={refetchChanges} /> : null}
      {changesLoading && !diffFile && (
        <p role="status" className="text-xs text-muted-foreground">
          {t('Loading file preview…')}
        </p>
      )}
      {diffFile ? (
        mode === 'code' && excerpts.length > 0 ? (
          <CodeViewer title={tab.path} content={excerpts} />
        ) : (
          <DiffViewSection files={[diffFile]} source="checkpoint" />
        )
      ) : (
        !changesLoading &&
        !changesError && (
          <div className="flex flex-col items-center gap-2 rounded-lg border bg-card p-4 text-center text-xs text-muted-foreground">
            <p>
              {tooLarge
                ? t('These changes are too large to preview.', { ns: 'threads' })
                : t('No text diff available for this file')}
            </p>
            <Button variant="outline" onClick={onOpenDiffTab}>
              {t('View in Diff tab')}
            </Button>
          </div>
        )
      )}
    </div>
  )
}
