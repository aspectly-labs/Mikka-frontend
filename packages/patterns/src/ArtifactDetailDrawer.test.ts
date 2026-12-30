import { i18n } from '@mikka/i18n'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ApiError,
  type ArtifactDetail,
  type ArtifactShareVisibility,
  type CreatedArtifactShare,
} from '@mikka/client'
import { Button, Modal, Picker } from '@mikka/ui'

// These tests invoke components directly outside a React renderer.
vi.mock('react-i18next', () => ({
  useTranslation: (ns: Parameters<typeof i18n.getFixedT>[1]) => ({
    t: i18n.getFixedT(null, ns ?? null),
    i18n,
  }),
}))

beforeEach(async () => {
  await i18n.changeLanguage('zh-CN')
})

afterAll(async () => {
  await i18n.changeLanguage('en')
})

import { ArtifactHtmlPreview, ArtifactWindow } from './ArtifactHtmlPreview'
import {
  ARTIFACT_SHARE_VISIBILITY_OPTIONS,
  artifactDisplayKindLabel,
  artifactDrawerReducer,
  artifactKindLabel,
  artifactShareSourceLabel,
  artifactShareVisibilityLabel,
  canSaveArtifactDraft,
  formatArtifactError,
  formatArtifactHarness,
  formatArtifactRevokeStatus,
  formatArtifactSaveStatus,
  formatArtifactShareUrl,
  formatArtifactStatus,
  formatArtifactTimestamp,
  formatArtifactTitle,
  formatArtifactVersionAuthor,
  formatArtifactVersionOption,
  initialArtifactDrawerState,
  isArtifactVersionConflictError,
  isSafeArtifactMarkdownHref,
  parseArtifactVersionSelection,
  resolveSelectedArtifactVersion,
  safeArtifactDownloadUrl,
  safeArtifactFrameUrl,
  sortArtifactVersions,
  toArtifactNoticeError,
} from './artifactHelpers'
import {
  ArtifactShareSection,
  ArtifactVersionSection,
  RevokeSharesConfirmModal,
  artifactMarkdownComponents,
} from './ArtifactDetailSections'
import { ArtifactSummaryRows } from './ArtifactSummaryRows'
import { AgentBrandMark } from './ProviderMark'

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
  if (el.props?.children !== undefined) walkElements(el.props.children, visit)
}

function collectText(node: unknown): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (!node || typeof node !== 'object') return ''
  if (Array.isArray(node)) return node.map(collectText).join('')
  const el = node as ElementNode
  return collectText(el.props?.children)
}

const SAMPLE_DETAIL: ArtifactDetail = {
  id: 'art_2026_spec',
  kind: 'markdown',
  title: '发布检查清单',
  latestVersion: 2,
  runId: 'run_1',
  issueId: 'issue_1',
  issueKey: 'MIK-42',
  shared: false,
  versions: [
    {
      version: 1,
      authorName: 'Alice',
      authorColor: null,
      authorShape: null,
      authorHarness: 'claude_code',
      createdAt: '2026-12-25T10:15:00.000Z',
    },
    {
      version: 2,
      authorName: 'Codex',
      authorColor: null,
      authorShape: null,
      authorHarness: 'codex',
      createdAt: '2026-12-25T12:30:00.000Z',
    },
  ],
}

const SAMPLE_SHARE: CreatedArtifactShare = {
  token: 'mks_AbC123_-9',
  scope: { visibility: 'workspace', workspaceId: 'ws_1' },
  source: 'explicit',
}

describe('Artifact share visibility and source mapping', () => {
  it('exposes all three real backend ArtifactShareVisibility options with distinct labels', () => {
    const ids = ARTIFACT_SHARE_VISIBILITY_OPTIONS.map((o) => o.id)
    expect(ids).toEqual(['link', 'workspace', 'private'])
    const labels = new Set(ARTIFACT_SHARE_VISIBILITY_OPTIONS.map((o) => o.label))
    expect(labels.size).toBe(3)
  })

  it('maps private, workspace, and link visibilities and share sources accurately', () => {
    const visibilities: ArtifactShareVisibility[] = ['private', 'workspace', 'link']
    expect(visibilities.map((v) => artifactShareVisibilityLabel(v))).toEqual([
      '仅自己可查看',
      '仅工作区成员可查看',
      '拿到链接的人可查看',
    ])
    expect(artifactShareSourceLabel('explicit')).toBe('本次指定')
    expect(artifactShareSourceLabel('workspace')).toBe('工作区默认')
    expect(artifactShareSourceLabel('default')).toBe('系统默认')
  })
})

describe('Artifact formatting and version helpers', () => {
  it('formats titles, kinds, harnesses, authors, timestamps, and version picker labels', () => {
    expect(formatArtifactTitle('  发布计划  ')).toBe('发布计划')
    expect(formatArtifactTitle('   ')).toBe('未命名产物')
    expect(formatArtifactTitle(null)).toBe('未命名产物')

    expect(artifactKindLabel('markdown')).toBe('Markdown')
    expect(artifactKindLabel('html')).toBe('HTML')
    expect(artifactKindLabel('  svg  ')).toBe('svg')
    expect(artifactKindLabel('   ')).toBe('文档')

    expect(formatArtifactHarness('claude_code')).toBe('Claude Code')
    expect(formatArtifactHarness('codex')).toBe('Codex')
    expect(formatArtifactHarness('custom-agent')).toBe('custom-agent')
    expect(formatArtifactHarness('  ')).toBeNull()

    expect(formatArtifactVersionAuthor(SAMPLE_DETAIL.versions[0])).toBe('Alice · Claude Code')
    expect(formatArtifactVersionAuthor(SAMPLE_DETAIL.versions[1])).toBe('Codex')
    expect(formatArtifactVersionAuthor({ authorName: '  ', authorHarness: null })).toBe('未知作者')

    expect(formatArtifactVersionOption(SAMPLE_DETAIL.versions[1], 2)).toBe('v2（最新） · Codex')
    expect(formatArtifactVersionOption(SAMPLE_DETAIL.versions[0], 2)).toBe('v1 · Alice · Claude Code')

    expect(formatArtifactTimestamp('2026-12-25T10:15:00.000Z')).toMatch(/2026\/\d{2}\/\d{2}/)
    expect(formatArtifactTimestamp('invalid-date')).toBe('invalid-date')

    expect(formatArtifactSaveStatus(3)).toBe('已保存为 v3')
    expect(formatArtifactRevokeStatus(2)).toBe('已撤销 2 条分享链接')
    expect(formatArtifactRevokeStatus(0)).toBe('已撤销所有分享链接')
  })

  it('sorts versions descending without mutating input and resolves/parses selections safely', () => {
    const original = [...SAMPLE_DETAIL.versions]
    const sorted = sortArtifactVersions(original)
    expect(sorted.map((v) => v.version)).toEqual([2, 1])
    expect(original.map((v) => v.version)).toEqual([1, 2])

    expect(resolveSelectedArtifactVersion(SAMPLE_DETAIL, null)).toBe(2)
    expect(resolveSelectedArtifactVersion(SAMPLE_DETAIL, 1)).toBe(1)
    expect(resolveSelectedArtifactVersion(SAMPLE_DETAIL, 99)).toBe(2)

    expect(parseArtifactVersionSelection('2')).toBe(2)
    expect(parseArtifactVersionSelection('0')).toBeNull()
    expect(parseArtifactVersionSelection('-1')).toBeNull()
    expect(parseArtifactVersionSelection('1.5')).toBeNull()
    expect(parseArtifactVersionSelection('abc')).toBeNull()
  })

  it('validates draft saveability for rename-only, content-only, and invalid empty edits', () => {
    expect(canSaveArtifactDraft('旧标题', '# 正文', '新标题', '# 正文')).toBe(true)
    expect(canSaveArtifactDraft('旧标题', '# 正文', '旧标题', '# 新正文')).toBe(true)
    expect(canSaveArtifactDraft('旧标题', '# 正文', '  旧标题  ', '# 正文')).toBe(false)
    expect(canSaveArtifactDraft('旧标题', '# 正文', '   ', '# 新正文')).toBe(false)
    expect(canSaveArtifactDraft('旧标题', '# 正文', '新标题', '   \n  ')).toBe(false)
  })
})

describe('Artifact safe URLs, markdown link sanitization, and typed error mapping', () => {
  it('builds safe frame/download/share URLs and rejects traversal or unsafe schemes', () => {
    const expectedBase = '/mikka/' + 'api/artifacts/art_2026_spec/versions/2/'
    expect(safeArtifactFrameUrl('art_2026_spec', 2)).toBe(expectedBase + 'frame')
    expect(safeArtifactDownloadUrl('art_2026_spec', 2)).toBe(expectedBase + 'download')
    expect(safeArtifactFrameUrl('../escape', 1)).toBeNull()
    expect(safeArtifactDownloadUrl('art_2026_spec', 0)).toBeNull()

    expect(formatArtifactShareUrl('mks_AbC123_-9')).toBe('/mikka/a/mks_AbC123_-9')
    expect(formatArtifactShareUrl('bad..token')).toBeNull()
    expect(formatArtifactShareUrl('bad/token')).toBeNull()
    expect(formatArtifactShareUrl('   ')).toBeNull()
  })

  it('allows only http/https hrefs in markdown links and rejects unsafe protocols', () => {
    expect(isSafeArtifactMarkdownHref('https://example.com/docs?q=1')).toBe(true)
    expect(isSafeArtifactMarkdownHref('http://localhost:5180/preview')).toBe(true)
    expect(isSafeArtifactMarkdownHref('  https://example.com  ')).toBe(true)
    expect(isSafeArtifactMarkdownHref(['java', 'script:alert(1)'].join(''))).toBe(false)
    expect(isSafeArtifactMarkdownHref(['  Java', 'Script:void(0)'].join(''))).toBe(false)
    expect(isSafeArtifactMarkdownHref('data:text/html,<script>alert(1)</script>')).toBe(false)
    expect(isSafeArtifactMarkdownHref('//evil.example/phish')).toBe(false)
    expect(isSafeArtifactMarkdownHref('/relative/path')).toBe(false)
    expect(isSafeArtifactMarkdownHref('')).toBe(false)
    expect(isSafeArtifactMarkdownHref(undefined)).toBe(false)
  })

  it('maps backend artifact ApiError codes into localized Notice errors with requestId intact', () => {
    const conflict = new ApiError(409, 'artifactVersionConflict', 'req_409')
    expect(isArtifactVersionConflictError(conflict)).toBe(true)
    expect(formatArtifactError(conflict)).toContain('已更新到新版本')

    const noticeErr = toArtifactNoticeError(conflict)
    expect(noticeErr).toBeInstanceOf(ApiError)
    expect((noticeErr as ApiError).requestId).toBe('req_409')
    expect((noticeErr as ApiError).serverMessage).toBe(formatArtifactError(conflict))

    expect(formatArtifactError(new ApiError(404, 'artifactNotFound', 'req_404'))).toContain('未找到该产物')
    expect(formatArtifactError(new ApiError(400, 'artifactNotEditable', 'req_400'))).toContain(
      '不支持在线编辑',
    )
    expect(formatArtifactError(new ApiError(413, 'artifactContentTooLarge', 'req_413'))).toContain(
      '超出大小限制',
    )
    expect(formatArtifactError(new ApiError(400, 'artifactContentEmpty', 'req_400b'))).toContain('不能为空')

    const unknown = new ApiError(500, 'internalError', 'req_500')
    expect(isArtifactVersionConflictError(unknown)).toBe(false)
    expect(formatArtifactError(unknown)).toBeNull()
    expect(toArtifactNoticeError(unknown)).toBe(unknown)
    expect(toArtifactNoticeError(null)).toBeNull()
  })
})

describe('Artifact drawer rename, share, revoke, version, and switch state transitions', () => {
  it('handles rename/edit save, cancel, conflict reload, and version switch cleanly', () => {
    let state = initialArtifactDrawerState('art_1')
    expect(state.visibility).toBe('link')
    expect(state.editing).toBe(false)

    state = artifactDrawerReducer(state, {
      type: 'startEdit',
      title: '初稿',
      content: '# v1',
      baseVersion: 2,
    })
    expect(state.editing).toBe(true)
    expect(state.editBaseVersion).toBe(2)
    expect(state.editBaseTitle).toBe('初稿')
    expect(state.editBaseContent).toBe('# v1')
    expect(state.draftTitle).toBe('初稿')
    expect(state.draftContent).toBe('# v1')

    state = artifactDrawerReducer(state, { type: 'setDraftTitle', title: '重命名后标题' })
    state = artifactDrawerReducer(state, { type: 'setDraftContent', content: '# v2 内容' })
    expect(state.draftTitle).toBe('重命名后标题')
    expect(state.draftContent).toBe('# v2 内容')

    const cancelled = artifactDrawerReducer(state, { type: 'cancelEdit' })
    expect(cancelled.editing).toBe(false)
    expect(cancelled.editBaseVersion).toBeNull()
    expect(cancelled.draftTitle).toBe('')
    expect(cancelled.draftContent).toBe('')

    const saved = artifactDrawerReducer(state, { type: 'saved', version: 3 })
    expect(saved.editing).toBe(false)
    expect(saved.editBaseVersion).toBeNull()
    expect(saved.editBaseContent).toBe('')
    expect(saved.draftContent).toBe('')
    expect(saved.requestedVersion).toBeNull()
    expect(formatArtifactStatus(saved.status)).toBe('已保存为 v3')

    const switchedVersion = artifactDrawerReducer(state, { type: 'selectVersion', version: 1 })
    expect(switchedVersion.editing).toBe(false)
    expect(switchedVersion.requestedVersion).toBe(1)

    const reloaded = artifactDrawerReducer(switchedVersion, { type: 'reloadLatest' })
    expect(reloaded.editing).toBe(false)
    expect(reloaded.requestedVersion).toBeNull()
    expect(formatArtifactStatus(reloaded.status)).toBe('')
  })

  it('keeps edit fields and the original version on tab changes, discarding one-time links and revoke prompts', () => {
    const editing = artifactDrawerReducer(initialArtifactDrawerState('art_1'), {
      type: 'startEdit',
      title: 'Plan',
      content: 'Original',
      baseVersion: 2,
    })
    const changed = artifactDrawerReducer(editing, { type: 'setDraftContent', content: 'Local' })
    const shared = artifactDrawerReducer(changed, { type: 'shared', share: SAMPLE_SHARE })
    const hidden = artifactDrawerReducer({ ...shared, confirmRevoke: true }, { type: 'hideTab' })
    expect(hidden).toMatchObject({
      editing: true,
      editBaseVersion: 2,
      editBaseTitle: 'Plan',
      editBaseContent: 'Original',
      draftTitle: 'Plan',
      draftContent: 'Local',
      createdShare: null,
      confirmRevoke: false,
      status: null,
    })
    const lostAccess = artifactDrawerReducer(hidden, { type: 'switchArtifact', artifactId: 'art_1' })
    expect(lostAccess).toEqual(initialArtifactDrawerState('art_1'))
  })

  it('handles share visibility selection, one-time link reveal, revoke confirm/delete, and artifact switch', () => {
    let state = initialArtifactDrawerState('art_1')
    state = artifactDrawerReducer(state, { type: 'setVisibility', visibility: 'private' })
    expect(state.visibility).toBe('private')

    state = artifactDrawerReducer(state, { type: 'setVisibility', visibility: 'workspace' })
    state = artifactDrawerReducer(state, { type: 'startShare' })
    state = artifactDrawerReducer(state, { type: 'shared', share: SAMPLE_SHARE })
    expect(state.shareNonce).toBe(1)
    expect(state.createdShare).toEqual(SAMPLE_SHARE)
    expect(formatArtifactStatus(state.status)).toBe('已创建新分享链接')

    state = artifactDrawerReducer(state, { type: 'setConfirmRevoke', open: true })
    expect(state.confirmRevoke).toBe(true)

    const revoked = artifactDrawerReducer(state, { type: 'revoked', revoked: 2 })
    expect(revoked.revokeNonce).toBe(1)
    expect(revoked.createdShare).toBeNull()
    expect(revoked.confirmRevoke).toBe(false)
    expect(formatArtifactStatus(revoked.status)).toBe('已撤销 2 条分享链接')

    const switched = artifactDrawerReducer(state, { type: 'switchArtifact', artifactId: 'art_2' })
    expect(switched.artifactId).toBe('art_2')
    expect(switched.createdShare).toBeNull()
    expect(switched.confirmRevoke).toBe(false)
    expect(formatArtifactStatus(switched.status)).toBe('')
    expect(switched.visibility).toBe('workspace')
  })
})

describe('Artifact drawer keyboard, sanitization, and accessibility contracts', () => {
  it('enforces sandboxed HTML iframe preview and accessible alert fallback on invalid frame URL', () => {
    const previewTree = ArtifactHtmlPreview({
      title: '交互原型',
      frameUrl: '/mikka/' + 'api/artifacts/art_1/versions/2/frame',
      downloadUrl: '/mikka/' + 'api/artifacts/art_1/versions/2/download',
    })
    const iframes: ElementNode[] = []
    const anchors: ElementNode[] = []
    walkElements(previewTree, (el) => {
      if (el.type === 'iframe') iframes.push(el)
      if (el.type === 'a') anchors.push(el)
    })
    expect(iframes).toHaveLength(1)
    expect(iframes[0].props?.sandbox).toBe('allow-scripts')
    expect(iframes[0].props?.referrerPolicy).toBe('no-referrer')
    expect(iframes[0].props?.title).toBe('交互原型')
    expect(anchors.some((a) => a.props?.target === '_blank' && a.props?.rel === 'noopener noreferrer')).toBe(
      true,
    )
    expect(anchors.some((a) => a.props?.download === true)).toBe(true)

    const invalidTree = ArtifactHtmlPreview({ title: '', frameUrl: null, downloadUrl: null }) as ElementNode
    expect(invalidTree.props?.role).toBe('alert')
  })

  it('keeps a site share on its origin even when the remote workspace expires', ({ onTestFinished }) => {
    onTestFinished(() => {
      vi.unstubAllGlobals()
    })
    vi.stubGlobal(Symbol.for('mikka.web.server-transport'), {
      getSnapshot: () => ({ account: null, expiredServer: 'https://other.example/mikka' }),
    })
    const path = '/mikka/' + 'api/artifacts/shared/mks_note/frame'
    const nodes: ElementNode[] = []
    walkElements(
      ArtifactHtmlPreview({ title: '公开产物', shared: true, frameUrl: path, downloadUrl: null }),
      (el) => nodes.push(el),
    )
    expect(nodes.find((el) => el.type === 'iframe')?.props?.src).toBe(path)
    expect(nodes.find((el) => el.type === 'a')?.props?.href).toBe(path)
    const privateNodes: ElementNode[] = []
    walkElements(
      ArtifactHtmlPreview({
        title: '产物',
        frameUrl: safeArtifactFrameUrl('art_1', 2),
        downloadUrl: safeArtifactDownloadUrl('art_1', 2),
      }),
      (el) => privateNodes.push(el),
    )
    expect(privateNodes.some((el) => el.type === 'a' || el.type === 'iframe')).toBe(false)
  })

  it('keeps local frames sandboxed and downloadable without opening desktop API URLs', ({
    onTestFinished,
  }) => {
    onTestFinished(() => {
      vi.unstubAllGlobals()
    })
    vi.stubGlobal('location', { protocol: 'mikka:', host: 'app' })
    const frameUrl = safeArtifactFrameUrl('art_1', 2)
    const downloadUrl = safeArtifactDownloadUrl('art_1', 2)
    const nodes: ElementNode[] = []
    walkElements(ArtifactHtmlPreview({ title: '产物', frameUrl, downloadUrl }), (el) => nodes.push(el))
    expect(nodes.find((el) => el.type === 'iframe')?.props).toMatchObject({
      src: frameUrl,
      sandbox: 'allow-scripts',
      referrerPolicy: 'no-referrer',
    })
    const anchors = nodes.filter((el) => el.type === 'a')
    expect(anchors).toHaveLength(2)
    expect(anchors[0].props).toMatchObject({
      href: '/mikka/preview/artifacts/art_1/versions/2/frame',
      target: '_blank',
      rel: 'noopener noreferrer',
    })
    expect(anchors[1].props).toMatchObject({ href: downloadUrl, download: true })
    expect(anchors[1].props?.target).toBeUndefined()
    vi.stubGlobal('window', { mikka: { app: { serverUrl: 'https://work.example/mikka' } } })
    const shared = '/public/frame'
    const publicNodes: ElementNode[] = []
    walkElements(
      ArtifactHtmlPreview({ title: '公开产物', shared: true, frameUrl: shared, downloadUrl: null }),
      (el) => publicNodes.push(el),
    )
    expect(publicNodes.find((el) => el.type === 'a')?.props).toMatchObject({
      href: 'https://work.example' + shared,
      target: '_blank',
      rel: 'noopener noreferrer',
    })
    expect(publicNodes.find((el) => el.type === 'iframe')?.props?.src).toBe(shared)
  })

  it('only renders canonical version frames in a dedicated desktop preview', ({ onTestFinished }) => {
    onTestFinished(() => {
      vi.unstubAllGlobals()
    })
    const dataset = { desktopWindow: 'child' }
    vi.stubGlobal('document', { documentElement: { dataset } })
    vi.stubGlobal('location', { protocol: 'mikka:', host: 'app' })
    const params = { artifactId: 'art_1', version: '2' }
    expect(ArtifactWindow(params).props.role).toBe('alert')
    dataset.desktopWindow = 'artifact'
    expect(ArtifactWindow(params).props.children.props).toMatchObject({
      src: safeArtifactFrameUrl('art_1', 2),
      sandbox: 'allow-scripts',
      referrerPolicy: 'no-referrer',
    })
    for (const version of ['0', '2e0', '3/other', '9007199254740992']) {
      expect(ArtifactWindow({ ...params, version }).props.role).toBe('alert')
    }
    expect(ArtifactWindow({ ...params, artifactId: '../escape' }).props.role).toBe('alert')
    vi.stubGlobal('location', { protocol: 'https:' })
    expect(ArtifactWindow(params).props.role).toBe('alert')
  })

  it('strips markdown images and neutralizes unsafe links', () => {
    const imgRender = artifactMarkdownComponents.img as (props: Record<string, unknown>) => unknown
    expect(imgRender({ src: 'https://evil.example/pixel.png' })).toBeNull()

    const linkRender = artifactMarkdownComponents.a as (props: Record<string, unknown>) => ElementNode
    const safeLink = linkRender({ href: 'https://mikka.ai/docs', children: '文档' })
    expect(safeLink.type).toBe('a')
    expect(safeLink.props?.target).toBe('_blank')
    expect(safeLink.props?.rel).toBe('noopener noreferrer')

    const unsafeLink = linkRender({ href: ['java', 'script:alert(1)'].join(''), children: '点击' })
    expect(unsafeLink.type).toBe('span')
    expect(unsafeLink.props?.href).toBeUndefined()
  })

  it('marks artifact versions only when an author harness was reported', () => {
    for (const authorHarness of ['claude_code', 'codex', null]) {
      const version = { ...SAMPLE_DETAIL.versions[1], authorName: 'Codex', authorHarness }
      const tree = ArtifactVersionSection({
        detail: { ...SAMPLE_DETAIL, versions: [version] },
        selectedVersion: 2,
        editing: false,
        onSelectVersion: vi.fn(),
      })
      const marks: unknown[] = []
      walkElements(tree, (el) => {
        if (el.type === AgentBrandMark) marks.push(el.props?.brand)
      })
      expect(marks).toEqual(authorHarness ? [authorHarness] : [])
    }
  })

  it('wires accessible version picker, share visibility picker, one-time live status, and Modal dismiss guard', () => {
    const onSelectVersion = vi.fn()
    const versionTree = ArtifactVersionSection({
      detail: SAMPLE_DETAIL,
      selectedVersion: 2,
      editing: true,
      onSelectVersion,
    })
    const versionPickers: ElementNode[] = []
    const versionHeadings: ElementNode[] = []
    walkElements(versionTree, (el) => {
      if (el.type === Picker) versionPickers.push(el)
      if (el.type === 'h3') versionHeadings.push(el)
    })
    expect(versionHeadings).toHaveLength(1)
    expect(collectText(versionHeadings[0])).toBe('版本历史')
    expect(versionPickers).toHaveLength(1)
    expect(versionPickers[0].props?.label).toBe('切换产物版本')
    expect(versionPickers[0].props?.disabled).toBe(true)
    const changeVersion = versionPickers[0].props?.change
    expect(typeof changeVersion).toBe('function')
    if (typeof changeVersion === 'function') changeVersion('1')
    expect(onSelectVersion).toHaveBeenCalledWith(1)

    const onVisibilityChange = vi.fn()
    const onCloseRevokeConfirm = vi.fn()
    const onConfirmRevoke = vi.fn()
    const shareTree = ArtifactShareSection({
      title: SAMPLE_DETAIL.title,
      shared: true,
      visibility: 'workspace',
      createdShare: SAMPLE_SHARE,
      sharePending: false,
      shareError: null,
      revokePending: false,
      revokeError: null,
      confirmRevoke: true,
      onVisibilityChange,
      onCreateShare: vi.fn(),
      onOpenRevokeConfirm: vi.fn(),
      onCloseRevokeConfirm,
      onConfirmRevoke,
    })
    const sharePickers: ElementNode[] = []
    const liveStatuses: ElementNode[] = []
    const revokeModals: ElementNode[] = []
    walkElements(shareTree, (el) => {
      if (el.type === Picker) sharePickers.push(el)
      if (el.props?.role === 'status') liveStatuses.push(el)
      if (el.type === RevokeSharesConfirmModal) revokeModals.push(el)
    })
    expect(sharePickers).toHaveLength(1)
    expect(sharePickers[0].props?.label).toBe('分享可见范围')
    const changeVisibility = sharePickers[0].props?.change
    expect(typeof changeVisibility).toBe('function')
    if (typeof changeVisibility === 'function') changeVisibility('private')
    expect(onVisibilityChange).toHaveBeenCalledWith('private')
    expect(liveStatuses.some((el) => el.props?.['data-slot'] === 'artifact-share-once')).toBe(true)
    expect(revokeModals).toHaveLength(1)
    expect(revokeModals[0].props?.onCancel).toBe(onCloseRevokeConfirm)
    expect(revokeModals[0].props?.onConfirm).toBe(onConfirmRevoke)

    const close = vi.fn()
    const modalTree = Modal({ side: 'right', title: '产物详情', close, children: null }) as ElementNode
    const onOpenChange = modalTree.props?.onOpenChange
    expect(typeof onOpenChange).toBe('function')
    if (typeof onOpenChange === 'function') onOpenChange(false)
    expect(close).toHaveBeenCalledTimes(1)

    const blockedClose = vi.fn()
    const cancel = vi.fn()
    const alertModal = Modal({
      alert: true,
      title: '确认操作',
      description: '不可恢复',
      dismissible: false,
      close: blockedClose,
      children: null,
    }) as ElementNode
    const alertOnOpenChange = alertModal.props?.onOpenChange
    expect(typeof alertOnOpenChange).toBe('function')
    if (typeof alertOnOpenChange === 'function') alertOnOpenChange(false, { cancel })
    expect(cancel).toHaveBeenCalledTimes(1)
    expect(blockedClose).not.toHaveBeenCalled()
  })

  it('renders keyboard-operable @mikka/ui Button rows in ArtifactSummaryRows and forwards selection', () => {
    const onSelect = vi.fn()
    const tree = ArtifactSummaryRows({
      slot: 'thread-artifacts-list',
      items: [
        { id: 'art_md', title: '架构文档', kind: 'markdown', latestVersion: 3 },
        { id: 'art_html', title: '   ', kind: 'html', latestVersion: 1 },
        { id: 'art_csv', title: 'load-test-results.csv', kind: 'markdown', latestVersion: 2 },
        { id: 'art_code', title: 'worker.ts', kind: 'markdown', latestVersion: 1 },
      ],
      onSelect,
    })
    const buttons: ElementNode[] = []
    walkElements(tree, (el) => {
      if (el.type === Button) buttons.push(el)
    })
    expect(buttons).toHaveLength(4)
    expect(buttons[0].props?.variant).toBe('row')
    expect(collectText(buttons[0])).toContain('架构文档')
    expect(collectText(buttons[0])).toContain('Markdown')
    expect(collectText(buttons[0])).toContain('v3')
    expect(collectText(buttons[1])).toContain('未命名产物')
    expect(collectText(buttons[1])).toContain('HTML')
    expect(collectText(buttons[2])).toContain('load-test-results.csv')
    expect(collectText(buttons[2])).toContain('CSV')
    expect(collectText(buttons[2])).not.toContain('Markdown')
    expect(collectText(buttons[3])).toContain('worker.ts')
    expect(collectText(buttons[3])).toContain('代码')
    expect(collectText(buttons[3])).not.toContain('Markdown')
    const onClick = buttons[1].props?.onClick
    expect(typeof onClick).toBe('function')
    if (typeof onClick === 'function') onClick()
    expect(onSelect).toHaveBeenCalledWith({ id: 'art_html', title: '   ', kind: 'html', latestVersion: 1 })
  })

  it('localizes artifact helpers, dynamic visibility options, timestamps, and preview/section labels in English', async () => {
    await i18n.changeLanguage('en')

    expect(ARTIFACT_SHARE_VISIBILITY_OPTIONS.map((o) => o.label)).toEqual([
      'Anyone with the link',
      'Workspace members only',
      'Only me',
    ])
    expect(artifactShareSourceLabel('explicit')).toBe('Set here')
    expect(artifactShareSourceLabel('workspace')).toBe('Workspace default')
    expect(artifactShareSourceLabel('default')).toBe('System default')
    expect(formatArtifactTitle('   ')).toBe('Untitled artifact')
    expect(artifactKindLabel('   ')).toBe('Document')
    expect(artifactDisplayKindLabel('load-test-results.csv', 'markdown')).toBe('CSV')
    expect(artifactDisplayKindLabel('metrics.tsv', 'markdown')).toBe('CSV')
    expect(artifactDisplayKindLabel('Summary', 'markdown', 'csv')).toBe('CSV')
    expect(artifactDisplayKindLabel('worker.ts', 'markdown')).toBe('Code')
    expect(artifactDisplayKindLabel('ingest-design.md', 'markdown')).toBe('Markdown')
    expect(artifactDisplayKindLabel('dashboard', 'html')).toBe('HTML')
    expect(artifactDisplayKindLabel(' ', ' ')).toBe('Document')
    expect(formatArtifactVersionAuthor({ authorName: ' ', authorHarness: null })).toBe('Unknown author')
    expect(formatArtifactVersionOption(SAMPLE_DETAIL.versions[1], 2)).toBe('v2 (latest) · Codex')
    expect(formatArtifactTimestamp('2026-12-25T10:15:00.000Z')).toMatch(/\d{2}\/\d{2}\/2026/)
    expect(formatArtifactSaveStatus(3)).toBe('Saved as v3')
    expect(formatArtifactRevokeStatus(2)).toBe('Revoked 2 share links')
    expect(formatArtifactRevokeStatus(0)).toBe('Revoked all share links')
    expect(formatArtifactError(new ApiError(404, 'artifactNotFound'))).toBe(
      'Artifact not found or inaccessible.',
    )

    const sharedState = artifactDrawerReducer(initialArtifactDrawerState('art_1'), {
      type: 'shared',
      share: SAMPLE_SHARE,
    })
    expect(formatArtifactStatus(sharedState.status)).toBe('Share link created')
    await i18n.changeLanguage('zh-CN')
    expect(formatArtifactStatus(sharedState.status)).toBe('已创建新分享链接')
    await i18n.changeLanguage('en')

    const versionTree = ArtifactVersionSection({
      detail: SAMPLE_DETAIL,
      selectedVersion: 2,
      editing: false,
      onSelectVersion: vi.fn(),
    })
    const headings: ElementNode[] = []
    const pickers: ElementNode[] = []
    walkElements(versionTree, (el) => {
      if (el.type === 'h3') headings.push(el)
      if (el.type === Picker) pickers.push(el)
    })
    expect(collectText(headings[0])).toBe('Version history')
    expect(pickers[0]?.props?.label).toBe('Switch artifact version')

    const rowsTree = ArtifactSummaryRows({
      slot: 'thread-artifacts-list',
      items: [{ id: 'art_1', title: ' ', kind: ' ', latestVersion: 1 }],
      onSelect: vi.fn(),
    })
    expect(collectText(rowsTree)).toContain('Untitled artifact')
    expect(collectText(rowsTree)).toContain('Document')

    const invalidPreview = ArtifactHtmlPreview({
      title: '',
      frameUrl: null,
      downloadUrl: null,
    }) as ElementNode
    expect(collectText(invalidPreview)).toContain('Preview URL unavailable')
  })
})
