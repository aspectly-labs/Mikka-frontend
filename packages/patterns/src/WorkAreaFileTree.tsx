import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { ThreadFileStatus } from '@mikka/client'
import { Button, Disclosure, SegmentedControl } from '@mikka/ui'
import { File, FileCode2, FileJson, FileSpreadsheet, FileText, FolderOpen, Image } from 'lucide-react'
import { FileStatusBadge, threadFileStatusLabel } from './DiffViewer'
import {
  buildFileTree,
  detectLanguageFromPath,
  fileExtension,
  hasNestedPaths,
  type FileTreeNode,
  type WorkAreaFileEntry,
} from './workAreaModel'

const STATUS_SHORT_CODE: Record<ThreadFileStatus, string> = {
  added: 'A',
  modified: 'M',
  deleted: 'D',
  renamed: 'R',
  untracked: 'U',
}

function FileTypeIcon({ path }: { path: string }) {
  const ext = fileExtension(path)
  if (ext === 'csv' || ext === 'tsv') return <FileSpreadsheet aria-hidden="true" />
  if (ext === 'json' || ext === 'jsonc') return <FileJson aria-hidden="true" />
  if (ext === 'png' || ext === 'jpg' || ext === 'jpeg' || ext === 'gif' || ext === 'webp' || ext === 'avif')
    return <Image aria-hidden="true" />
  if (ext === 'md' || ext === 'markdown' || ext === 'mdx' || ext === 'txt')
    return <FileText aria-hidden="true" />
  if (detectLanguageFromPath(path)) return <FileCode2 aria-hidden="true" />
  return <File aria-hidden="true" />
}

function FileTreeBranch({
  nodes,
  activePath,
  onSelectFile,
}: {
  nodes: readonly FileTreeNode[]
  activePath?: string | null
  onSelectFile?: (file: WorkAreaFileEntry) => void
}) {
  return (
    <ul className="flex flex-col gap-0.5">
      {nodes.map((node) => {
        if (node.kind === 'folder') {
          return (
            <li key={'folder:' + node.path} data-slot="file-tree-folder">
              <Disclosure
                defaultOpen
                trigger={
                  <span className="flex min-w-0 flex-1 items-center gap-1.5">
                    <FolderOpen aria-hidden="true" />
                    <span className="min-w-0 flex-1 truncate font-mono text-foreground" title={node.path}>
                      {node.name}
                    </span>
                    <span className="shrink-0 tabular-nums text-xs text-muted-foreground">
                      {node.fileCount}
                    </span>
                  </span>
                }
              >
                <div className="work-area-tree-branch">
                  <FileTreeBranch nodes={node.children} activePath={activePath} onSelectFile={onSelectFile} />
                </div>
              </Disclosure>
            </li>
          )
        }
        const statusLabel = threadFileStatusLabel(node.status)
        return (
          <li key={'file:' + node.path + ':' + node.status} data-slot="file-tree-file">
            <Button
              variant="row"
              aria-current={activePath === node.path ? 'page' : undefined}
              title={node.path}
              onClick={() => onSelectFile?.(node)}
            >
              <FileTypeIcon path={node.path} />
              <span aria-hidden="true" className="min-w-0 flex-1 truncate font-mono">
                {node.name}
              </span>
              <span className="sr-only">{node.path}</span>
              <span
                data-slot="file-tree-status"
                data-status={node.status}
                title={statusLabel}
                className="work-area-tree-status"
              >
                <span aria-hidden="true">{STATUS_SHORT_CODE[node.status]}</span>
                <span className="sr-only">{statusLabel}</span>
              </span>
            </Button>
          </li>
        )
      })}
    </ul>
  )
}

export function FileTreeView({
  files,
  activePath,
  slot,
  onSelectFile,
}: {
  files: readonly WorkAreaFileEntry[]
  activePath?: string | null
  slot?: string
  onSelectFile?: (file: WorkAreaFileEntry) => void
}) {
  const { t } = useTranslation('inspector')
  const tree = buildFileTree(files)
  return (
    <div
      data-slot={slot ?? 'work-area-file-tree'}
      aria-label={t('File tree')}
      className="work-area-tree rounded-lg border bg-card p-1.5"
    >
      <FileTreeBranch nodes={tree} activePath={activePath} onSelectFile={onSelectFile} />
    </div>
  )
}

export function ChangedFilesView({
  files,
  activePath,
  onSelectFile,
}: {
  files: readonly WorkAreaFileEntry[]
  activePath?: string | null
  onSelectFile?: (file: WorkAreaFileEntry) => void
}) {
  const { t } = useTranslation('inspector')
  const nested = useMemo(() => hasNestedPaths(files), [files])
  const [preference, setPreference] = useState<'tree' | 'flat' | null>(null)
  const mode = preference ?? (nested ? 'tree' : 'flat')
  return (
    <div className="flex flex-col gap-2">
      {nested && (
        <div className="flex items-center justify-end">
          <SegmentedControl
            label={t('File view')}
            value={mode}
            onValueChange={(next) => setPreference(next === 'flat' ? 'flat' : 'tree')}
            options={[
              { value: 'tree', label: t('Tree') },
              { value: 'flat', label: t('List') },
            ]}
          />
        </div>
      )}
      {mode === 'tree' ? (
        <FileTreeView
          files={files}
          slot="thread-files-list"
          activePath={activePath}
          onSelectFile={onSelectFile}
        />
      ) : (
        <ul data-slot="thread-files-list" className="flex flex-col divide-y rounded-lg border bg-card">
          {files.map((file, idx) => (
            <li key={file.path + ':' + file.status + ':' + idx}>
              <Button
                variant="row"
                aria-current={activePath === file.path ? 'page' : undefined}
                title={file.path}
                onClick={() => onSelectFile?.(file)}
              >
                <FileTypeIcon path={file.path} />
                <code className="min-w-0 flex-1 truncate text-foreground">{file.path}</code>
                <FileStatusBadge status={file.status} />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
