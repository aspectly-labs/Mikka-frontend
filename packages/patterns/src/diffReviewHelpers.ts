import type { DiffHunk, DiffLine, DiffLineKind, ParsedDiffFile } from './diffParsing'

export const DIFF_REVIEW_MAX_COMMENTS = 50
export const DIFF_REVIEW_MAX_MARKDOWN_LENGTH = 9_800
export const DIFF_EXPAND_CHUNK_LINES = 20

export type DiffReviewDraftComment = {
  id: string
  path: string
  side: 'old' | 'new'
  line: number
  kind: DiffLineKind
  codeLine: string
  hunkContext: string[]
  body: string
}

export type DiffGapRange = {
  hunkIndex: number
  edge: 'before' | 'after'
  count: number
  startLine: number
  endLine: number
  oldStartLine: number
}

export function diffLineAnchorKey(path: string, side: 'old' | 'new', line: number) {
  return path + ':' + side + ':' + line
}

export function filterDiffFiles(files: readonly ParsedDiffFile[], query: string): ParsedDiffFile[] {
  const needle = query.trim().toLowerCase()
  if (!needle) return [...files]
  return files.filter(
    (file) =>
      file.path.toLowerCase().includes(needle) ||
      Boolean(file.previousPath && file.previousPath.toLowerCase().includes(needle)),
  )
}

export function extractHunkContext(hunk: DiffHunk, lineIndex: number, radius = 2): string[] {
  if (lineIndex < 0 || lineIndex >= hunk.lines.length) return []
  const start = Math.max(0, lineIndex - radius)
  const end = Math.min(hunk.lines.length - 1, lineIndex + radius)
  const out: string[] = []
  for (let i = start; i <= end; i++) {
    const line = hunk.lines[i]
    const prefix =
      line.kind === 'add' ? '+ ' : line.kind === 'remove' ? '- ' : line.kind === 'meta' ? '' : '  '
    out.push(prefix + line.text)
  }
  return out
}

export function computeUnchangedGapRange(
  file: ParsedDiffFile,
  hunkIndex: number,
  edge: 'before' | 'after',
  chunkSize = DIFF_EXPAND_CHUNK_LINES,
): DiffGapRange | null {
  if (file.binary || file.status === 'deleted') return null
  const hunk = file.hunks[hunkIndex]
  if (!hunk) return null
  const count = edge === 'before' ? (hunk.unchangedBefore ?? 0) : (hunk.unchangedAfter ?? 0)
  if (count <= 0) return null
  const step = count <= chunkSize * 2 ? count : chunkSize
  if (edge === 'before') {
    if (!hunk.lines.length) {
      return { hunkIndex, edge, count, startLine: 1, endLine: step, oldStartLine: 1 }
    }
    const first = hunk.lines.find((line) => line.newLine !== undefined || line.oldLine !== undefined)
    const nextNew = first?.newLine ?? first?.oldLine
    if (!nextNew || nextNew <= 1) return null
    const endLine = nextNew - 1
    const startLine = Math.max(1, endLine - step + 1)
    const actualSpan = endLine - startLine + 1
    const nextOld = first?.oldLine ?? nextNew
    const oldStartLine = Math.max(1, nextOld - actualSpan)
    return { hunkIndex, edge, count, startLine, endLine, oldStartLine }
  }
  const lastWithNew = [...hunk.lines].reverse().find((line) => line.newLine !== undefined)
  if (!lastWithNew?.newLine) return null
  const lastWithOld = [...hunk.lines].reverse().find((line) => line.oldLine !== undefined)
  const startLine = lastWithNew.newLine + 1
  const oldStartLine = (lastWithOld?.oldLine ?? lastWithNew.newLine) + 1
  return { hunkIndex, edge, count, startLine, endLine: startLine + step - 1, oldStartLine }
}

export type ExpandedFileBounds = {
  endLine: number
  totalLines: number | null
}

export function expandNonTextMessageKey(format: 'binary' | 'too_large' | 'unsupported') {
  if (format === 'binary') return { ns: 'inspector', key: 'No line diff for binary files' } as const
  if (format === 'too_large')
    return { ns: 'threads', key: 'These changes are too large to preview.' } as const
  return {
    ns: 'common',
    key: 'This action is unavailable in the current stage. Refresh to confirm.',
  } as const
}

export function applyExpandedLines(
  file: ParsedDiffFile,
  gap: DiffGapRange,
  fetchedLines: readonly string[],
  bounds?: ExpandedFileBounds,
): ParsedDiffFile {
  const reachedEof =
    gap.edge === 'after' &&
    bounds?.totalLines !== null &&
    bounds?.totalLines !== undefined &&
    bounds.endLine >= bounds.totalLines
  const contextLines: DiffLine[] = fetchedLines.map((text, index) => ({
    kind: 'context',
    text,
    oldLine: gap.oldStartLine + index,
    newLine: gap.startLine + index,
  }))
  const hunks = file.hunks.map((hunk, index) => {
    if (index !== gap.hunkIndex) return hunk
    if (gap.edge === 'before') {
      const remaining =
        contextLines.length === 0 || gap.startLine <= 1
          ? 0
          : Math.max(0, (hunk.unchangedBefore ?? 0) - contextLines.length)
      const next: DiffHunk = { ...hunk, lines: [...contextLines, ...hunk.lines] }
      if (remaining > 0) next.unchangedBefore = remaining
      else delete next.unchangedBefore
      return next
    }
    const remaining =
      contextLines.length === 0 || reachedEof
        ? 0
        : Math.max(0, (hunk.unchangedAfter ?? 0) - contextLines.length)
    const next: DiffHunk = { ...hunk, lines: [...hunk.lines, ...contextLines] }
    if (remaining > 0) next.unchangedAfter = remaining
    else delete next.unchangedAfter
    return next
  })
  return { ...file, hunks }
}

function formatCommentEntry(item: DiffReviewDraftComment, includeFullHunk: boolean): string[] {
  const sideLabel = item.side === 'old' ? 'original' : 'new'
  const linePrefix =
    item.kind === 'add' ? '+ ' : item.kind === 'remove' ? '- ' : item.kind === 'meta' ? '' : '  '
  const snippetLines =
    includeFullHunk && item.hunkContext.length > 0
      ? item.hunkContext
      : item.codeLine
        ? [linePrefix + item.codeLine]
        : []
  const lines = [`- **Line ${item.line} (${sideLabel}):**`]
  if (snippetLines.length > 0) {
    const fence = snippetLines.some((line) => line.includes('```')) ? '````' : '```'
    lines.push(`  ${fence}`)
    for (const code of snippetLines) lines.push(`  ${code}`)
    lines.push(`  ${fence}`)
  }
  for (const commentLine of item.body.split('\n')) lines.push(`  ${commentLine}`)
  return lines
}

function renderReviewMarkdown(
  comments: readonly DiffReviewDraftComment[],
  note: string,
  includeFullHunk: boolean,
) {
  const byFile = new Map<string, DiffReviewDraftComment[]>()
  for (const comment of comments) {
    const body = comment.body.trim()
    if (!body) continue
    const list = byFile.get(comment.path) ?? []
    list.push({ ...comment, body })
    byFile.set(comment.path, list)
  }
  const total = [...byFile.values()].reduce((sum, list) => sum + list.length, 0)
  const sections: string[] = []
  if (total > 0) {
    sections.push(`Code review feedback (${total} ${total === 1 ? 'comment' : 'comments'}):`)
    for (const [path, items] of byFile) {
      const ordered = [...items].sort((a, b) => a.line - b.line)
      const lines = [`### \`${path}\``]
      for (const item of ordered) lines.push(...formatCommentEntry(item, includeFullHunk))
      sections.push(lines.join('\n'))
    }
  }
  const cleanNote = note.trim()
  if (cleanNote) {
    sections.push(total > 0 ? `### Additional note\n${cleanNote}` : cleanNote)
  }
  return sections.join('\n\n')
}

export function formatDiffReviewMarkdown(
  comments: readonly DiffReviewDraftComment[],
  note = '',
  maxLength = DIFF_REVIEW_MAX_MARKDOWN_LENGTH,
): string {
  const full = renderReviewMarkdown(comments, note, true)
  if (full.length <= maxLength) return full
  const compact = renderReviewMarkdown(comments, note, false)
  if (compact.length <= maxLength) return compact
  return compact.slice(0, Math.max(0, maxLength - 1)).trimEnd() + '…'
}
