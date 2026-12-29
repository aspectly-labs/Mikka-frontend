import type { ThreadFileStatus, ThreadFilesData } from '@mikka/client'
import type { ParsedDiffFile } from './DiffViewer'

export type WorkAreaFileEntry = ThreadFilesData['files'][number]

export const INSPECTOR_TAB_ID = 'inspector'

export type WorkAreaPreviewKind = 'document' | 'csv' | 'code' | 'image' | 'html'

export type WorkAreaTab =
  | {
      id: string
      kind: 'artifact'
      artifactId: string
      title: string
      artifactKind?: string
      latestVersion?: number
      updatedAt?: string
      format?: string
    }
  | {
      id: string
      kind: 'file'
      path: string
      title: string
      status?: ThreadFileStatus
      content?: string
      language?: string
    }
  | {
      id: string
      kind: 'image'
      title: string
      src: string
      alt?: string
      contentType?: string
      size?: number
      createdAt?: string
    }

export type WorkAreaState = {
  resetKey: string
  tabs: WorkAreaTab[]
  activeId: string
}

export type WorkAreaAction =
  | { type: 'reset'; resetKey: string }
  | { type: 'open'; tab: WorkAreaTab }
  | { type: 'select'; id: string }
  | { type: 'close'; id: string }
  | { type: 'closeOthers'; id: string }
  | { type: 'closeAll' }

export const artifactTabId = (artifactId: string): string => 'artifact:' + artifactId
export const fileTabId = (path: string): string => 'file:' + path
export const imageTabId = (id: string): string => 'image:' + id

export function initialWorkAreaState(resetKey: string): WorkAreaState {
  return { resetKey, tabs: [], activeId: INSPECTOR_TAB_ID }
}

export function workAreaReducer(state: WorkAreaState, action: WorkAreaAction): WorkAreaState {
  switch (action.type) {
    case 'reset':
      return initialWorkAreaState(action.resetKey)
    case 'open': {
      const existing = state.tabs.findIndex((tab) => tab.id === action.tab.id)
      const tabs =
        existing >= 0
          ? state.tabs.map((tab, idx) => (idx === existing ? { ...tab, ...action.tab } : tab))
          : [...state.tabs, action.tab]
      return { ...state, tabs, activeId: action.tab.id }
    }
    case 'select': {
      if (action.id === INSPECTOR_TAB_ID) return { ...state, activeId: INSPECTOR_TAB_ID }
      if (!state.tabs.some((tab) => tab.id === action.id)) return state
      return { ...state, activeId: action.id }
    }
    case 'close': {
      if (action.id === INSPECTOR_TAB_ID) return state
      const index = state.tabs.findIndex((tab) => tab.id === action.id)
      if (index < 0) return state
      const tabs = state.tabs.toSpliced(index, 1)
      if (state.activeId !== action.id) return { ...state, tabs }
      const fallback = tabs[index] ?? tabs[index - 1]
      return { ...state, tabs, activeId: fallback ? fallback.id : INSPECTOR_TAB_ID }
    }
    case 'closeOthers': {
      if (action.id === INSPECTOR_TAB_ID) return { ...state, tabs: [], activeId: INSPECTOR_TAB_ID }
      const kept = state.tabs.find((tab) => tab.id === action.id)
      return kept ? { ...state, tabs: [kept], activeId: kept.id } : state
    }
    case 'closeAll':
      return { ...state, tabs: [], activeId: INSPECTOR_TAB_ID }
  }
}

const CODE_EXTENSION_LANGUAGE: Record<string, string> = {
  ts: 'typescript',
  mts: 'typescript',
  cts: 'typescript',
  tsx: 'tsx',
  js: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  jsx: 'jsx',
  json: 'json',
  jsonc: 'json',
  yaml: 'yaml',
  yml: 'yaml',
  toml: 'toml',
  py: 'python',
  go: 'go',
  rs: 'rust',
  java: 'java',
  kt: 'kotlin',
  swift: 'swift',
  rb: 'ruby',
  php: 'php',
  sh: 'shell',
  bash: 'shell',
  zsh: 'shell',
  sql: 'sql',
  css: 'css',
  scss: 'scss',
  xml: 'xml',
  graphql: 'graphql',
  gql: 'graphql',
  c: 'c',
  h: 'c',
  cpp: 'cpp',
  hpp: 'cpp',
  ini: 'ini',
  env: 'env',
  dockerfile: 'dockerfile',
}

const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif'])
const TABULAR_EXTENSIONS = new Set(['csv', 'tsv'])
const DOCUMENT_EXTENSIONS = new Set(['md', 'markdown', 'mdx', 'txt'])

export function fileBaseName(pathOrTitle: string): string {
  const normalized = pathOrTitle.replace(/\\/g, '/').replace(/\/+$/, '')
  const slash = normalized.lastIndexOf('/')
  return slash >= 0 ? normalized.slice(slash + 1) : normalized
}

export function fileExtension(pathOrTitle: string): string {
  const base = fileBaseName(pathOrTitle).trim().toLowerCase()
  if (!base) return ''
  if (base === 'dockerfile') return 'dockerfile'
  const dot = base.lastIndexOf('.')
  if (dot <= 0 || dot === base.length - 1) return ''
  return base.slice(dot + 1)
}

export function detectLanguageFromPath(pathOrTitle: string): string | null {
  const ext = fileExtension(pathOrTitle)
  if (!ext) return null
  if (Object.hasOwn(CODE_EXTENSION_LANGUAGE, ext)) return CODE_EXTENSION_LANGUAGE[ext]
  if (ext === 'html' || ext === 'htm') return 'html'
  if (TABULAR_EXTENSIONS.has(ext)) return ext
  if (DOCUMENT_EXTENSIONS.has(ext)) return ext === 'txt' ? 'text' : 'markdown'
  return null
}

export function inferArtifactPreviewKind(title: string, kind: string, format?: string): WorkAreaPreviewKind {
  if (kind === 'html') return 'html'
  if (kind === 'image') return 'image'
  const normalizedFormat = format?.trim().toLowerCase() ?? ''
  const ext = fileExtension(title)
  if (TABULAR_EXTENSIONS.has(ext) || TABULAR_EXTENSIONS.has(normalizedFormat)) return 'csv'
  if (IMAGE_EXTENSIONS.has(ext) || IMAGE_EXTENSIONS.has(normalizedFormat)) return 'image'
  if (Object.hasOwn(CODE_EXTENSION_LANGUAGE, ext) || Object.hasOwn(CODE_EXTENSION_LANGUAGE, normalizedFormat))
    return 'code'
  return 'document'
}

export type ParsedTabularData = {
  headers: string[]
  rows: string[][]
  delimiter: ',' | '\t'
}

export type TabularSort = {
  column: number
  direction: 'asc' | 'desc'
} | null

function detectDelimiter(text: string): ',' | '\t' {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? ''
  const tabs = (firstLine.match(/\t/g) ?? []).length
  const commas = (firstLine.match(/,/g) ?? []).length
  return tabs > 0 && tabs >= commas ? '\t' : ','
}

function parseDelimitedRecords(source: string, delimiter: ',' | '\t'): string[][] {
  const records: string[][] = []
  let row: string[] = []
  let cell = ''
  let inQuotes = false
  let i = 0
  while (i < source.length) {
    const ch = source[i]
    if (inQuotes) {
      if (ch === '"' && source[i + 1] === '"') {
        cell += '"'
        i += 2
        continue
      }
      if (ch === '"') {
        inQuotes = false
        i++
        continue
      }
      cell += ch
      i++
      continue
    }
    if (ch === '"' && cell.length === 0) {
      inQuotes = true
      i++
      continue
    }
    if (ch === delimiter) {
      row.push(cell)
      cell = ''
      i++
      continue
    }
    if (ch === '\r' || ch === '\n') {
      row.push(cell)
      records.push(row)
      row = []
      cell = ''
      i += ch === '\r' && source[i + 1] === '\n' ? 2 : 1
      continue
    }
    cell += ch
    i++
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell)
    records.push(row)
  }
  return records.filter((record) => record.some((value) => value.trim() !== ''))
}

export function parseTabularData(raw: string, explicitDelimiter?: ',' | '\t'): ParsedTabularData {
  const cleaned = raw.replace(/^\uFEFF/, '')
  const delimiter = explicitDelimiter ?? detectDelimiter(cleaned)
  if (!cleaned.trim()) return { headers: [], rows: [], delimiter }
  const records = parseDelimitedRecords(cleaned, delimiter)
  if (records.length === 0) return { headers: [], rows: [], delimiter }
  const width = Math.max(...records.map((r) => r.length))
  const headers = Array.from({ length: width }, (_, idx) => (records[0][idx] ?? '').trim())
  const rows = records
    .slice(1)
    .map((record) => Array.from({ length: width }, (_, idx) => (record[idx] ?? '').trim()))
  return { headers, rows, delimiter }
}

const NUMERIC_CELL_RE = /^[+-]?(?:\$)?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?%?$/

export function parseNumericValue(value: string): number | null {
  const trimmed = value.trim()
  if (!trimmed || !NUMERIC_CELL_RE.test(trimmed)) return null
  const normalized = trimmed.replace(/[$,%]/g, '')
  const parsed = Number(normalized)
  return Number.isFinite(parsed) ? parsed : null
}

export function detectNumericColumns(
  headers: readonly string[],
  rows: readonly (readonly string[])[],
): boolean[] {
  return headers.map((_, col) => {
    let seenNonEmpty = false
    for (const row of rows) {
      const cell = (row[col] ?? '').trim()
      if (!cell) continue
      seenNonEmpty = true
      if (parseNumericValue(cell) === null) return false
    }
    return seenNonEmpty
  })
}

const naturalCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

export function filterAndSortTabularRows(
  rows: readonly (readonly string[])[],
  query: string,
  sort: TabularSort,
  numericColumns?: readonly boolean[],
): string[][] {
  const needle = query.trim().toLowerCase()
  const filtered = (
    needle ? rows.filter((row) => row.some((cell) => cell.toLowerCase().includes(needle))) : rows
  ).map((row) => [...row])
  if (!sort) return filtered
  const { column, direction } = sort
  const factor = direction === 'asc' ? 1 : -1
  const numeric = Boolean(numericColumns?.[column])
  return filtered.sort((a, b) => {
    const left = (a[column] ?? '').trim()
    const right = (b[column] ?? '').trim()
    if (!left && !right) return 0
    if (!left) return 1
    if (!right) return -1
    if (numeric) {
      const leftNum = parseNumericValue(left)
      const rightNum = parseNumericValue(right)
      if (leftNum !== null && rightNum !== null) return (leftNum - rightNum) * factor
    }
    return naturalCollator.compare(left, right) * factor
  })
}

export type FileTreeFileNode = {
  kind: 'file'
  name: string
  path: string
  status: ThreadFileStatus
  committed?: boolean
}

export type FileTreeFolderNode = {
  kind: 'folder'
  name: string
  path: string
  children: FileTreeNode[]
  fileCount: number
}

export type FileTreeNode = FileTreeFolderNode | FileTreeFileNode

type MutableFolder = {
  name: string
  path: string
  folders: Map<string, MutableFolder>
  files: FileTreeFileNode[]
}

function normalizeTreePath(raw: string): string {
  return raw
    .replace(/\\/g, '/')
    .replace(/^\.\/+/, '')
    .replace(/^\/+/, '')
    .replace(/\/+$/, '')
}

function finalizeFolder(folder: MutableFolder, compactFolders: boolean): FileTreeFolderNode {
  const childFolders = Array.from(folder.folders.values())
    .sort((a, b) => naturalCollator.compare(a.name, b.name))
    .map((child) => finalizeFolder(child, compactFolders))
  const childFiles = [...folder.files].sort((a, b) => naturalCollator.compare(a.name, b.name))
  const children: FileTreeNode[] = [...childFolders, ...childFiles]
  const fileCount = childFiles.length + childFolders.reduce((total, child) => total + child.fileCount, 0)
  if (compactFolders && childFolders.length === 1 && childFiles.length === 0) {
    const only = childFolders[0]
    return {
      kind: 'folder',
      name: folder.name + '/' + only.name,
      path: only.path,
      children: only.children,
      fileCount: only.fileCount,
    }
  }
  return { kind: 'folder', name: folder.name, path: folder.path, children, fileCount }
}

export function buildFileTree(
  files: readonly WorkAreaFileEntry[],
  options?: { compactFolders?: boolean },
): FileTreeNode[] {
  const compactFolders = options?.compactFolders ?? true
  const root: MutableFolder = { name: '', path: '', folders: new Map(), files: [] }
  for (const file of files) {
    const normalized = normalizeTreePath(file.path)
    if (!normalized) continue
    const segments = normalized.split('/').filter(Boolean)
    const fileName = segments.pop()
    if (!fileName) continue
    let current = root
    let prefix = ''
    for (const seg of segments) {
      prefix = prefix ? prefix + '/' + seg : seg
      let next = current.folders.get(seg)
      if (!next) {
        next = { name: seg, path: prefix, folders: new Map(), files: [] }
        current.folders.set(seg, next)
      }
      current = next
    }
    current.files.push({
      kind: 'file',
      name: fileName,
      path: file.path,
      status: file.status,
      committed: file.committed,
    })
  }
  const topFolders = Array.from(root.folders.values())
    .sort((a, b) => naturalCollator.compare(a.name, b.name))
    .map((folder) => finalizeFolder(folder, compactFolders))
  const topFiles = [...root.files].sort((a, b) => naturalCollator.compare(a.name, b.name))
  return [...topFolders, ...topFiles]
}

export function hasNestedPaths(files: readonly Pick<WorkAreaFileEntry, 'path'>[]): boolean {
  return files.some((file) => normalizeTreePath(file.path).includes('/'))
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

export function safeWorkAreaImageUrl(src: string | null | undefined): string | null {
  const trimmed = src?.trim()
  if (!trimmed || /[\s\\]/.test(trimmed)) return null
  if (trimmed.startsWith('/')) {
    if (trimmed.startsWith('//') || trimmed.includes('..') || !trimmed.startsWith('/mikka/')) return null
    return trimmed
  }
  const parsed = URL.parse(trimmed)
  if (!parsed || parsed.username || parsed.password) return null
  if (parsed.protocol === 'https:') return parsed.href
  if (parsed.protocol === 'http:' && LOCAL_HOSTS.has(parsed.hostname)) return parsed.href
  return null
}

export function formatByteSize(bytes: number | null | undefined): string | null {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) return null
  if (bytes < 1024) return `${Math.round(bytes)} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function extractCodeFromDiffFile(file: ParsedDiffFile): string | null {
  if (file.binary || file.hunks.length === 0) return null
  const lines: string[] = []
  for (const hunk of file.hunks) {
    for (const line of hunk.lines) {
      if (line.kind === 'context' || line.kind === 'add') lines.push(line.text)
    }
  }
  return lines.length > 0 ? lines.join('\n') : null
}
