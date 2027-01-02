import { i18n, loadI18nNamespace } from '@mikka/i18n'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  api,
  ApiError,
  isValidHeadSha,
  type ChangedFile,
  type Pull,
  type PullCheck,
  type PullDetail,
  type PullReviewThread,
} from '@mikka/client'
import { Button, Disclosure, Modal, Picker, SectionTabs, SegmentedControl, Textarea } from '@mikka/ui'

beforeAll(() => loadI18nNamespace('thread-inspector'))

type HookStateSlot = { value: unknown; setter: ReturnType<typeof vi.fn> }
const stateOverrides: unknown[] = []
const stateSlots: HookStateSlot[] = []
const queries: {
  queryKey: unknown[]
  enabled?: boolean
  queryFn?: (ctx: { signal: AbortSignal }) => unknown
}[] = []
const queryResults = new Map<string, Record<string, unknown>>()
const invalidatedKeys: unknown[][] = []
const mutationRuns: {
  options: {
    mutationFn: (arg: unknown) => Promise<unknown>
    onSuccess?: (res: unknown, arg: unknown) => void
  }
  mutate: (arg?: unknown) => Promise<unknown>
}[] = []

// These tests invoke components directly outside a React renderer.
vi.mock('react-i18next', () => ({
  useTranslation: (ns: Parameters<typeof i18n.getFixedT>[1]) => ({
    t: i18n.getFixedT(null, ns ?? null),
    i18n,
  }),
}))

vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react')>()
  return {
    ...actual,
    useMemo: <T>(fn: () => T) => fn(),
    useRef: <T>(initial: T) => ({ current: initial }),
    useEffect: () => {},
    useState: <T>(initial: T | (() => T)) => {
      const value =
        stateOverrides.length > 0
          ? (stateOverrides.shift() as T)
          : typeof initial === 'function'
            ? (initial as () => T)()
            : initial
      const setter = vi.fn()
      stateSlots.push({ value, setter })
      return [value, setter] as const
    },
  }
})

vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({
    invalidateQueries: ({ queryKey }: { queryKey: unknown[] }) => {
      invalidatedKeys.push(queryKey)
      return Promise.resolve()
    },
  }),
  useQuery: (opts: {
    queryKey: unknown[]
    queryFn?: (ctx: { signal: AbortSignal }) => unknown
    enabled?: boolean
  }) => {
    queries.push(opts)
    const key = String(opts.queryKey[1] ?? '')
    const match = queryResults.get(key)
    if (match)
      return {
        data: undefined,
        error: null,
        isPending: false,
        isLoading: false,
        isFetching: false,
        refetch: vi.fn(),
        ...match,
      }
    return {
      data: undefined,
      error: null,
      isPending: false,
      isLoading: false,
      isFetching: false,
      refetch: vi.fn(),
    }
  },
  useMutation: (opts: {
    mutationFn: (arg: unknown) => Promise<unknown>
    onSuccess?: (res: unknown, arg: unknown) => void
    onSettled?: () => void
  }) => {
    const mutate = (arg?: unknown) => {
      const promise = Promise.resolve(opts.mutationFn(arg)).then((res) => {
        opts.onSuccess?.(res, arg)
        opts.onSettled?.()
        return res
      })
      return promise
    }
    mutationRuns.push({ options: opts, mutate })
    return {
      mutate,
      reset: vi.fn(),
      isPending: false,
      isError: false,
      isSuccess: false,
      error: null,
      data: undefined,
    }
  },
}))

import { InspectorPullsSection, pullState } from './InspectorPullsTab'
import { availableLifecycleActions, PullDetailDrawer } from './PullDetailDrawer'
import {
  buildDiscussionTimeline,
  canDirectMerge,
  canSubmitPullReview,
  describePullRefusal,
  filterReviewThreads,
  formatPullTimestamp,
  formatThreadLocation,
  isKnownMergeNoticeCode,
  isSafeExternalCheckUrl,
  isSafeGitHubPullUrl,
  PULL_MERGE_METHOD_LABELS,
  PullChecksSection,
  PullDiffSection,
  PullDiscussionAndReviewSection,
  PullReviewThreadsSection,
  pullChecksRollupMeta,
  pullCheckStateMeta,
  pullMergeableMeta,
  pullReviewDecisionMeta,
  pullStateMeta,
  resolveEffectivePullState,
  resolveMergeMethods,
  reviewStateMeta,
  safeGitHubPullFilesUrl,
  summarizePullChecks,
  summarizeReviewThreads,
} from './PullReviewSections'

const SHA = 'a'.repeat(40)
const JS_URL = ['javascript', 'alert(1)'].join(':')

type ElementNode = { type: unknown; props?: Record<string, unknown> }

const OPAQUE_COMPONENTS = new Set<unknown>([Button, Modal, Picker, SegmentedControl, Textarea])

function walkTree(node: unknown, visit: (el: ElementNode) => void) {
  if (!node || typeof node !== 'object') return
  if (Array.isArray(node)) {
    for (const child of node) walkTree(child, visit)
    return
  }
  const el = node as ElementNode
  if (el.type === Disclosure) {
    visit(el)
    walkTree(el.props?.trigger, visit)
    walkTree(el.props?.children, visit)
    return
  }
  if (el.type === SectionTabs) {
    visit(el)
    const items = (el.props?.items as { content: unknown }[] | undefined) ?? []
    for (const item of items) walkTree(item.content, visit)
    return
  }
  if (OPAQUE_COMPONENTS.has(el.type)) {
    visit(el)
    walkTree(el.props?.children, visit)
    return
  }
  if (typeof el.type === 'function') {
    visit(el)
    walkTree((el.type as (props: Record<string, unknown>) => unknown)(el.props ?? {}), visit)
    return
  }
  if (typeof el.type === 'string') {
    visit(el)
    walkTree(el.props?.children, visit)
    return
  }
  if (typeof el.type === 'symbol') walkTree(el.props?.children, visit)
}

function collectText(node: unknown): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (!node || typeof node !== 'object') return ''
  if (Array.isArray(node)) return node.map(collectText).join('')
  const el = node as ElementNode
  if (el.type === Disclosure) return collectText(el.props?.trigger) + collectText(el.props?.children)
  if (el.type === SectionTabs) {
    const items = (el.props?.items as { label: string; content: unknown }[] | undefined) ?? []
    return items.map((i) => i.label + collectText(i.content)).join('')
  }
  if (OPAQUE_COMPONENTS.has(el.type)) return collectText(el.props?.children)
  if (typeof el.type === 'function')
    return collectText((el.type as (props: Record<string, unknown>) => unknown)(el.props ?? {}))
  return collectText(el.props?.children)
}

function makeThread(overrides: Partial<PullReviewThread> = {}): PullReviewThread {
  return {
    id: 'PRRT_1',
    isResolved: false,
    isOutdated: false,
    isCollapsed: false,
    resolvedBy: null,
    path: 'packages/patterns/src/PullDetailDrawer.tsx',
    line: 42,
    originalLine: 40,
    startLine: null,
    originalStartLine: null,
    side: 'RIGHT',
    startSide: null,
    diffHunk: '@@ -10,3 +10,4 @@\n const a = 1\n-const b = 2\n+const b = 3\n+const c = 4',
    comments: [
      {
        id: 'PRRC_1',
        databaseId: '201',
        author: 'bob',
        authorAvatar: null,
        authorType: 'User',
        body: '请拆小函数长度',
        bodyText: '请拆小函数长度',
        diffHunk: null,
        createdAt: '2026-12-25T10:05:00Z',
        updatedAt: '2026-12-25T10:05:00Z',
        url: 'https://github.com/aspectly-labs/Mikka/pull/42#discussion_r201',
        outdated: false,
      },
    ],
    totalComments: 1,
    hasMoreComments: false,
    ...overrides,
  }
}

function makePullDetail(overrides: Partial<PullDetail> = {}): PullDetail {
  return {
    url: 'https://github.com/aspectly-labs/Mikka/pull/42',
    state: 'open',
    title: 'Capy PR review drawer',
    additions: 120,
    deletions: 14,
    repo: 'aspectly-labs/Mikka',
    number: 42,
    author: 'alice',
    authorAvatar: null,
    updatedAt: '2026-12-25T12:00:00Z',
    createdAt: '2026-12-25T09:00:00Z',
    body: 'Implements real PR drawer',
    bodyMarkdown: 'Implements real PR drawer',
    head: 'feat/w9-capy-pr-drawer',
    base: 'main',
    headSha: SHA,
    checks: 'SUCCESS',
    mergeState: 'CLEAN',
    reviewDecision: 'APPROVED',
    labels: ['frontend', 'capy'],
    isDraft: false,
    changedFiles: 3,
    mergeable: 'MERGEABLE',
    viewerCanUpdateBranch: true,
    isInMergeQueue: false,
    isMergeQueueEnabled: false,
    mergeSettings: {
      mergeCommitAllowed: true,
      squashMergeAllowed: true,
      rebaseMergeAllowed: false,
      autoMergeAllowed: true,
      deleteBranchOnMerge: true,
      allowedMethods: ['merge', 'squash'],
      mergeQueueEnabled: false,
      mergeQueueUrl: null,
    },
    checkRuns: [
      {
        name: 'CI / vitest',
        state: 'success',
        url: 'https://github.com/aspectly-labs/Mikka/actions/runs/99',
        kind: 'check_run',
        id: '99',
        appName: 'GitHub Actions',
        title: 'All 56 tests passed',
      },
    ],
    moreChecks: false,
    reviews: [
      {
        id: 'PRR_1',
        author: 'bob',
        state: 'APPROVED',
        submittedAt: '2026-12-25T11:00:00Z',
        body: 'LGTM',
      },
    ],
    issueComments: [
      {
        id: 'IC_1',
        databaseId: '101',
        author: 'alice',
        authorAvatar: null,
        authorType: 'User',
        authorAssociation: 'MEMBER',
        body: 'Ready for review',
        bodyText: 'Ready for review',
        createdAt: '2026-12-25T10:00:00Z',
        updatedAt: '2026-12-25T10:00:00Z',
        url: 'https://github.com/aspectly-labs/Mikka/pull/42#issuecomment-101',
        isMinimized: false,
      },
    ],
    reviewThreads: [makeThread()],
    ...overrides,
  }
}

beforeEach(async () => {
  await i18n.changeLanguage('zh-CN')
  vi.restoreAllMocks()
  stateOverrides.length = 0
  stateSlots.length = 0
  queries.length = 0
  queryResults.clear()
  invalidatedKeys.length = 0
  mutationRuns.length = 0
})

afterAll(async () => {
  await i18n.changeLanguage('en')
})

describe('PR state projection, URL/SHA guards, and review/merge/lifecycle rules', () => {
  it('projects effective state, mergeable, review decision, and timestamps accurately', () => {
    expect(resolveEffectivePullState({ state: 'open', isDraft: true })).toBe('draft')
    expect(resolveEffectivePullState({ state: 'open', isDraft: false })).toBe('open')
    expect(resolveEffectivePullState({ state: 'merged', isDraft: true })).toBe('merged')

    expect(pullStateMeta('open')).toEqual({ label: '开放中', tone: 'working' })
    expect(pullStateMeta('draft')).toEqual({ label: '草稿', tone: 'muted' })
    expect(pullStateMeta('merged')).toEqual({ label: '已合并', tone: 'success' })
    expect(pullStateMeta('closed')).toEqual({ label: '已关闭', tone: 'destructive' })

    expect(pullMergeableMeta('MERGEABLE')).toEqual({ label: '可合并', tone: 'success' })
    expect(pullMergeableMeta('CONFLICTING')).toEqual({ label: '存在冲突', tone: 'destructive' })
    expect(pullMergeableMeta('UNKNOWN')).toEqual({ label: '检查中', tone: 'attention' })

    expect(pullReviewDecisionMeta('APPROVED')).toEqual({ label: '审查通过', tone: 'success' })
    expect(pullReviewDecisionMeta('CHANGES_REQUESTED')).toEqual({ label: '请求修改', tone: 'destructive' })
    expect(pullReviewDecisionMeta('REVIEW_REQUIRED')).toEqual({ label: '待审查', tone: 'attention' })
    expect(pullReviewDecisionMeta('OTHER')).toBeNull()
    expect(pullReviewDecisionMeta(null)).toBeNull()

    expect(reviewStateMeta('CHANGES_REQUESTED')).toEqual({ label: '请求修改', tone: 'destructive' })
    expect(reviewStateMeta('DISMISSED')).toEqual({ label: '已撤回', tone: 'muted' })
    expect(formatPullTimestamp('2026-12-25T10:00:00Z')).toMatch(/\d{2}\/\d{2}/)
    expect(formatPullTimestamp('not-a-date')).toBe('')
    expect(formatPullTimestamp(null)).toBe('')
  })

  it('enforces strict SHA and GitHub/external HTTPS URL validation', () => {
    expect(isValidHeadSha(SHA)).toBe(true)
    expect(isValidHeadSha(SHA.toUpperCase())).toBe(false)
    expect(isValidHeadSha('abc123')).toBe(false)
    expect(isValidHeadSha(null)).toBe(false)

    expect(isSafeGitHubPullUrl('https://github.com/aspectly-labs/Mikka/pull/42')).toBe(true)
    expect(safeGitHubPullFilesUrl('https://github.com/aspectly-labs/Mikka/pull/42/')).toBe(
      'https://github.com/aspectly-labs/Mikka/pull/42/files',
    )
    for (const bad of [
      JS_URL,
      'http://github.com/aspectly-labs/Mikka/pull/42',
      'https://evil.example/aspectly-labs/Mikka/pull/42',
      'https://user:pass@github.com/aspectly-labs/Mikka/pull/42',
      'https://github.com:8443/aspectly-labs/Mikka/pull/42',
      'https://github.com/aspectly-labs/Mikka/issues/42',
      'https://github.com/aspectly-labs/Mikka/pull/0',
      'https://github.com/aspectly-labs/Mikka/pull/42 extra',
    ]) {
      expect(isSafeGitHubPullUrl(bad)).toBe(false)
      expect(safeGitHubPullFilesUrl(bad)).toBeNull()
    }

    expect(isSafeExternalCheckUrl('https://ci.example.com/builds/123')).toBe(true)
    expect(isSafeExternalCheckUrl(JS_URL)).toBe(false)
    expect(isSafeExternalCheckUrl('http://ci.example.com/builds/123')).toBe(false)
    expect(isSafeExternalCheckUrl('https://user@ci.example.com/builds/123')).toBe(false)
  })

  it('enforces review submission, direct merge, lifecycle actions, and refusal translation', async () => {
    expect(
      canSubmitPullReview({ event: 'APPROVE', body: '', headSha: SHA, state: 'open', isPending: false }),
    ).toEqual({
      allowed: true,
    })
    expect(
      canSubmitPullReview({ event: 'APPROVE', body: '', headSha: 'bad', state: 'open', isPending: false })
        .allowed,
    ).toBe(false)
    expect(
      canSubmitPullReview({
        event: 'REQUEST_CHANGES',
        body: '  ',
        headSha: SHA,
        state: 'open',
        isPending: false,
      }).allowed,
    ).toBe(false)
    expect(
      canSubmitPullReview({
        event: 'COMMENT',
        body: 'Looks solid',
        headSha: null,
        state: 'open',
        isPending: false,
      }).allowed,
    ).toBe(true)
    expect(
      canSubmitPullReview({ event: 'APPROVE', body: '', headSha: SHA, state: 'merged', isPending: false })
        .allowed,
    ).toBe(false)

    expect(
      availableLifecycleActions({
        state: 'merged',
        isDraft: false,
        viewerCanUpdateBranch: true,
        headSha: SHA,
      }),
    ).toEqual([])
    expect(
      availableLifecycleActions({
        state: 'closed',
        isDraft: false,
        viewerCanUpdateBranch: false,
        headSha: SHA,
      }),
    ).toEqual([{ action: 'reopen', label: '重新打开' }])
    expect(
      availableLifecycleActions({
        state: 'open',
        isDraft: false,
        viewerCanUpdateBranch: true,
        headSha: SHA,
      }).map((a) => a.action),
    ).toEqual(['convert_to_draft', 'update_branch', 'close'])
    expect(
      availableLifecycleActions({
        state: 'draft',
        isDraft: true,
        viewerCanUpdateBranch: false,
        headSha: SHA,
      }).map((a) => a.action),
    ).toEqual(['mark_ready', 'close'])

    const detail = makePullDetail()
    expect(resolveMergeMethods(undefined)).toEqual(['squash', 'merge', 'rebase'])
    expect(resolveMergeMethods(detail.mergeSettings)).toEqual(['merge', 'squash'])
    expect(PULL_MERGE_METHOD_LABELS.squash).toBe('压缩合并')
    expect(canDirectMerge(detail, 'squash', false)).toEqual({ allowed: true })
    expect(canDirectMerge(detail, 'rebase', false).allowed).toBe(false)
    expect(canDirectMerge({ ...detail, isDraft: true }, 'squash', false).allowed).toBe(false)
    expect(canDirectMerge({ ...detail, mergeable: 'CONFLICTING' }, 'squash', false).allowed).toBe(false)
    expect(canDirectMerge({ ...detail, headSha: null }, 'squash', false).allowed).toBe(false)
    expect(canDirectMerge({ ...detail, state: 'closed' }, 'squash', false).allowed).toBe(false)

    expect(isKnownMergeNoticeCode('githubMergeConflict')).toBe(true)
    expect(isKnownMergeNoticeCode('githubReviewSelf')).toBe(false)
    await i18n.changeLanguage('en')
    expect(describePullRefusal('githubMergeConflict')).toBe('PR has merge conflicts. Resolve them first.')
    await i18n.changeLanguage('zh-CN')
    expect(describePullRefusal('githubMergeConflict')).toBe('PR 存在合并冲突，请先解决冲突')
    expect(describePullRefusal('githubReviewSelf')).toBe('无法批准自己创建的 PR')
    expect(describePullRefusal('unknownCode')).toBe('操作被 GitHub 拒绝，请刷新后重试')
  })
})

describe('CI check-rollup badges and PullChecksSection rendering', () => {
  it('computes rollup tone and counts across failure, pending, success, skipped, and empty runs', () => {
    const runs: PullCheck[] = [
      { name: 'lint', state: 'success', url: null },
      { name: 'test', state: 'failure', url: 'https://ci.example.com/1' },
      { name: 'e2e', state: 'pending', url: null },
      { name: 'deploy', state: 'skipped', url: null },
    ]
    expect(summarizePullChecks(runs)).toEqual({
      total: 4,
      passed: 1,
      failed: 1,
      pending: 1,
      skipped: 1,
      summaryText: '检查项 · 1 通过 · 1 失败 · 1 进行中 · 1 已跳过',
    })
    expect(pullChecksRollupMeta('SUCCESS', runs)).toEqual({ label: '检查失败 (1)', tone: 'destructive' })
    expect(pullChecksRollupMeta('FAILURE', [])).toEqual({ label: '检查失败', tone: 'destructive' })
    expect(pullChecksRollupMeta('PENDING', [runs[0], runs[2]])).toEqual({
      label: '检查进行中 (1)',
      tone: 'working',
    })
    expect(pullChecksRollupMeta('SUCCESS', [runs[0]])).toEqual({ label: '检查通过 (1/1)', tone: 'success' })
    expect(pullChecksRollupMeta(null, [runs[3]])).toEqual({ label: '检查已跳过', tone: 'muted' })
    expect(pullChecksRollupMeta(null, [])).toEqual({ label: '暂无检查', tone: 'muted' })
    expect(pullCheckStateMeta('failure')).toEqual({ label: '失败', tone: 'destructive' })
  })

  it('renders PullChecksSection expanded on failure with accessible icon check links and strips unsafe URLs', () => {
    const detail = makePullDetail({
      checks: 'FAILURE',
      moreChecks: true,
      checkRuns: [
        { name: 'build', state: 'failure', url: 'https://ci.example.com/build/1', title: 'Exit 1' },
        { name: 'unsafe', state: 'success', url: JS_URL },
      ],
    })
    const tree = PullChecksSection({ detail })
    const nodes: ElementNode[] = []
    walkTree(tree, (el) => nodes.push(el))
    const disclosure = nodes.find((el) => el.type === Disclosure)
    expect(disclosure?.props?.defaultOpen).toBe(true)
    expect(collectText(disclosure?.props?.trigger)).toContain('1 通过 · 1 失败')
    const links = nodes.filter((el) => el.type === 'a')
    expect(links).toHaveLength(1)
    expect(links[0]?.props?.href).toBe('https://ci.example.com/build/1')
    expect(links[0]?.props?.['data-variant']).toBe('icon')
    expect(collectText(tree)).toContain('仅显示部分检查项')
  })
})

describe('diff extraction, discussion timeline, and review/comment rendering contracts', () => {
  it('orders discussion timeline chronologically, skips empty COMMENTED wrappers, and filters review threads', () => {
    const detail = makePullDetail({
      issueComments: [
        {
          id: 'IC_2',
          databaseId: '102',
          author: null,
          authorAvatar: null,
          authorType: null,
          authorAssociation: null,
          body: 'Later comment',
          bodyText: 'Later comment',
          createdAt: '2026-12-25T12:00:00Z',
          updatedAt: null,
          url: null,
          isMinimized: false,
        },
        {
          id: 'IC_1',
          databaseId: '101',
          author: 'alice',
          authorAvatar: null,
          authorType: null,
          authorAssociation: null,
          body: 'First comment',
          bodyText: 'First comment',
          createdAt: '2026-12-25T10:00:00Z',
          updatedAt: null,
          url: null,
          isMinimized: false,
        },
      ],
      reviews: [
        {
          id: 'PRR_EMPTY',
          author: 'bob',
          state: 'COMMENTED',
          submittedAt: '2026-12-25T10:30:00Z',
          body: '   ',
        },
        {
          id: 'PRR_1',
          author: 'bob',
          state: 'APPROVED',
          submittedAt: '2026-12-25T11:00:00Z',
          body: 'Ship it',
        },
      ],
    })
    const timeline = buildDiscussionTimeline(detail.issueComments, detail.reviews)
    expect(timeline.map((i) => i.key)).toEqual(['c:IC_1', 'r:PRR_1', 'c:IC_2'])
    expect(timeline[2]?.author).toBe('未知用户')

    const t1 = makeThread({ id: 't1', isResolved: false, path: 'src/a.ts', line: 12 })
    const t2 = makeThread({ id: 't2', isResolved: true, path: 'src/a.ts', line: 12 })
    const t3 = makeThread({
      id: 't3',
      isResolved: false,
      path: 'src/b.ts',
      line: null,
      originalLine: 8,
      diffHunk: null,
      comments: [{ ...makeThread().comments[0], diffHunk: '@@ -5,2 +5,3 @@\n keep\n+added' }],
    })
    expect(summarizeReviewThreads([t1, t2, t3])).toEqual({ total: 3, unresolved: 2, resolved: 1 })
    expect(filterReviewThreads([t1, t2, t3], 'unresolved').map((t) => t.id)).toEqual(['t1', 't3'])
    expect(formatThreadLocation(t3)).toBe('src/b.ts:8')
  })

  it('keeps the discussion mounted on a failed refresh, suppresses files and drops denied data', () => {
    const detail = makePullDetail()
    const refetch = vi.fn()
    function render(error: Error | null) {
      queryResults.set('pullDetail', { data: detail, error, refetch })
      const nodes: ElementNode[] = []
      walkTree(PullDetailDrawer({ scope: 's', target: detail, close: vi.fn() }), (el) => nodes.push(el))
      return nodes
    }
    for (const error of [new ApiError(503), new TypeError('offline'), new DOMException('', 'TimeoutError')]) {
      const nodes = render(error)
      expect(nodes.some((el) => el.props?.['data-slot'] === 'pull-review-form')).toBe(true)
      expect(nodes.some((el) => el.props?.['data-slot'] === 'pull-diff-section')).toBe(false)
      invokeHandler(
        nodes.find((el) => el.type === Button && collectText(el) === '重试'),
        'onClick',
      )
    }
    expect(refetch).toHaveBeenCalledTimes(3)
    expect(render(null).some((el) => el.props?.['data-slot'] === 'pull-diff-section')).toBe(true)
    for (const status of [401, 403, 404, 409, 426]) {
      const nodes = render(new ApiError(status))
      expect(nodes.some((el) => el.type === SectionTabs)).toBe(false)
      expect(nodes.find((el) => el.type === Modal)?.props?.title).not.toBe(detail.title)
    }
  })

  it('isolates files by repository, PR and head and requests only the active PR', () => {
    const details = [
      makePullDetail(),
      makePullDetail({ repo: 'other/repo', url: 'https://github.com/other/repo/pull/42' }),
      makePullDetail({ number: 43, url: 'https://github.com/aspectly-labs/Mikka/pull/43' }),
      makePullDetail({ headSha: 'c'.repeat(40) }),
      makePullDetail({ baseSha: 'd'.repeat(40) }),
    ]
    const fetchFiles = vi.spyOn(api, 'pullFiles').mockResolvedValue({
      repository: 'other/repo',
      number: 42,
      url: 'https://github.com/other/repo/pull/42',
      head: { ref: 'topic', sha: SHA },
      base: { ref: 'main', sha: SHA },
      moreFiles: false,
      patchUnavailable: 0,
      changes: { files: [], additions: 0, deletions: 0 },
    })
    const signal = new AbortController().signal
    for (const detail of details) {
      PullDiffSection({ scope: 's', detail, active: true })
      queries.at(-1)?.queryFn?.({ signal })
    }
    expect(new Set(queries.map((q) => JSON.stringify(q.queryKey))).size).toBe(5)
    expect(fetchFiles.mock.calls).toEqual(details.map((detail) => [detail.repo, detail.number, signal]))
    PullDiffSection({ scope: 's', detail: makePullDetail(), active: false })
    expect(queries.at(-1)?.enabled).toBe(false)
    PullDiffSection({ scope: 's', detail: makePullDetail({ headSha: null }), active: true })
    expect(queries.at(-1)?.enabled).toBe(false)
  })

  it('keeps partial PR files and suppresses stale patches on revision changes and errors', () => {
    const BASE_SHA = 'e'.repeat(40)
    const detail = makePullDetail({ baseSha: BASE_SHA })
    const readyFile: ChangedFile = {
      path: 'packages/patterns/src/PullDetailDrawer.tsx',
      status: 'modified',
      previousPath: null,
      binary: false,
      additions: 2,
      deletions: 1,
      blocks: [
        { kind: 'line', line: { kind: 'removed', old: 1, new: null, text: 'old()' } },
        { kind: 'line', line: { kind: 'added', old: null, new: 1, text: 'next()' } },
      ],
    }
    const data = {
      head: { sha: SHA },
      base: { ref: 'main', sha: BASE_SHA },
      moreFiles: true,
      patchUnavailable: 1,
      changes: { files: [readyFile, { ...readyFile, path: 'large.csv', binary: true, blocks: [] }] },
    }
    function render(result: Record<string, unknown>, current = detail) {
      queryResults.set('pullFiles', result)
      const nodes: ElementNode[] = []
      walkTree(PullDiffSection({ scope: 's', detail: current, active: true }), (el) => nodes.push(el))
      return (slot: string) => nodes.find((el) => el.props?.['data-slot'] === slot)
    }
    const partial = render({ data })
    expect(partial('diff-viewer')?.props?.['data-diff-source']).toBe('pull')
    expect(partial('pull-files-github-link')?.props?.href).toBe(
      'https://github.com/aspectly-labs/Mikka/pull/42/files',
    )
    expect(partial('pull-diff-partial')?.props?.role).toBe('status')
    expect(collectText(partial('diff-binary-notice'))).toContain('无法显示')
    const capped = render({ data: { ...data, changes: { files: [] } } })
    expect(capped('pull-diff-partial')).toBeDefined()
    expect(capped('pull-diff-empty')).toBeUndefined()
    const stale = render({ data: { ...data, head: { sha: 'b'.repeat(40) } } })
    expect(stale('diff-viewer')).toBeUndefined()
    expect(stale('pull-diff-stale')).toBeDefined()
    expect(
      render({ data: { ...data, base: { ref: 'release', sha: BASE_SHA } } })('pull-diff-stale'),
    ).toBeDefined()
    const staleBaseSha = render({ data: { ...data, base: { ref: 'main', sha: 'f'.repeat(40) } } })
    expect(staleBaseSha('diff-viewer')).toBeUndefined()
    expect(staleBaseSha('pull-diff-stale')).toBeDefined()
    const refetch = vi.fn()
    const failed = render({ error: new Error('denied'), data, refetch })
    expect(failed('diff-viewer')).toBeUndefined()
    expect(failed('pull-diff-empty')).toBeUndefined()
    expect(failed('pull-files-github-link')).toBeDefined()
    const buttons: ElementNode[] = []
    walkTree(failed('pull-diff-section'), (el) => {
      if (el.type === Button) buttons.push(el)
    })
    invokeHandler(buttons[0], 'onClick')
    expect(refetch).toHaveBeenCalledOnce()
    const noChanges = { data: { ...data, changes: { files: [] }, moreFiles: false, patchUnavailable: 0 } }
    expect(render(noChanges)('pull-diff-stale')).toBeDefined()
    const empty = render(noChanges, makePullDetail({ changedFiles: 0, baseSha: BASE_SHA }))
    expect(empty('pull-diff-empty')).toBeDefined()
  })
})

function invokeHandler(el: ElementNode | undefined, name: string, ...args: unknown[]) {
  expect(el).toBeDefined()
  const fn = el?.props?.[name]
  expect(typeof fn).toBe('function')
  ;(fn as (...a: unknown[]) => unknown)(...args)
}

describe('real review, thread, merge, lifecycle, and lazy-row action dispatch', () => {
  it('dispatches real comment and pinned-SHA review mutations with idempotency keys and honest refusal handling', async () => {
    const commentSpy = vi
      .spyOn(api, 'commentOnPull')
      .mockResolvedValue({ kind: 'commented', comment: makePullDetail().issueComments![0] })
    const reviewSpy = vi
      .spyOn(api, 'reviewPull')
      .mockResolvedValue({ kind: 'refused', code: 'githubReviewSelf' })
    const onMutated = vi.fn()
    const PINNED_SHA = 'b'.repeat(40)

    // PullTextReplyForm: body, refusal, status + Notice (copied, copyFailed);
    // PullReviewForm: event, body, pinnedHeadSha, refusal, status
    stateOverrides.push('Ship with tests', null, '', false, false, 'APPROVE', 'LGTM', PINNED_SHA, null, '')
    const tree = PullDiscussionAndReviewSection({ detail: makePullDetail(), onMutated })
    const nodes: ElementNode[] = []
    walkTree(tree, (el) => nodes.push(el))

    const commentForm = nodes.find((el) => el.props?.['data-slot'] === 'pull-comment-form')
    const reviewForm = nodes.find((el) => el.props?.['data-slot'] === 'pull-review-form')
    const preventDefault = vi.fn()
    invokeHandler(commentForm, 'onSubmit', { preventDefault })
    invokeHandler(reviewForm, 'onSubmit', { preventDefault })
    await Promise.resolve()
    await Promise.resolve()

    expect(commentSpy).toHaveBeenCalledWith(
      { repo: 'aspectly-labs/Mikka', number: 42, body: 'Ship with tests' },
      expect.any(String),
    )
    expect(reviewSpy).toHaveBeenCalledWith(
      {
        repo: 'aspectly-labs/Mikka',
        number: 42,
        event: 'APPROVE',
        body: 'LGTM',
        expectedHeadSha: PINNED_SHA,
      },
      expect.any(String),
    )
    expect(onMutated).toHaveBeenCalledTimes(1)
  })

  it('dispatches force-merge with pinned headSha and close-PR mutations only after confirming in ConfirmActionModal', async () => {
    const PINNED_SHA = 'c'.repeat(40)
    const detail = makePullDetail()
    queryResults.set('pullDetail', { data: detail })
    const mergeSpy = vi.spyOn(api, 'mergePull').mockResolvedValue({ kind: 'merged', mergeCommitSha: SHA })
    const lifeSpy = vi.spyOn(api, 'mutatePullLifecycle').mockResolvedValue({
      kind: 'updated',
      action: 'close',
      state: 'closed',
      isDraft: false,
      message: '已关闭 PR',
    })

    // PullDetailDrawer Notice(2), PullDetailBody tab(1), PullMergeSection selected(1),
    // usePullMerge confirmFailing={failing:2, headSha:PINNED_SHA}, refusal=null, status='', confirmModal Notice(2),
    // PullLifecycleBar confirmClose=true, refusal=null, status=''
    stateOverrides.push(
      false,
      false,
      'overview',
      'squash',
      { failing: 2, headSha: PINNED_SHA },
      null,
      '',
      false,
      false,
      true,
      null,
      '',
    )
    const drawerTree = PullDetailDrawer({
      scope: 'ws-1',
      target: { repo: detail.repo, number: detail.number, title: detail.title, url: detail.url },
      close: vi.fn(),
    })
    const nodes: ElementNode[] = []
    walkTree(drawerTree, (el) => nodes.push(el))

    const confirmMergeBtn = nodes.find((el) => el.type === Button && collectText(el) === '确认强制合并')
    const confirmCloseBtn = nodes.find((el) => el.type === Button && collectText(el) === '确认关闭')
    invokeHandler(confirmMergeBtn, 'onClick')
    invokeHandler(confirmCloseBtn, 'onClick')
    await Promise.resolve()
    await Promise.resolve()

    expect(mergeSpy).toHaveBeenCalledWith(
      {
        repo: 'aspectly-labs/Mikka',
        number: 42,
        expectedHeadSha: PINNED_SHA,
        method: 'squash',
        confirmFailedChecks: true,
      },
      expect.any(String),
    )
    expect(lifeSpy).toHaveBeenCalledWith(
      { repo: 'aspectly-labs/Mikka', number: 42, action: 'close' },
      expect.any(String),
    )
  })

  it('dispatches resolvePullThread and renders inline diff hunk in PullReviewThreadsSection', async () => {
    const resolveSpy = vi
      .spyOn(api, 'resolvePullThread')
      .mockResolvedValue({ kind: 'updated', threadId: 'PRRT_1', isResolved: true, resolvedBy: 'alice' })
    const onMutated = vi.fn()
    const tree = PullReviewThreadsSection({ detail: makePullDetail(), onMutated })
    const nodes: ElementNode[] = []
    walkTree(tree, (el) => nodes.push(el))
    expect(nodes.some((el) => el.props?.['data-slot'] === 'pull-thread-diff-hunk')).toBe(true)

    const resolveBtn = nodes.find((el) => el.type === Button && collectText(el) === '标记已解决')
    invokeHandler(resolveBtn, 'onClick')
    await Promise.resolve()
    await Promise.resolve()

    expect(resolveSpy).toHaveBeenCalledWith(
      { repo: 'aspectly-labs/Mikka', number: 42, threadId: 'PRRT_1', resolved: true },
      expect.any(String),
    )
    expect(onMutated).toHaveBeenCalledTimes(1)
  })

  it('dispatches real mergePull (with needs_confirm), lifecycle close confirmation, and opens drawer from InspectorPullsSection', async () => {
    const detail = makePullDetail()
    queryResults.set('pullDetail', { data: detail })
    const mergeSpy = vi.spyOn(api, 'mergePull').mockResolvedValue({ kind: 'needs_confirm', failing: 2 })
    const lifeSpy = vi.spyOn(api, 'mutatePullLifecycle').mockResolvedValue({
      kind: 'updated',
      action: 'update_branch',
      state: 'open',
      isDraft: false,
      message: '已更新分支',
    })

    const drawerTree = PullDetailDrawer({
      scope: 'ws-1',
      target: { repo: detail.repo, number: detail.number, title: detail.title, url: detail.url },
      close: vi.fn(),
    })
    const drawerNodes: ElementNode[] = []
    walkTree(drawerTree, (el) => drawerNodes.push(el))
    const modal = drawerNodes.find((el) => el.type === Modal)
    expect(modal?.props?.side).toBe('right')
    expect(modal?.props?.title).toBe('Capy PR review drawer')
    invokeHandler(
      drawerNodes.find((el) => el.type === Button && el.props?.['aria-label'] === '刷新 PR 详情'),
      'onClick',
    )
    expect(invalidatedKeys).toContainEqual(['ws-1', 'pullFiles', 'aspectly-labs/Mikka', 42])
    invalidatedKeys.length = 0

    const mergeBtn = drawerNodes.find((el) => el.type === Button && collectText(el).includes('合并 PR'))
    const updateBtn = drawerNodes.find((el) => el.type === Button && collectText(el) === '更新分支')
    const closeBtn = drawerNodes.find((el) => el.type === Button && collectText(el) === '关闭 PR')
    invokeHandler(mergeBtn, 'onClick')
    invokeHandler(updateBtn, 'onClick')
    invokeHandler(closeBtn, 'onClick')
    await Promise.resolve()
    await Promise.resolve()

    expect(mergeSpy).toHaveBeenCalledWith(
      { repo: 'aspectly-labs/Mikka', number: 42, expectedHeadSha: SHA, method: 'squash' },
      expect.any(String),
    )
    expect(lifeSpy).toHaveBeenCalledTimes(1)
    expect(lifeSpy).toHaveBeenCalledWith(
      { repo: 'aspectly-labs/Mikka', number: 42, action: 'update_branch', expectedHeadSha: SHA },
      expect.any(String),
    )
    expect(invalidatedKeys.some((k) => k[1] === 'pullDetail')).toBe(true)
    expect(invalidatedKeys).toContainEqual(['ws-1', 'pullFiles', 'aspectly-labs/Mikka', 42])

    // Clicking a PR row in InspectorPullsSection triggers lazy PullDetailDrawer state while preserving GitHub link.
    stateSlots.length = 0
    const pullRow: Pull = {
      repo: 'aspectly-labs/Mikka',
      number: 42,
      runId: 'run-1',
      url: 'https://github.com/aspectly-labs/Mikka/pull/42',
      title: '修订',
      state: 'open',
      headSha: SHA,
      autoMerge: false,
      mergeIntentState: null,
    }
    const pullsTree = InspectorPullsSection({
      scope: 'ws-1',
      threadId: 'thread-1',
      pulls: [pullRow],
      pullsError: null,
      pullsPending: false,
      refetchPulls: vi.fn(),
    })
    const pullNodes: ElementNode[] = []
    walkTree(pullsTree, (el) => pullNodes.push(el))
    const openRowBtn = pullNodes.find(
      (el) => el.type === Button && String(el.props?.['aria-label'] ?? '').includes('查看 PR 详情 修订'),
    )
    const ghLink = pullNodes.find((el) => el.type === 'a' && el.props?.['aria-label'] === '修订')
    expect(ghLink?.props?.href).toBe(pullRow.url)
    invokeHandler(openRowBtn, 'onClick')
    expect(stateSlots[0]?.setter).toHaveBeenCalledWith({
      repo: 'aspectly-labs/Mikka',
      number: 42,
      title: '修订',
      url: pullRow.url,
    })
  })

  it('localizes pullState getters, merge methods, PR drawer UI, Modal closeLabel, and refusal copy in English', async () => {
    expect({ ...pullState }).toEqual({ open: '开放中', draft: '草稿', merged: '已合并', closed: '已关闭' })

    await i18n.changeLanguage('en')

    expect({ ...pullState }).toEqual({ open: 'Open', draft: 'Draft', merged: 'Merged', closed: 'Closed' })
    expect({ ...PULL_MERGE_METHOD_LABELS }).toEqual({
      squash: 'Squash and merge',
      merge: 'Merge commit',
      rebase: 'Rebase and merge',
    })
    expect(pullStateMeta('open')).toEqual({ label: 'Open', tone: 'working' })
    expect(pullStateMeta('merged')).toEqual({ label: 'Merged', tone: 'success' })
    expect(pullMergeableMeta('CONFLICTING')).toEqual({ label: 'Conflicting', tone: 'destructive' })
    expect(pullReviewDecisionMeta('REVIEW_REQUIRED')).toEqual({
      label: 'Review required',
      tone: 'attention',
    })
    expect(pullCheckStateMeta('failure')).toEqual({ label: 'Failed', tone: 'destructive' })
    expect(summarizePullChecks([{ name: 'ci', state: 'success', url: null }]).summaryText).toBe(
      'Checks · 1 passed',
    )
    expect(pullChecksRollupMeta('FAILURE', [{ name: 'ci', state: 'failure', url: null }])).toEqual({
      label: 'Checks failed (1)',
      tone: 'destructive',
    })
    expect(formatPullTimestamp('2026-12-25T10:00:00Z')).toMatch(/\d{2}\/\d{2}/)
    expect(describePullRefusal('githubReviewSelf')).toBe('Cannot approve own PR')
    expect(describePullRefusal('unknownCode')).toBe('Declined by GitHub. Refresh to retry.')
    expect(
      availableLifecycleActions({
        state: 'closed',
        isDraft: false,
        viewerCanUpdateBranch: false,
        headSha: SHA,
      }),
    ).toEqual([{ action: 'reopen', label: 'Reopen' }])
    expect(
      canSubmitPullReview({ event: 'COMMENT', body: '', headSha: SHA, state: 'open', isPending: false })
        .reason,
    ).toBe('Add a review comment first')

    const detail = makePullDetail()
    queryResults.set('pullDetail', { data: detail })
    const drawerTree = PullDetailDrawer({
      scope: 'ws-1',
      target: { repo: detail.repo, number: detail.number, title: detail.title, url: detail.url },
      close: vi.fn(),
    })
    const drawerNodes: ElementNode[] = []
    walkTree(drawerTree, (el) => drawerNodes.push(el))
    const modal = drawerNodes.find((el) => el.type === Modal)
    expect(modal?.props?.closeLabel).toBe('Close')
    const drawerText = collectText(drawerTree)
    expect(drawerText).toContain('Overview')
    expect(drawerText).toContain('Discussion')
    expect(drawerText).toContain('Files')
    expect(drawerText).toContain('Merge PR')
    expect(drawerText).toContain('3 files')

    const pullsTree = InspectorPullsSection({
      scope: 'ws-1',
      threadId: 'thread-1',
      pulls: [
        {
          repo: 'aspectly-labs/Mikka',
          number: 42,
          runId: 'run-1',
          url: 'https://github.com/aspectly-labs/Mikka/pull/42',
          title: 'Fix reconnect',
          state: 'open',
          headSha: SHA,
          autoMerge: false,
          mergeIntentState: null,
        },
      ],
      pullsError: null,
      pullsPending: false,
      refetchPulls: vi.fn(),
    })
    const pullsText = collectText(pullsTree)
    expect(pullsText).toContain('Pull requests')
    expect(pullsText).toContain('#42 · Open')
    expect(pullsText).toContain('Merge when checks pass')
  })
})
