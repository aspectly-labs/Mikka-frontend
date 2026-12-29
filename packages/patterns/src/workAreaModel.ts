import { ApiError, type ThreadFileStatus, type ThreadFilesData } from '@mikka/client'
import type { ParsedDiffFile } from './DiffViewer'

export type WorkAreaFileEntry = ThreadFilesData['files'][number]

export function isWorkAreaAccessDenied(error: unknown): boolean {
  return error instanceof ApiError && [401, 403, 404].includes(error.status)
}

export const INSPECTOR_TAB_ID = 'inspector'

export type WorkAreaPreviewKind = 'document' | 'csv' | 'code' | 'image' | 'html'

export type WorkAreaEdit = 'unsaved' | 'saving' | undefined

export type WorkAreaTab =
  | {
      id: string
      kind: 'artifact'
      artifactId: string
      title: string
      artifactKind?: string
      latestVersion?: number
      recorded?: { version: number; title: string }
      updatedAt?: string
      format?: string
      edit?: WorkAreaEdit
    }
  | {
      id: string
      kind: 'file'
      path: string
      title: string
      status?: ThreadFileStatus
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

export type WorkAreaCloseAction =
  | { type: 'close'; id: string }
  | { type: 'closeOthers'; id: string }
  | { type: 'closeAll' }

export type WorkAreaAction =
  | WorkAreaCloseAction
  | { type: 'reset'; resetKey: string }
  | { type: 'open'; tab: WorkAreaTab }
  | { type: 'select'; id: string }
  | { type: 'edit'; id: string; edit: WorkAreaEdit }

export function closingWorkAreaEdits(tabs: readonly WorkAreaTab[], action: WorkAreaCloseAction) {
  return tabs.filter((tab): tab is Extract<WorkAreaTab, { kind: 'artifact' }> => {
    if (tab.kind !== 'artifact' || !tab.edit) return false
    if (action.type === 'close') return tab.id === action.id
    if (action.type === 'closeOthers') return tab.id !== action.id
    return true
  })
}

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
    case 'edit':
      return {
        ...state,
        tabs: state.tabs.map((tab) =>
          tab.id === action.id && tab.kind === 'artifact' ? { ...tab, edit: action.edit } : tab,
        ),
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
  if (Object.hasOwn(CODE_EXTENSION_LANGUAGE, ext) || Object.hasOwn(CODE_EXTENSION_LANGUAGE, normalizedFormat))
    return 'code'
  return 'document'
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

const naturalCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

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
const ENCODED_TRAVERSAL_RE = /%2e|%2f|%5c/i

function hasUnsafeUrlChar(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i)
    if (code <= 0x1f || code === 0x7f || value[i] === '\\' || /\s/.test(value[i])) return true
  }
  return false
}

export function safeWorkAreaDownloadUrl(url: string | null | undefined): string | null {
  const trimmed = url?.trim()
  if (!trimmed || hasUnsafeUrlChar(trimmed) || ENCODED_TRAVERSAL_RE.test(trimmed)) return null
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.includes('..')) return null
  const parsed = URL.parse(trimmed, 'https://mikka.invalid')
  if (!parsed || parsed.origin !== 'https://mikka.invalid') return null
  const segments = parsed.pathname.split('/')
  if (segments[1] !== 'mikka' || segments[2] !== 'api' || !segments[3]) return null
  return trimmed
}

export function safeWorkAreaImageUrl(src: string | null | undefined): string | null {
  const trimmed = src?.trim()
  if (!trimmed || hasUnsafeUrlChar(trimmed)) return null
  if (trimmed.startsWith('/')) return safeWorkAreaDownloadUrl(trimmed)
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

export type CodeExcerptRow = { newLine?: number; text: string } | { omitted: number }

export function extractCodeExcerpts(file: ParsedDiffFile): CodeExcerptRow[] {
  if (file.binary || file.status === 'deleted') return []
  const rows: CodeExcerptRow[] = []
  let nextLine = 1
  for (const hunk of file.hunks) {
    if (hunk.unchangedBefore) {
      rows.push({ omitted: hunk.unchangedBefore })
      nextLine += hunk.unchangedBefore
    }
    for (const line of hunk.lines) {
      if (line.kind !== 'context' && line.kind !== 'add') continue
      if (line.newLine !== undefined && line.newLine > nextLine)
        rows.push({ omitted: line.newLine - nextLine })
      rows.push({ newLine: line.newLine, text: line.text })
      nextLine = (line.newLine ?? nextLine) + 1
    }
    if (hunk.unchangedAfter) rows.push({ omitted: hunk.unchangedAfter })
  }
  return rows.some((row) => 'text' in row) ? rows : []
}

export function truncateMiddle(label: string, max = 30): string {
  if (label.length <= max || max < 6) return label
  let tailLen = Math.min(12, Math.floor(max / 2.5))
  let headLen = Math.max(1, max - tailLen - 1)
  if (label[label.length - tailLen] === '.' && headLen > 1) {
    tailLen += 1
    headLen -= 1
  }
  const head = label.slice(0, headLen).replace(/[\s.…]+$/, '')
  const tail = label.slice(-tailLen).replace(/^[\s.…]+/, '')
  if (!head) return '…' + tail
  if (!tail) return head + '…'
  return head + '…' + tail
}

export function resolveFileTreeFocusIndex(count: number, currentIndex: number, key: string): number | null {
  if (count <= 0) return null
  if (key === 'Home') return 0
  if (key === 'End') return count - 1
  if (key === 'ArrowDown') return Math.min(count - 1, Math.max(0, currentIndex) + 1)
  if (key === 'ArrowUp') return Math.max(0, (currentIndex < 0 ? count : currentIndex) - 1)
  return null
}
