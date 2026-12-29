import { i18n } from '@mikka/i18n'
import { threadMessages, type ChangedFile, type Detail } from '@mikka/client'
import type { DiffHunk, DiffLine, ParsedDiffFile } from './DiffViewer'

const hunkHeaderPattern = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/
const fencedDiffPattern = /^(`{3,})(?:diff|patch)[ \t]*\r?\n([\s\S]*?)\r?\n\1[ \t]*$/gm
const standaloneDiffChunkTypes = new Set(['diff', 'file-diff', 'patch'])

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
  const normalized = raw.replace(/\r\n/g, '\n').trim()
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
    if (line.startsWith('--- ')) {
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
    if (line.startsWith('+++ ')) {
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
    if (line.startsWith('+') && !line.startsWith('+++')) {
      const hunk = ensureHunk()
      ensureFile().additions++
      hunk.lines.push({ kind: 'add', text: line.slice(1), newLine: newLine++ })
      continue
    }
    if (line.startsWith('-') && !line.startsWith('---')) {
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

function isRawUnifiedDiff(text: string): boolean {
  const trimmed = text.trim()
  if (!trimmed) return false
  if (!/^@@ -\d+(?:,\d+)? \+\d+(?:,\d+)? @@/m.test(trimmed)) return false
  return /^diff --git /m.test(trimmed) || (/^--- /m.test(trimmed) && /^\+\+\+ /m.test(trimmed))
}

export function splitTextAndDiffs(text: string): { prose: string; diffs: ParsedDiffFile[] } {
  if (!text) return { prose: '', diffs: [] }
  const diffs: ParsedDiffFile[] = []
  let matchedFence = false
  const stripped = text.replace(fencedDiffPattern, (full, _fence, body: string) => {
    const parsed = parseUnifiedDiff(body)
    if (!parsed.length) return full
    matchedFence = true
    diffs.push(...parsed)
    return ''
  })
  if (matchedFence) return { prose: stripped.replace(/\n{3,}/g, '\n\n').trim(), diffs }
  if (isRawUnifiedDiff(text)) {
    const parsed = parseUnifiedDiff(text)
    if (parsed.length) return { prose: '', diffs: parsed }
  }
  return { prose: text, diffs: [] }
}

export function extractStandaloneDiffChunks(view: Detail): ParsedDiffFile[] {
  const files: ParsedDiffFile[] = []
  for (const entry of view.chunks) {
    if (!standaloneDiffChunkTypes.has(entry.chunk.type)) continue
    const raw = entry.chunk.text ?? entry.chunk.delta
    if (raw) files.push(...parseUnifiedDiff(raw))
  }
  return files
}

export function extractThreadDiffs(view: Detail): ParsedDiffFile[] {
  const files: ParsedDiffFile[] = [...extractStandaloneDiffChunks(view)]
  for (const row of threadMessages(view)) {
    if (row.from === 'person') continue
    files.push(...splitTextAndDiffs(row.text).diffs)
  }
  return files
}
