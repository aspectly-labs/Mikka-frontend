import { i18n } from '@mikka/i18n'
import { ApiError } from '@mikka/client'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { Button, Disclosure } from '@mikka/ui'

// Unit tests inspect pure models and element trees directly in Node without a DOM.
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react')>()
  return { ...actual, useMemo: <T>(factory: () => T) => factory() }
})

vi.mock('react-i18next', () => ({
  useTranslation: (ns: Parameters<typeof i18n.getFixedT>[1]) => ({
    t: i18n.getFixedT(null, ns ?? null),
    i18n,
  }),
}))

beforeEach(async () => {
  await i18n.changeLanguage('en')
})

afterAll(async () => {
  await i18n.changeLanguage('en')
})

import {
  INSPECTOR_TAB_ID,
  artifactTabId,
  buildFileTree,
  closingWorkAreaEdits,
  detectLanguageFromPath,
  extractCodeExcerpts,
  fileBaseName,
  fileTabId,
  formatByteSize,
  hasNestedPaths,
  imageTabId,
  inferArtifactPreviewKind,
  initialWorkAreaState,
  isWorkAreaAccessDenied,
  resolveFileTreeFocusIndex,
  safeWorkAreaDownloadUrl,
  safeWorkAreaImageUrl,
  truncateMiddle,
  workAreaReducer,
  type FileTreeFolderNode,
  type WorkAreaTab,
} from './workAreaModel'
import { formatArtifactVersionSubtitle } from './artifactHelpers'
import { changedFileToDiffFile, parseUnifiedDiff } from './diffParsing'
import {
  detectNumericColumns,
  filterAndSortTabularRows,
  parseNumericValue,
  parseTabularData,
} from './workAreaTabular'
import { ArtifactChips, artifactToWorkAreaTab, buildWorkAreaTabMenu, fileToWorkAreaTab } from './WorkAreaTabs'
import { ViewerHeader } from './WorkAreaViewerHeader'
import { ImageViewer, WorkAreaViewers } from './WorkAreaViewers'

type ElementNode = {
  type: unknown
  props?: Record<string, unknown>
}

function walkElements(node: unknown, visit: (el: ElementNode) => void) {
  if (!node || typeof node !== 'object') return
  if (Array.isArray(node)) {
    for (const child of node) walkElements(child, visit)
    return
  }
  const el = node as ElementNode
  visit(el)
  if (el.props?.actions !== undefined) walkElements(el.props.actions, visit)
  if (el.props?.meta !== undefined) walkElements(el.props.meta, visit)
  if (el.props?.children !== undefined) walkElements(el.props.children, visit)
}

function collectText(node: unknown): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (!node || typeof node !== 'object') return ''
  if (Array.isArray(node)) return node.map(collectText).join('')
  const el = node as ElementNode
  return collectText(el.props?.children)
}

describe('Multi-tab WorkArea state reducer', () => {
  const docTab: WorkAreaTab = {
    id: artifactTabId('art_1'),
    kind: 'artifact',
    artifactId: 'art_1',
    title: 'ingest-design.md',
    artifactKind: 'markdown',
    latestVersion: 2,
  }
  const csvTab: WorkAreaTab = {
    id: artifactTabId('art_2'),
    kind: 'artifact',
    artifactId: 'art_2',
    title: 'load-test.csv',
    artifactKind: 'markdown',
    latestVersion: 1,
  }
  const fileTab: WorkAreaTab = {
    id: fileTabId('packages/patterns/src/ContextPanel.tsx'),
    kind: 'file',
    path: 'packages/patterns/src/ContextPanel.tsx',
    title: 'ContextPanel.tsx',
    status: 'modified',
  }

  it('distinguishes a denied or missing resource from a transient error or version conflict', () => {
    for (const status of [401, 403, 404]) expect(isWorkAreaAccessDenied(new ApiError(status))).toBe(true)
    for (const error of [new ApiError(503), new ApiError(409), new Error('Offline'), null]) {
      expect(isWorkAreaAccessDenied(error)).toBe(false)
    }
  })

  it('opens tabs, deduplicates without duplicating entries, and updates metadata on reopen', () => {
    let state = initialWorkAreaState('scope:thread_1')
    expect(state.activeId).toBe(INSPECTOR_TAB_ID)
    expect(state.tabs).toEqual([])

    state = workAreaReducer(state, { type: 'open', tab: docTab })
    state = workAreaReducer(state, { type: 'open', tab: csvTab })
    expect(state.tabs.map((t) => t.id)).toEqual([docTab.id, csvTab.id])
    expect(state.activeId).toBe(csvTab.id)

    state = workAreaReducer(state, {
      type: 'open',
      tab: { ...docTab, latestVersion: 3 },
    })
    expect(state.tabs).toHaveLength(2)
    expect(state.tabs.map((t) => t.id)).toEqual([docTab.id, csvTab.id])
    expect(state.activeId).toBe(docTab.id)
    expect(state.tabs[0].kind === 'artifact' && state.tabs[0].latestVersion).toBe(3)
  })

  it('closes active and inactive tabs and falls back to adjacent tab or inspector', () => {
    let state = initialWorkAreaState('scope:thread_1')
    state = workAreaReducer(state, { type: 'open', tab: docTab })
    state = workAreaReducer(state, { type: 'open', tab: csvTab })
    state = workAreaReducer(state, { type: 'open', tab: fileTab })
    expect(state.activeId).toBe(fileTab.id)

    state = workAreaReducer(state, { type: 'close', id: docTab.id })
    expect(state.tabs.map((t) => t.id)).toEqual([csvTab.id, fileTab.id])
    expect(state.activeId).toBe(fileTab.id)

    state = workAreaReducer(state, { type: 'close', id: fileTab.id })
    expect(state.tabs.map((t) => t.id)).toEqual([csvTab.id])
    expect(state.activeId).toBe(csvTab.id)

    state = workAreaReducer(state, { type: 'close', id: csvTab.id })
    expect(state.tabs).toEqual([])
    expect(state.activeId).toBe(INSPECTOR_TAB_ID)

    expect(workAreaReducer(state, { type: 'close', id: INSPECTOR_TAB_ID })).toBe(state)
    expect(workAreaReducer(state, { type: 'select', id: 'artifact:missing' })).toBe(state)
  })

  it('tracks the exact drafts affected by a close and clears their flags on save or scope reset', () => {
    let state = initialWorkAreaState('workspace:thread')
    for (const tab of [docTab, csvTab, fileTab]) state = workAreaReducer(state, { type: 'open', tab })
    state = workAreaReducer(state, { type: 'edit', id: docTab.id, edit: 'unsaved' })
    state = workAreaReducer(state, { type: 'edit', id: csvTab.id, edit: 'saving' })
    state = workAreaReducer(state, { type: 'open', tab: docTab })
    expect(closingWorkAreaEdits(state.tabs, { type: 'close', id: fileTab.id })).toEqual([])
    expect(closingWorkAreaEdits(state.tabs, { type: 'close', id: docTab.id })).toEqual([
      { ...docTab, edit: 'unsaved' },
    ])
    expect(closingWorkAreaEdits(state.tabs, { type: 'closeOthers', id: docTab.id })).toEqual([
      { ...csvTab, edit: 'saving' },
    ])
    expect(closingWorkAreaEdits(state.tabs, { type: 'closeAll' })).toHaveLength(2)
    state = workAreaReducer(state, { type: 'edit', id: csvTab.id, edit: undefined })
    expect(closingWorkAreaEdits(state.tabs, { type: 'closeOthers', id: docTab.id })).toEqual([])
    state = workAreaReducer(state, { type: 'reset', resetKey: 'other:thread' })
    expect(closingWorkAreaEdits(state.tabs, { type: 'closeAll' })).toEqual([])
  })

  it('supports closeOthers, closeAll, reset, and tab builder helpers', () => {
    let state = initialWorkAreaState('scope:t1')
    state = workAreaReducer(state, {
      type: 'open',
      tab: artifactToWorkAreaTab({ id: 'a1', title: '   ', kind: 'markdown', latestVersion: 1 }),
    })
    state = workAreaReducer(state, {
      type: 'open',
      tab: fileToWorkAreaTab({ path: 'src/app/worker.ts', status: 'added' }),
    })
    expect(state.tabs[0].title).toBe('Untitled artifact')
    expect(state.tabs[1].title).toBe('worker.ts')

    const onlyFile = workAreaReducer(state, { type: 'closeOthers', id: fileTabId('src/app/worker.ts') })
    expect(onlyFile.tabs).toHaveLength(1)
    expect(onlyFile.activeId).toBe(fileTabId('src/app/worker.ts'))

    const cleared = workAreaReducer(state, { type: 'closeAll' })
    expect(cleared.tabs).toEqual([])
    expect(cleared.activeId).toBe(INSPECTOR_TAB_ID)

    const reset = workAreaReducer(state, { type: 'reset', resetKey: 'scope:t2' })
    expect(reset.resetKey).toBe('scope:t2')
    expect(reset.tabs).toEqual([])
    expect(reset.activeId).toBe(INSPECTOR_TAB_ID)
    expect(imageTabId('cap_9')).toBe('image:cap_9')
    expect(fileBaseName('a/b/c.csv')).toBe('c.csv')
  })
})

describe('CSV / TSV parsing, numeric detection, filtering, and sorting', () => {
  it('parses quoted commas, escaped quotes, CRLF, BOM, and empty trailing cells', () => {
    const csv = [
      '\uFEFFService,Region,"Latency, p95 (ms)",Notes',
      'api,"San Francisco, CA",42.5,"Uses ""fast"" path"',
      'worker,"Tokyo, JP",118,',
      'edge,"New York, US",9.25,"Edge\ncache"',
    ].join('\r\n')

    const parsed = parseTabularData(csv)
    expect(parsed.delimiter).toBe(',')
    expect(parsed.headers).toEqual(['Service', 'Region', 'Latency, p95 (ms)', 'Notes'])
    expect(parsed.rows).toEqual([
      ['api', 'San Francisco, CA', '42.5', 'Uses "fast" path'],
      ['worker', 'Tokyo, JP', '118', ''],
      ['edge', 'New York, US', '9.25', 'Edge\ncache'],
    ])
  })

  it('auto-detects TSV, detects numeric columns, filters, sorts numerically, and handles large CSVs safely', () => {
    const tsv = [
      'Endpoint\tRequests\tError Rate\tCost',
      '/v1/chat\t1,200\t0.5%\t$12.40',
      '/v1/auth\t95\t\t$2.10',
      '/v1/sync\t14,500\t1.25%\t$104.00',
    ].join('\n')
    const parsed = parseTabularData(tsv)
    expect(parsed.delimiter).toBe('\t')

    const numeric = detectNumericColumns(parsed.headers, parsed.rows)
    expect(numeric).toEqual([false, true, true, true])
    expect(parseNumericValue('1,200')).toBe(1200)
    expect(parseNumericValue('$12.40')).toBe(12.4)
    expect(parseNumericValue('0.5%')).toBe(0.5)
    expect(parseNumericValue('n/a')).toBeNull()

    const ascRequests = filterAndSortTabularRows(parsed.rows, '', { column: 1, direction: 'asc' }, numeric)
    expect(ascRequests.map((r) => r[0])).toEqual(['/v1/auth', '/v1/chat', '/v1/sync'])

    const descError = filterAndSortTabularRows(parsed.rows, '', { column: 2, direction: 'desc' }, numeric)
    expect(descError.map((r) => r[0])).toEqual(['/v1/sync', '/v1/chat', '/v1/auth'])

    const filtered = filterAndSortTabularRows(parsed.rows, 'SYNC', null, numeric)
    expect(filtered).toHaveLength(1)
    expect(filtered[0][0]).toBe('/v1/sync')

    // Large CSV must compute width via reduce without stack overflow
    const bigLines = ['id,val']
    for (let i = 0; i < 150000; i++) bigLines.push(`${i},${i * 2}`)
    const big = parseTabularData(bigLines.join('\n'))
    expect(big.headers).toEqual(['id', 'val'])
    expect(big.rows).toHaveLength(150000)
  })
})

describe('Hierarchical FileTree builder and FileTreeView component', () => {
  const sampleFiles = [
    { path: 'packages/patterns/src/ContextPanel.tsx', status: 'modified' as const },
    { path: 'packages/patterns/src/legacy-diff.ts', status: 'deleted' as const },
    { path: 'packages/ui/src/tabs.tsx', status: 'added' as const },
    { path: 'README.md', status: 'modified' as const },
  ]

  it('builds a compacted folder-first tree with accurate file counts', () => {
    expect(hasNestedPaths(sampleFiles)).toBe(true)
    expect(hasNestedPaths([{ path: 'README.md' }])).toBe(false)

    const tree = buildFileTree(sampleFiles)
    expect(tree.map((n) => `${n.kind}:${n.name}`)).toEqual(['folder:packages', 'file:README.md'])
    const packagesFolder = tree[0] as FileTreeFolderNode
    expect(packagesFolder.fileCount).toBe(3)
    expect(packagesFolder.children.map((n) => `${n.kind}:${n.name}`)).toEqual([
      'folder:patterns/src',
      'folder:ui/src',
    ])
    const patternsFolder = packagesFolder.children[0] as FileTreeFolderNode
    expect(patternsFolder.fileCount).toBe(2)
    expect(patternsFolder.children.map((n) => n.name)).toEqual(['ContextPanel.tsx', 'legacy-diff.ts'])

    const uncompacted = buildFileTree([{ path: 'a/b/c.ts', status: 'added' }], { compactFolders: false })
    expect(uncompacted[0].kind).toBe('folder')
    expect(uncompacted[0].name).toBe('a')
  })

  it('renders Disclosure folders and accessible Button rows with compact status codes and click selection', () => {
    const onSelectFile = vi.fn()
    const treeEl = WorkAreaViewers.FileTreeView({
      files: sampleFiles,
      slot: 'thread-files-list',
      activePath: 'packages/ui/src/tabs.tsx',
      onSelectFile,
    })

    const disclosures: ElementNode[] = []
    const buttons: ElementNode[] = []
    function renderWalk(node: unknown) {
      if (!node || typeof node !== 'object') return
      if (Array.isArray(node)) {
        for (const item of node) renderWalk(item)
        return
      }
      const el = node as ElementNode
      if (el.type === Disclosure) disclosures.push(el)
      if (el.type === Button) buttons.push(el)
      if (typeof el.type === 'function' && el.type !== Button && el.type !== Disclosure) {
        renderWalk((el.type as (props: Record<string, unknown>) => unknown)(el.props ?? {}))
        return
      }
      if (el.props?.trigger) renderWalk(el.props.trigger)
      if (el.props?.children !== undefined) renderWalk(el.props.children)
    }
    renderWalk(treeEl)

    expect(disclosures.length).toBeGreaterThanOrEqual(3)
    expect(buttons).toHaveLength(4)

    const tabsButton = buttons.find((b) => b.props?.title === 'packages/ui/src/tabs.tsx')
    expect(tabsButton).toBeDefined()
    expect(tabsButton?.props?.['aria-current']).toBe('page')
    expect(collectText(tabsButton)).toContain('packages/ui/src/tabs.tsx')
    expect(collectText(tabsButton)).toContain('Added')
    expect(collectText(tabsButton)).toContain('A')

    const onClick = tabsButton?.props?.onClick
    expect(typeof onClick).toBe('function')
    if (typeof onClick === 'function') onClick()
    expect(onSelectFile).toHaveBeenCalledWith(
      expect.objectContaining({ path: 'packages/ui/src/tabs.tsx', status: 'added' }),
    )
  })
})

describe('Safe URL guards, preview kind inference, and ImageViewer/ViewerHeader security', () => {
  it('blocks unsafe schemes, control chars, encoded traversal, and non-API paths', () => {
    const jsScheme = ['java', 'script:alert(1)'].join('')
    const mixedJs = ['  Java', 'Script:void(0)'].join('')
    const safeApiPath = '/mikka/' + 'api/captures/cap_123/image'
    const encodedTraversal = '/mikka/' + 'api/artifacts/%2e%2e/secret'
    const encodedSlash = '/mikka/' + 'api/artifacts/foo%2fbar'
    const encodedBackslash = '/mikka/' + 'api/artifacts/foo%5cbar'
    const controlCharUrl = safeApiPath + '\u0007'

    expect(safeWorkAreaImageUrl(safeApiPath)).toBe(safeApiPath)
    expect(safeWorkAreaDownloadUrl(safeApiPath)).toBe(safeApiPath)
    expect(safeWorkAreaImageUrl('https://cdn.example.com/screens/home.png')).toBe(
      'https://cdn.example.com/screens/home.png',
    )
    expect(safeWorkAreaImageUrl('http://localhost:5180/preview.png')).toBe(
      'http://localhost:5180/preview.png',
    )

    // Non-API /mikka/ paths, encoded traversal/separators, and control characters must be rejected
    for (const bad of [
      jsScheme,
      mixedJs,
      'data:image/svg+xml,<svg onload=alert(1)>',
      'vbscript:msgbox(1)',
      'blob:https://example.com/123',
      'file:///etc/passwd',
      '//evil.example/tracker.png',
      '/mikka/../secret.png',
      '/mikka/settings',
      '/mikka/a/mks_share_token',
      '/mikka/' + 'api/',
      encodedTraversal,
      encodedSlash,
      encodedBackslash,
      controlCharUrl,
      '/other/path.png',
      'https://user:pass@example.com/img.png',
      'http://remote.example/insecure.png',
      '',
      null,
    ]) {
      expect(safeWorkAreaImageUrl(bad), String(bad)).toBeNull()
      expect(safeWorkAreaDownloadUrl(bad), String(bad)).toBeNull()
    }
    // Download URLs only allow relative /mikka/api/... paths, never remote origins
    expect(safeWorkAreaDownloadUrl('https://evil.example/file.csv')).toBeNull()
  })

  it('enforces safe downloadUrl validation in ViewerHeader', () => {
    const safeDownload = '/mikka/' + 'api/artifacts/art_1/versions/2/download'
    const validHeader = ViewerHeader({
      icon: null,
      title: 'report.md',
      downloadUrl: safeDownload,
    })
    const validAnchors: ElementNode[] = []
    walkElements(validHeader, (el) => {
      if (el.type === 'a') validAnchors.push(el)
    })
    expect(validAnchors).toHaveLength(1)
    expect(validAnchors[0].props?.href).toBe(safeDownload)

    for (const unsafe of [
      ['java', 'script:alert(1)'].join(''),
      'https://evil.example/download',
      '/mikka/non-api/file',
      '/mikka/' + 'api/%2e%2e/secret',
    ]) {
      const blockedHeader = ViewerHeader({ icon: null, title: 'report.md', downloadUrl: unsafe })
      const anchors: ElementNode[] = []
      walkElements(blockedHeader, (el) => {
        if (el.type === 'a') anchors.push(el)
      })
      expect(anchors).toHaveLength(0)
    }
  })

  it('renders an alert for unsafe ImageViewer URLs and sets referrerPolicy=no-referrer for safe images', () => {
    const blocked = ImageViewer({
      title: 'Exploit',
      src: ['java', 'script:alert(1)'].join(''),
    }) as ElementNode
    expect(blocked.props?.role).toBe('alert')
    const blockedNodes: ElementNode[] = []
    walkElements(blocked, (el) => blockedNodes.push(el))
    expect(blockedNodes.some((n) => n.type === 'img' || n.type === 'a')).toBe(false)
    expect(collectText(blocked)).toContain('blocked')

    const safePath = '/mikka/' + 'api/captures/cap_1/image'
    const valid = ImageViewer({
      title: 'desktop-preview.png',
      src: safePath,
      contentType: 'image/png',
      size: 43520,
      createdAt: '2026-12-28T10:00:00.000Z',
    })
    const imgs: ElementNode[] = []
    const anchors: ElementNode[] = []
    walkElements(valid, (el) => {
      if (el.type === 'img') imgs.push(el)
      if (el.type === 'a') anchors.push(el)
    })
    expect(imgs).toHaveLength(1)
    expect(imgs[0].props?.src).toBe(safePath)
    expect(imgs[0].props?.alt).toBe('desktop-preview.png')
    expect(imgs[0].props?.referrerPolicy).toBe('no-referrer')
    expect(anchors.some((a) => a.props?.href === safePath && a.props?.rel === 'noopener noreferrer')).toBe(
      true,
    )
    expect(collectText(valid)).toContain('42.5 KB')
    expect(collectText(valid)).toContain('image/png')
    expect(formatByteSize(512)).toBe('512 B')
    expect(formatByteSize(2 * 1024 * 1024)).toBe('2.0 MB')
    expect(formatByteSize(-1)).toBeNull()
  })

  it('infers preview kinds strictly (markdown never misclassified as image) and detects source languages', () => {
    expect(inferArtifactPreviewKind('ingest-design.md', 'markdown')).toBe('document')
    expect(inferArtifactPreviewKind('load-test.csv', 'markdown')).toBe('csv')
    expect(inferArtifactPreviewKind('metrics.tsv', 'markdown')).toBe('csv')
    expect(inferArtifactPreviewKind('worker.ts', 'markdown')).toBe('code')
    expect(inferArtifactPreviewKind('schema.json', 'markdown')).toBe('code')
    expect(inferArtifactPreviewKind('dashboard', 'html')).toBe('html')
    // Markdown artifact named *.png must stay 'document' — 'image' is only for kind === 'image'
    expect(inferArtifactPreviewKind('diagram.png', 'markdown')).toBe('document')
    expect(inferArtifactPreviewKind('diagram.png', 'image')).toBe('image')

    expect(detectLanguageFromPath('packages/patterns/src/ContextPanel.tsx')).toBe('tsx')
    expect(detectLanguageFromPath('Dockerfile')).toBe('dockerfile')
    expect(detectLanguageFromPath('README.md')).toBe('markdown')
    expect(detectLanguageFromPath('no-extension')).toBeNull()
  })

  it('shows checkpoint omissions and new line numbers without offering to copy a reconstructed file', () => {
    const file = changedFileToDiffFile({
      path: 'src/index.ts',
      status: 'modified',
      previousPath: null,
      binary: false,
      additions: 2,
      deletions: 1,
      blocks: [
        { kind: 'unchanged', count: 5 },
        { kind: 'line', line: { kind: 'context', old: 6, new: 6, text: 'const a = 1' } },
        { kind: 'line', line: { kind: 'removed', old: 7, new: null, text: 'const b = 2' } },
        { kind: 'line', line: { kind: 'added', old: null, new: 7, text: 'const b = 3' } },
        { kind: 'unchanged', count: 12 },
        { kind: 'line', line: { kind: 'added', old: null, new: 20, text: 'return b' } },
        { kind: 'unchanged', count: 4 },
      ],
    })
    const rows = extractCodeExcerpts(file)
    expect(rows).toEqual([
      { omitted: 5 },
      { newLine: 6, text: 'const a = 1' },
      { newLine: 7, text: 'const b = 3' },
      { omitted: 12 },
      { newLine: 20, text: 'return b' },
      { omitted: 4 },
    ])
    const viewer = WorkAreaViewers.CodeViewer({ title: file.path, content: rows })
    const nodes: ElementNode[] = []
    walkElements(viewer, (node) => nodes.push(node))
    expect(nodes.find((node) => node.type === ViewerHeader)?.props?.copyText).toBeUndefined()
    expect(nodes.filter((node) => node.props?.className === 'work-area-code-ln').map(collectText)).toEqual([
      '6',
      '7',
      '20',
    ])
    expect(
      nodes.filter((node) => node.props?.['data-slot'] === 'work-area-code-gap').map(collectText),
    ).toEqual(['Lines omitted (5)', 'Lines omitted (12)', 'Lines omitted (4)'])
    expect(extractCodeExcerpts({ ...file, binary: true })).toEqual([])
    expect(extractCodeExcerpts({ ...file, status: 'deleted' })).toEqual([])
    expect(extractCodeExcerpts({ ...file, hunks: [{ header: '', unchangedBefore: 10, lines: [] }] })).toEqual(
      [],
    )
  })

  it('preserves gaps between hunks even when the only evidence is their original line numbers', () => {
    const [file] = parseUnifiedDiff('@@ -4 +4 @@\n-first\n+next\n@@ -15 +15 @@\n-second\n+last')
    expect(extractCodeExcerpts(file)).toEqual([
      { omitted: 3 },
      { newLine: 4, text: 'next' },
      { omitted: 10 },
      { newLine: 15, text: 'last' },
    ])
  })

  it('renders DocumentViewer with ArtifactMarkdownReader and CodeViewer with line numbers and language badge', () => {
    const docTree = WorkAreaViewers.DocumentViewer({
      title: 'ingest-design.md',
      content: '# Design\n\nDetails here.',
    })
    const docNodes: ElementNode[] = []
    walkElements(docTree, (el) => docNodes.push(el))
    expect(docNodes.some((n) => n.props?.['data-slot'] === 'work-area-document-viewer')).toBe(true)
    expect(docNodes.some((n) => n.props?.content === '# Design\n\nDetails here.')).toBe(true)

    const codeTree = WorkAreaViewers.CodeViewer({
      title: 'packages/patterns/src/worker.ts',
      content: 'export const x = 1\nexport const y = 2',
    })
    const codeNodes: ElementNode[] = []
    walkElements(codeTree, (el) => codeNodes.push(el))
    expect(codeNodes.some((n) => n.props?.['data-slot'] === 'work-area-code-viewer')).toBe(true)
    expect(
      codeNodes.some(
        (n) => n.props?.['data-slot'] === 'work-area-code-lang' && collectText(n) === 'typescript',
      ),
    ).toBe(true)
    expect(codeNodes.find((node) => node.type === ViewerHeader)?.props?.copyText).toBe(
      'export const x = 1\nexport const y = 2',
    )
    const lineNumbers = codeNodes.filter((n) => n.props?.className === 'work-area-code-ln')
    expect(lineNumbers.map((n) => collectText(n))).toEqual(['1', '2'])
  })

  it('exposes all 5 rich viewers on WorkAreaViewers and translates status labels in zh-CN', async () => {
    expect(Object.keys(WorkAreaViewers).sort()).toEqual([
      'CodeViewer',
      'CsvTableViewer',
      'DocumentViewer',
      'FileTreeView',
      'ImageViewer',
    ])

    await i18n.changeLanguage('zh-CN')
    const blockedZh = ImageViewer({
      title: 'Blocked',
      src: ['java', 'script:void(0)'].join(''),
    })
    expect(collectText(blockedZh)).toContain('已被拦截')
    expect(i18n.t('{{count, number}} cols', { ns: 'inspector', count: 5 })).toBe('5 列')
    await i18n.changeLanguage('en')
    expect(i18n.t('{{count, number}} cols', { ns: 'inspector', count: 1 })).toBe('1 col')
    expect(i18n.t('{{count, number}} cols', { ns: 'inspector', count: 4 })).toBe('4 cols')
  })

  it('renders ArtifactChips with middle-truncated labels, preview kinds, and click selection', () => {
    expect(truncateMiddle('short.md', 30)).toBe('short.md')
    const longName = 'production-quarterly-load-test-metrics-report.csv'
    const truncated = truncateMiddle(longName, 30)
    expect(truncated.length).toBeLessThanOrEqual(30)
    expect(truncated).toContain('…')
    expect(truncated.endsWith('report.csv')).toBe(true)

    // Never renders adjacent dot + ellipsis (4 consecutive dots) across dot-boundary filenames
    for (const [input, max, expected] of [
      ['ingest-design.md', 8, 'ing…n.md'],
      ['ingest-design.spec.md', 20, 'ingest-des…n.spec.md'],
      ['ingest-design.very-long-appendix-name', 24, 'ingest-design…ndix-name'],
      ['a.b.c.d.e.f.g', 6, 'a…f.g'],
      ['load-test-results.csv', 16, 'load-test…ts.csv'],
    ] as const) {
      const result = truncateMiddle(input, max)
      expect(result).toBe(expected)
      expect(result.length).toBeLessThanOrEqual(max)
      expect(result).not.toMatch(/\.…|…\.|\.{4}|……/)
    }
    expect(truncateMiddle('ingest-design....md', 14)).not.toMatch(/\.…|…\.|\.{4}|……/)

    const onOpen = vi.fn()
    const chips = ArtifactChips({
      items: [
        { key: 'a1', title: longName, previewKind: 'csv', onOpen },
        { key: 'a2', title: 'worker.ts', previewKind: 'code', onOpen: vi.fn() },
      ],
    })
    const buttons: ElementNode[] = []
    const kinds: string[] = []
    walkElements(chips, (el) => {
      if (el.type === Button) buttons.push(el)
      if (typeof el.props?.['data-preview-kind'] === 'string') {
        kinds.push(el.props['data-preview-kind'])
      }
    })
    expect(buttons).toHaveLength(2)
    expect(buttons[0].props?.title).toBe(longName)
    expect(collectText(buttons[0])).toBe(truncated)
    expect(kinds).toEqual(['csv', 'code'])
    const handler = buttons[0].props?.onClick
    if (typeof handler === 'function') handler()
    expect(onOpen).toHaveBeenCalledTimes(1)
  })

  it('renders editorial DocumentViewer subtitle, Finder file metadata, keyboard tree indices, and tab menu actions', () => {
    const detailFixture = {
      versions: [
        {
          version: 2,
          authorName: 'Codex',
          authorColor: null,
          authorShape: null,
          authorHarness: 'codex',
          createdAt: '2026-12-28T16:30:00.000Z',
        },
      ],
    }
    const subtitle = formatArtifactVersionSubtitle(detailFixture, 2)
    expect(subtitle).toContain('v2')
    expect(subtitle).toContain('Codex')
    const subtitleWithoutVersion = formatArtifactVersionSubtitle(detailFixture, 2, { includeVersion: false })
    expect(subtitleWithoutVersion).not.toContain('v2')
    expect(subtitleWithoutVersion).toContain('Codex')

    const docWithMeta = WorkAreaViewers.DocumentViewer({
      title: 'ingest-design.md',
      content: '# Heading',
      subtitle,
      meta: 'MKA-88',
    })
    const docHeaderNodes: ElementNode[] = []
    walkElements(docWithMeta, (el) => {
      if (el.type === ViewerHeader) {
        docHeaderNodes.push(el)
        const rendered = ViewerHeader(el.props as Parameters<typeof ViewerHeader>[0])
        walkElements(rendered, (child) => docHeaderNodes.push(child))
      }
    })
    expect(
      docHeaderNodes.some(
        (n) => n.props?.['data-slot'] === 'work-area-viewer-subtitle' && collectText(n).includes('v2'),
      ),
    ).toBe(true)
    expect(docHeaderNodes.some((n) => collectText(n).includes('MKA-88'))).toBe(true)

    // Finder-style FileTreeView exposes WAI-ARIA role="group" and wires keyboard handlers
    const finderTree = WorkAreaViewers.FileTreeView({
      files: [{ path: 'src/metrics.csv', status: 'modified' }],
    }) as ElementNode
    expect(finderTree.props?.role).toBe('group')
    const disclosures: ElementNode[] = []
    const buttons: ElementNode[] = []
    function walkTree(node: unknown) {
      if (!node || typeof node !== 'object') return
      if (Array.isArray(node)) {
        for (const item of node) walkTree(item)
        return
      }
      const el = node as ElementNode
      if (el.type === Disclosure) disclosures.push(el)
      if (el.type === Button) buttons.push(el)
      if (typeof el.type === 'function' && el.type !== Button && el.type !== Disclosure) {
        walkTree((el.type as (props: Record<string, unknown>) => unknown)(el.props ?? {}))
        return
      }
      if (el.props?.trigger) walkTree(el.props.trigger)
      if (el.props?.children !== undefined) walkTree(el.props.children)
    }
    walkTree(finderTree)
    expect(disclosures).toHaveLength(1)
    expect(typeof disclosures[0].props?.onTriggerKeyDown).toBe('function')
    expect(buttons).toHaveLength(1)
    expect(typeof buttons[0].props?.onKeyDown).toBe('function')

    expect(resolveFileTreeFocusIndex(4, 0, 'ArrowDown')).toBe(1)
    expect(resolveFileTreeFocusIndex(4, 3, 'ArrowDown')).toBe(3)
    expect(resolveFileTreeFocusIndex(4, 2, 'ArrowUp')).toBe(1)
    expect(resolveFileTreeFocusIndex(4, 0, 'ArrowUp')).toBe(0)
    expect(resolveFileTreeFocusIndex(4, 2, 'Home')).toBe(0)
    expect(resolveFileTreeFocusIndex(4, 1, 'End')).toBe(3)
    expect(resolveFileTreeFocusIndex(4, 1, 'Enter')).toBeNull()
    expect(resolveFileTreeFocusIndex(0, 0, 'ArrowDown')).toBeNull()

    const onClose = vi.fn()
    const onCloseOthers = vi.fn()
    const onCloseAll = vi.fn()
    const t = i18n.getFixedT('en', 'inspector')
    const singleMenu = buildWorkAreaTabMenu('artifact:a1', 1, t, onClose, onCloseOthers, onCloseAll)
    expect(singleMenu.map((item) => item.id)).toEqual(['close'])
    const multiMenu = buildWorkAreaTabMenu('artifact:a1', 3, t, onClose, onCloseOthers, onCloseAll)
    expect(multiMenu.map((item) => item.id)).toEqual(['close', 'others', 'all'])
    multiMenu[1].action()
    expect(onCloseOthers).toHaveBeenCalledWith('artifact:a1')
    const menu = (saving: string[]) =>
      buildWorkAreaTabMenu('artifact:a1', 3, t, onClose, onCloseOthers, onCloseAll, saving)
        .filter((item) => item.disabled)
        .map((item) => item.id)
    expect(menu(['artifact:a1'])).toEqual(['close', 'all'])
    expect(menu(['artifact:a2'])).toEqual(['others', 'all'])
    expect(menu(['artifact:a1', 'artifact:a2'])).toEqual(['close', 'others', 'all'])
  })
})
