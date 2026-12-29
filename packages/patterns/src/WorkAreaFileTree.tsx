import { useMemo, useState, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import type { ThreadFileStatus } from '@mikka/client'
import { Button, Disclosure, SegmentedControl } from '@mikka/ui'
import { File, FileCode2, FileJson, FileSpreadsheet, FileText, Folder, FolderOpen, Image } from 'lucide-react'
import { formatArtifactTimestamp } from './artifactHelpers'
import { FileStatusBadge, threadFileStatusLabel } from './DiffViewer'
import {
  buildFileTree,
  detectLanguageFromPath,
  fileExtension,
  formatByteSize,
  hasNestedPaths,
  resolveFileTreeFocusIndex,
  type FileTreeNode,
  type WorkAreaFileEntry,
  type WorkAreaPreviewKind,
} from './workAreaModel'

const STATUS_SHORT_CODE: Record<ThreadFileStatus, string> = {
  added: 'A',
  modified: 'M',
  deleted: 'D',
  renamed: 'R',
  untracked: 'U',
}

function fileIconKind(path: string): WorkAreaPreviewKind | 'file' {
  const ext = fileExtension(path)
  if (ext === 'csv' || ext === 'tsv') return 'csv'
  if (ext === 'png' || ext === 'jpg' || ext === 'jpeg' || ext === 'gif' || ext === 'webp' || ext === 'avif')
    return 'image'
  if (ext === 'md' || ext === 'markdown' || ext === 'mdx' || ext === 'txt') return 'document'
  if (ext === 'html' || ext === 'htm') return 'html'
  if (detectLanguageFromPath(path)) return 'code'
  return 'file'
}

function FileTypeIcon({ path }: { path: string }) {
  const ext = fileExtension(path)
  const kind = fileIconKind(path)
  const glyph =
    kind === 'csv' ? (
      <FileSpreadsheet aria-hidden="true" />
    ) : ext === 'json' || ext === 'jsonc' ? (
      <FileJson aria-hidden="true" />
    ) : kind === 'image' ? (
      <Image aria-hidden="true" />
    ) : kind === 'document' ? (
      <FileText aria-hidden="true" />
    ) : kind === 'code' || kind === 'html' ? (
      <FileCode2 aria-hidden="true" />
    ) : (
      <File aria-hidden="true" />
    )
  return (
    <span
      aria-hidden="true"
      data-preview-kind={kind === 'file' ? undefined : kind}
      className="work-area-tree-icon inline-flex shrink-0 items-center text-muted-foreground"
    >
      {glyph}
    </span>
  )
}

function isRowVisibleInTree(el: HTMLElement, tree: HTMLElement): boolean {
  let panel = el.closest<HTMLElement>('[data-slot="collapsible-panel"]')
  while (panel && tree.contains(panel)) {
    const container = panel.parentElement
    const trigger = container?.querySelector<HTMLElement>(':scope > [data-slot="collapsible-trigger"]')
    if (panel.hidden || trigger?.getAttribute('aria-expanded') === 'false') return false
    panel = container?.parentElement?.closest<HTMLElement>('[data-slot="collapsible-panel"]') ?? null
  }
  return true
}

function visibleTreeRows(tree: HTMLElement): HTMLElement[] {
  const all = Array.from(
    tree.querySelectorAll<HTMLElement>(
      '[data-slot="collapsible-trigger"], [data-slot="file-tree-file"] > [data-slot="button"]',
    ),
  )
  return all.filter((el) => isRowVisibleInTree(el, tree))
}

function handleFileTreeKeyDown(event: KeyboardEvent<HTMLElement>) {
  if (event.nativeEvent?.isComposing || event.altKey || event.ctrlKey || event.metaKey) return
  const current = event.currentTarget
  const tree = current.closest<HTMLElement>('.work-area-tree')
  if (!tree) return
  const { key } = event
  if (key === 'ArrowRight' && current.dataset.slot === 'collapsible-trigger') {
    event.preventDefault()
    if (current.getAttribute('aria-expanded') === 'false') {
      current.click()
      return
    }
    const rows = visibleTreeRows(tree)
    rows[rows.indexOf(current) + 1]?.focus()
    return
  }
  if (key === 'ArrowLeft') {
    if (current.dataset.slot === 'collapsible-trigger' && current.getAttribute('aria-expanded') === 'true') {
      event.preventDefault()
      current.click()
      return
    }
    const currentFolder = current.closest<HTMLElement>('[data-slot="file-tree-folder"]')
    const parentFolder =
      current.dataset.slot === 'collapsible-trigger'
        ? currentFolder?.parentElement?.closest<HTMLElement>('[data-slot="file-tree-folder"]')
        : currentFolder
    const parentTrigger = parentFolder?.querySelector<HTMLElement>(
      ':scope > [data-slot="collapsible"] > [data-slot="collapsible-trigger"]',
    )
    if (parentTrigger && parentTrigger !== current) {
      event.preventDefault()
      parentTrigger.focus()
    }
    return
  }
  const rows = visibleTreeRows(tree)
  const targetIndex = resolveFileTreeFocusIndex(rows.length, rows.indexOf(current), key)
  if (targetIndex === null) return
  event.preventDefault()
  rows[targetIndex]?.focus()
}

function FileRowMetadata({ size, updatedAt }: { size?: number | null; updatedAt?: string | null }) {
  const sizeLabel = formatByteSize(size)
  if (!sizeLabel && !updatedAt) return null
  return (
    <span className="work-area-tree-meta flex shrink-0 items-center gap-2 text-xs tabular-nums text-muted-foreground">
      {sizeLabel && <span data-slot="file-tree-size">{sizeLabel}</span>}
      {updatedAt && <span data-slot="file-tree-updated">{formatArtifactTimestamp(updatedAt)}</span>}
    </span>
  )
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
                onTriggerKeyDown={handleFileTreeKeyDown}
                trigger={
                  <span className="flex min-w-0 flex-1 items-center gap-1.5">
                    <span
                      aria-hidden="true"
                      className="work-area-folder-closed work-area-tree-icon inline-flex shrink-0 items-center text-muted-foreground"
                    >
                      <Folder aria-hidden="true" />
                    </span>
                    <span
                      aria-hidden="true"
                      className="work-area-folder-open work-area-tree-icon inline-flex shrink-0 items-center text-muted-foreground"
                    >
                      <FolderOpen aria-hidden="true" />
                    </span>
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
              onKeyDown={handleFileTreeKeyDown}
              onClick={() => onSelectFile?.(node)}
            >
              <FileTypeIcon path={node.path} />
              <span aria-hidden="true" className="min-w-0 flex-1 truncate font-mono text-foreground">
                {node.name}
              </span>
              <span className="sr-only">{node.path}</span>
              <FileRowMetadata size={node.size} updatedAt={node.updatedAt} />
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
  const tree = useMemo(() => buildFileTree(files), [files])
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
  onSelectFile,
}: {
  files: readonly WorkAreaFileEntry[]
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
        <FileTreeView files={files} slot="thread-files-list" onSelectFile={onSelectFile} />
      ) : (
        <ul
          data-slot="thread-files-list"
          className="work-area-flat-list flex flex-col divide-y rounded-lg border bg-card"
        >
          {files.map((file, idx) => (
            <li key={file.path + ':' + file.status + ':' + idx}>
              <Button variant="row" title={file.path} onClick={() => onSelectFile?.(file)}>
                <FileTypeIcon path={file.path} />
                <code className="min-w-0 flex-1 truncate text-foreground">{file.path}</code>
                <FileRowMetadata size={file.size} updatedAt={file.updatedAt} />
                <FileStatusBadge status={file.status} />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
