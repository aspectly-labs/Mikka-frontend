import { i18n } from '@mikka/i18n'
import type { ChangedFile } from '@mikka/client'
export type DiffLineKind = 'context' | 'add' | 'remove' | 'meta'
export type DiffLine = { kind: DiffLineKind; text: string; oldLine?: number; newLine?: number }
export type DiffHunk = {
  header: string
  lines: DiffLine[]
  unchangedBefore?: number
  unchangedAfter?: number
}
export type ParsedDiffFile = {
  path: string
  previousPath?: string | null
  status?: ChangedFile['status']
  binary?: boolean
  patchUnavailable?: boolean
  url?: string
  additions: number
  deletions: number
  hunks: DiffHunk[]
}
export type SplitDiffRow = { left: DiffLine | null; right: DiffLine | null }

export function toSplitDiffRows(lines: DiffLine[]): SplitDiffRow[] {
  const rows: SplitDiffRow[] = []
  let index = 0
  while (index < lines.length) {
    const line = lines[index]
    if (line.kind === 'context') {
      rows.push({ left: line, right: line })
      index++
      continue
    }
    if (line.kind === 'meta') {
      rows.push({ left: line, right: null })
      index++
      continue
    }
    const removals: DiffLine[] = []
    while (index < lines.length && lines[index].kind === 'remove') removals.push(lines[index++])
    const additions: DiffLine[] = []
    while (index < lines.length && lines[index].kind === 'add') additions.push(lines[index++])
    const count = Math.max(removals.length, additions.length)
    for (let i = 0; i < count; i++) rows.push({ left: removals[i] ?? null, right: additions[i] ?? null })
  }
  return rows
}

const hunkHeaderPattern = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/
function stripDiffPrefix(rawPath: string) {
  const cleaned = rawPath.trim().split('\t')[0].trim()
  if (cleaned === '/dev/null') return ''
  return cleaned.replace(/^[ab]\//, '')
}

export function changedFileToDiffFile(file: ChangedFile): ParsedDiffFile {
  const hunks: DiffHunk[] = []
  let currentLines: DiffLine[] = []
  let pendingUnchanged = 0

  for (const block of file.blocks) {
    if (block.kind === 'unchanged') {
      if (currentLines.length > 0) {
        hunks.push({
          header: '',
          lines: currentLines,
          ...(pendingUnchanged > 0 ? { unchangedBefore: pendingUnchanged } : {}),
        })
        currentLines = []
        pendingUnchanged = block.count
      } else {
        pendingUnchanged += block.count
      }
      continue
    }
    const line = block.line
    currentLines.push({
      kind: line.kind === 'added' ? 'add' : line.kind === 'removed' ? 'remove' : 'context',
      text: line.text,
      ...(line.old !== null ? { oldLine: line.old } : {}),
      ...(line.new !== null ? { newLine: line.new } : {}),
    })
  }

  if (currentLines.length > 0) {
    hunks.push({
      header: '',
      lines: currentLines,
      ...(pendingUnchanged > 0 ? { unchangedBefore: pendingUnchanged } : {}),
    })
  } else if (pendingUnchanged > 0) {
    if (hunks.length > 0) {
      const last = hunks[hunks.length - 1]
      last.unchangedAfter = (last.unchangedAfter ?? 0) + pendingUnchanged
    } else {
      hunks.push({ header: '', lines: [], unchangedBefore: pendingUnchanged })
    }
  }

  return {
    path: file.path,
    previousPath: file.previousPath,
    status: file.status,
    binary: file.binary,
    ...(file.url ? { url: file.url } : {}),
    additions: file.additions,
    deletions: file.deletions,
    hunks,
  }
}

export function changedFilesToDiffFiles(files: readonly ChangedFile[]): ParsedDiffFile[] {
  return files.map(changedFileToDiffFile)
}

export function parseUnifiedDiff(
  raw: string,
  fallbackPath: string = i18n.t('Diff snippet', { ns: 'inspector' }),
): ParsedDiffFile[] {
  const normalized = raw.replace(/\r\n/g, '\n').replace(/\n+$/, '')
  if (!normalized) return []
  const rawLines = normalized.split('\n')
  const files: ParsedDiffFile[] = []
  let currentFile: ParsedDiffFile | null = null
  let currentHunk: DiffHunk | null = null
  let pendingOldPath = ''
  let oldLine = 1
  let newLine = 1
  let hasStructuredHeader = false

  function ensureFile(pathHint?: string) {
    if (!currentFile) {
      currentFile = { path: pathHint || fallbackPath, additions: 0, deletions: 0, hunks: [] }
      files.push(currentFile)
    } else if (pathHint && currentFile.path === fallbackPath) {
      currentFile.path = pathHint
    }
    return currentFile
  }

  function ensureHunk(header = '') {
    const file = ensureFile()
    if (!currentHunk) {
      currentHunk = { header, lines: [] }
      file.hunks.push(currentHunk)
    }
    return currentHunk
  }

  for (const line of rawLines) {
    if (line.startsWith('diff --git ')) {
      hasStructuredHeader = true
      const match = line.match(/^diff --git a\/(.+?) b\/(.+)$/)
      currentFile = { path: match ? match[2] : fallbackPath, additions: 0, deletions: 0, hunks: [] }
      files.push(currentFile)
      currentHunk = null
      pendingOldPath = ''
      continue
    }
    if (
      line.startsWith('index ') ||
      line.startsWith('new file mode ') ||
      line.startsWith('deleted file mode ') ||
      line.startsWith('similarity index ') ||
      line.startsWith('rename from ') ||
      line.startsWith('rename to ')
    ) {
      hasStructuredHeader = true
      continue
    }
    if (!currentHunk && line.startsWith('--- ')) {
      hasStructuredHeader = true
      pendingOldPath = stripDiffPrefix(line.slice(4))
      if (!currentFile || currentFile.hunks.length > 0) {
        currentFile = { path: pendingOldPath || fallbackPath, additions: 0, deletions: 0, hunks: [] }
        files.push(currentFile)
        currentHunk = null
      } else if (pendingOldPath) {
        currentFile.path = pendingOldPath
      }
      continue
    }
    if (!currentHunk && line.startsWith('+++ ')) {
      hasStructuredHeader = true
      const nextPath = stripDiffPrefix(line.slice(4)) || pendingOldPath || fallbackPath
      ensureFile(nextPath).path = nextPath
      continue
    }
    const hunkMatch = line.match(hunkHeaderPattern)
    if (hunkMatch) {
      hasStructuredHeader = true
      oldLine = Number.parseInt(hunkMatch[1], 10)
      newLine = Number.parseInt(hunkMatch[2], 10)
      currentHunk = { header: line, lines: [] }
      ensureFile().hunks.push(currentHunk)
      continue
    }
    if (line.startsWith('\\ ')) {
      if (currentHunk) currentHunk.lines.push({ kind: 'meta', text: line })
      continue
    }
    if (line.startsWith('+') && (currentHunk || !line.startsWith('+++'))) {
      const hunk = ensureHunk()
      ensureFile().additions++
      hunk.lines.push({ kind: 'add', text: line.slice(1), newLine: newLine++ })
      continue
    }
    if (line.startsWith('-') && (currentHunk || !line.startsWith('---'))) {
      const hunk = ensureHunk()
      ensureFile().deletions++
      hunk.lines.push({ kind: 'remove', text: line.slice(1), oldLine: oldLine++ })
      continue
    }
    if (currentHunk || hasStructuredHeader) {
      ensureHunk().lines.push({
        kind: 'context',
        text: line.startsWith(' ') ? line.slice(1) : line,
        oldLine: oldLine++,
        newLine: newLine++,
      })
    }
  }

  return files.filter((file) => file.hunks.some((hunk) => hunk.lines.length > 0))
}
