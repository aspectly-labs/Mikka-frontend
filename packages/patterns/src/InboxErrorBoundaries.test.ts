import { beforeEach, describe, expect, it, vi } from 'vitest'
import { i18n } from '@mikka/i18n'
import { Button } from '@mikka/ui'
import {
  ApiError,
  artifactDownloadUrl,
  artifactFrameUrl,
  type Account,
  type ArtifactDetail,
  type ArtifactListItem,
  type FactoryFlowData,
  type InboxItem,
} from '@mikka/client'

type QueryMockResult = {
  data?: unknown
  error?: unknown
  isPending: boolean
  isLoading: boolean
  isFetchedAfterMount?: boolean
  refetch: ReturnType<typeof vi.fn>
}

const queryStates = new Map<string, QueryMockResult>()
const reads = new Map<string, { queryKey: readonly unknown[]; enabled?: boolean }>()

vi.mock('react-i18next', () => ({
  useTranslation: (ns: Parameters<typeof i18n.getFixedT>[1]) => ({
    t: i18n.getFixedT(i18n.language, ns),
    i18n,
  }),
}))

vi.mock('@tanstack/react-query', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-query')>()
  return {
    ...actual,
    useQuery: (opts: { queryKey: readonly unknown[]; enabled?: boolean }) => {
      const key = String(opts.queryKey[1] ?? '')
      reads.set(key, opts)
      const hit = queryStates.get(key)
      if (hit) return { isFetchedAfterMount: true, isSuccess: !hit.isPending && !hit.error, ...hit }
      // Mirror TanStack Query v5 disabled-query state: isPending is true while isLoading is false
      if (opts.enabled === false) {
        return { data: undefined, error: null, isPending: true, isLoading: false, refetch: vi.fn() }
      }
      return { data: undefined, error: null, isPending: true, isLoading: true, refetch: vi.fn() }
    },
  }
})

import { Notice } from './controls'
import { ArtifactHtmlPreview } from './ArtifactHtmlPreview'
import {
  formatShortInboxDate,
  inboxCompletionLabel,
  inboxRecovery,
  resolveInboxAttentionKind,
} from './inboxProjection'
import { InlineArtifactViewer, type InboxArtifact } from './InboxArtifactViewer'
import { InboxDetailPane } from './InboxDetailPane'
import { inboxReviewArtifacts } from './InboxThreadPanel'

type ElementNode = {
  type: unknown
  props?: Record<string, unknown>
}

function expandAndWalk(node: unknown, visit: (el: ElementNode) => void) {
  if (!node || typeof node !== 'object') return
  if (Array.isArray(node)) {
    for (const child of node) expandAndWalk(child, visit)
    return
  }
  const el = node as ElementNode
  visit(el)
  if (typeof el.type === 'function' && el.type !== Notice) {
    const name = (el.type as { name?: string }).name ?? ''
    if (
      name === 'InboxItemDecisionBody' ||
      name === 'InboxOpenDecisionControl' ||
      name === 'FactoryQuestionDecision'
    ) {
      expandAndWalk((el.type as (props: Record<string, unknown>) => unknown)(el.props ?? {}), visit)
      return
    }
  }
  if (el.props?.children !== undefined) expandAndWalk(el.props.children, visit)
}

function collectText(node: unknown): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (!node || typeof node !== 'object') return ''
  if (Array.isArray(node)) return node.map(collectText).join('')
  const el = node as ElementNode
  return collectText(el.props?.children)
}

const ACCOUNT: Account = {
  currentAccountId: '00000000-0000-4000-8000-000000000001',
  workspace: { id: '00000000-0000-4000-8000-000000000002', name: 'Workspace', kind: 'personal' },
  accounts: [
    {
      id: '00000000-0000-4000-8000-000000000001',
      email: 'test@example.test',
      choices: [{ id: '00000000-0000-4000-8000-000000000002', name: 'Workspace', kind: 'personal' }],
    },
  ],
}

const HTML_ARTIFACT: ArtifactListItem = {
  id: 'art-html-1',
  kind: 'html',
  title: 'report.html',
  latestVersion: 1,
  runId: '00000000-0000-4000-8000-000000000011',
  issueId: null,
  botId: null,
  authorName: 'Coordinator',
  issueKey: null,
  updatedAt: '2026-12-28T10:00:00Z',
}

const HTML_DETAIL: ArtifactDetail = {
  id: HTML_ARTIFACT.id,
  kind: 'html',
  title: HTML_ARTIFACT.title,
  latestVersion: 1,
  runId: HTML_ARTIFACT.runId,
  issueId: null,
  versions: [
    {
      version: 1,
      authorName: 'Coordinator',
      authorColor: null,
      authorShape: null,
      createdAt: '2026-12-28T10:00:00Z',
    },
  ],
}

function baseDetailProps(
  item: InboxItem,
  overrides: Partial<Parameters<typeof InboxDetailPane>[0]> = {},
): Parameters<typeof InboxDetailPane>[0] {
  return {
    decision: { scope: 'ws-1', mutationKey: ['ws-1', 'item'], intents: { keyFor: vi.fn(), clear: vi.fn() } },
    account: ACCOUNT,
    tab: 'open',
    item,
    itemKey: item.type + ':' + item.id,
    empty: false,
    narrow: false,
    showPanelToggle: false,
    busy: false,
    confirmation: null,
    error: null,
    flowData: null,
    flowError: null,
    retryFlow: vi.fn(),
    threadData: null,
    threadError: null,
    retryThread: vi.fn(),
    activeQuestion: null,
    questionsLoading: false,
    questionsError: null,
    retryQuestions: vi.fn(),
    onOpenPanel: vi.fn(),
    onOpenThreads: vi.fn(),
    onAction: vi.fn(),
    onReviewed: vi.fn(),
    onQuestionAnswered: vi.fn(async () => {}),
    refreshThread: vi.fn(async () => {}),
    ...overrides,
  }
}

beforeEach(async () => {
  await i18n.changeLanguage('en')
  queryStates.clear()
  reads.clear()
})

describe('Inbox acceptance report', () => {
  const review = { taskId: 'task', issueId: 'issue', candidateId: 'candidate', runId: 'producer', version: 2 }
  const artifact = {
    id: 'report',
    title: 'Acceptance report · v2',
    kind: 'markdown',
    review,
  } satisfies InboxArtifact
  const detail: ArtifactDetail = {
    ...HTML_DETAIL,
    id: artifact.id,
    kind: 'markdown',
    title: 'Newer candidate.md',
    latestVersion: 3,
    acceptanceTaskId: review.taskId,
    issueId: review.issueId,
    runId: 'first-producer',
    versions: [1, 2, 3].map((version) => ({
      ...HTML_DETAIL.versions[0],
      version,
      createdAt: '2025-01-0' + version + 'T12:00:00Z',
    })),
  }
  const state = { isPending: false, isLoading: false, refetch: vi.fn() }

  it('offers a PR report outside the thread list only while the current review matches', () => {
    const item: InboxItem = {
      id: review.issueId,
      type: 'task',
      title: 'Review changes',
      source: 'agent',
      runId: 'reviewer',
      factoryTaskId: review.taskId,
      factoryRevision: 2,
      factoryStage: 'handoff',
      attentionKind: 'pr_review',
      reason: 'review',
      snoozedUntil: null,
      actions: ['open'],
    }
    const flow: FactoryFlowData = {
      version: 2,
      id: review.taskId,
      issueId: review.issueId,
      revision: 2,
      stage: 'handoff',
      stages: ['triage', 'handoff'],
      needsYou: { kind: 'pr_review', since: HTML_ARTIFACT.updatedAt },
      workStatus: 'needs_you',
      pullRequest: { url: 'https://github.com/example/repo/pull/31', state: 'open' },
      review: {
        currentCandidateReviewed: true,
        verdict: 'passed',
        candidateId: review.candidateId,
        summary: null,
      },
      acceptance: {
        artifactId: artifact.id,
        runId: review.runId,
        candidateId: review.candidateId,
        version: review.version,
        counts: {},
        media: [],
      },
    }
    const other = { ...HTML_ARTIFACT, runId: item.runId }
    const listedReport = { ...other, id: artifact.id, acceptanceTaskId: review.taskId }
    const list = (data: FactoryFlowData | null, artifacts: ArtifactListItem[]) =>
      inboxReviewArtifacts(artifacts, item, data, null, 'Acceptance report')
    expect(list(flow, [other])).toEqual([artifact, other])
    expect(list(flow, [other, listedReport])).toEqual([artifact, other])
    const mismatch = { ...flow, review: { ...flow.review!, candidateId: 'previous' } }
    expect(list(mismatch, [other, listedReport])).toEqual([other])
    expect(list(null, [other, listedReport])).toEqual([other])
    expect(list({ ...flow, pullRequest: null }, [other, listedReport])).toEqual([other])
  })

  it('shows the reviewed version and its own date after a repair, even if a newer version exists', () => {
    queryStates.set('artifact', { ...state, data: detail })
    queryStates.set('artifactText', { ...state, data: 'Reviewed content' })
    const tree = InlineArtifactViewer({ scope: 'ws-1', artifact })
    expect(reads.get('artifactText')).toMatchObject({
      queryKey: ['ws-1', 'artifactText', 'report', 2],
      enabled: true,
    })
    expect(collectText(tree)).toContain(
      'Acceptance reportv2 · ' + formatShortInboxDate(detail.versions[1].createdAt, 'en'),
    )
    expect(collectText(tree)).toContain('Reviewed content')
    expect(collectText(tree)).not.toContain('Newer candidate')
  })

  it('uses the reviewed version for HTML frame and download URLs too', () => {
    queryStates.set('artifact', { ...state, data: { ...detail, kind: 'html' } })
    const tree = InlineArtifactViewer({ scope: 'ws-1', artifact })
    const frames: ElementNode[] = []
    expandAndWalk(tree, (el) => {
      if (el.type === ArtifactHtmlPreview) frames.push(el)
    })
    expect(frames).toHaveLength(1)
    expect(frames[0].props).toMatchObject({
      frameUrl: artifactFrameUrl(artifact.id, review.version),
      downloadUrl: artifactDownloadUrl(artifact.id, review.version),
    })
    expect(reads.get('artifactText')?.enabled).toBe(false)
  })

  it.each([
    ['missing version', { versions: [detail.versions[2]] }],
    ['different artifact', { id: 'foreign' }],
    ['different issue', { issueId: 'foreign' }],
    ['different task', { acceptanceTaskId: 'foreign' }],
    ['unrelated producer', { acceptanceTaskId: null }],
  ] as const)('never substitutes a newer preview for a %s', (_, change) => {
    const retry = vi.fn()
    queryStates.set('artifact', { ...state, data: { ...detail, ...change }, refetch: retry })
    queryStates.set('artifactText', { ...state, data: 'Stale cached text' })
    const tree = InlineArtifactViewer({ scope: 'ws-1', artifact })
    expect(reads.get('artifactText')?.enabled).toBe(false)
    expect(collectText(tree)).toContain('The version for review is unavailable.')
    expect(collectText(tree)).not.toContain('Stale cached text')
    expandAndWalk(tree, (el) => {
      if (el.type === Button && collectText(el) === 'Retry' && typeof el.props?.onClick === 'function')
        el.props.onClick()
    })
    expect(retry).toHaveBeenCalledOnce()
  })

  it('requires the first report version to come from its original producer', () => {
    queryStates.set('artifact', { ...state, data: detail })
    const first = { ...artifact, review: { ...review, version: 1 } }
    const tree = InlineArtifactViewer({ scope: 'ws-1', artifact: first })
    expect(collectText(tree)).toContain('The version for review is unavailable.')
    expect(reads.get('artifactText')?.enabled).toBe(false)
  })
})

describe('Inbox error and loading boundaries (B1 / B2)', () => {
  it.each(['artifact', 'artifactText'])('does not reveal cached %s before access is rechecked', (key) => {
    const detail = key === 'artifact' ? HTML_DETAIL : { ...HTML_DETAIL, kind: 'markdown' }
    const state = { isPending: false, isLoading: false, refetch: vi.fn() }
    queryStates.set('artifact', { ...state, data: detail, isFetchedAfterMount: key !== 'artifact' })
    queryStates.set('artifactText', { ...state, data: 'Old evidence', isFetchedAfterMount: false })
    const tree = InlineArtifactViewer({ scope: 'ws-1', artifact: HTML_ARTIFACT })
    expect(collectText(tree)).toContain('Loading artifact…')
    expect(collectText(tree)).not.toContain('Old evidence')
    expandAndWalk(tree, (el) => expect(el.type).not.toBe(ArtifactHtmlPreview))
  })

  it.each([
    ['artifact', 403],
    ['artifact', 503],
    ['artifactText', 403],
    ['artifactText', 503],
  ] as const)('hides the cached preview on %s error %i and retries the failed read', (key, status) => {
    const detail = key === 'artifact' ? HTML_DETAIL : { ...HTML_DETAIL, kind: 'markdown' }
    const error = new ApiError(status, 'internal', 'req_denied')
    const failed = vi.fn()
    const other = vi.fn()
    const state = { isPending: false, isLoading: false }
    queryStates.set('artifact', {
      ...state,
      data: detail,
      error: key === 'artifact' ? error : null,
      refetch: key === 'artifact' ? failed : other,
    })
    queryStates.set('artifactText', {
      ...state,
      data: 'Old evidence',
      error,
      refetch: key === 'artifactText' ? failed : other,
    })
    const tree = InlineArtifactViewer({ scope: 'ws-1', artifact: HTML_ARTIFACT })
    expect(collectText(tree)).not.toContain('Old evidence')
    expandAndWalk(tree, (el) => {
      expect(el.type).not.toBe(ArtifactHtmlPreview)
      if (el.type === Notice && el.props?.error) {
        expect(el.props.error).toBe(error)
        if (typeof el.props.retry === 'function') el.props.retry()
      }
    })
    expect(failed).toHaveBeenCalledOnce()
    expect(other).not.toHaveBeenCalled()
  })

  it.each([
    ['artifact', 'Artifact not found or inaccessible.'],
    ['artifactText', 'No preview available.'],
  ] as const)('explains a null %s read and retries that read', (key, message) => {
    const retry = vi.fn()
    const state = { isPending: false, isLoading: false, error: null }
    queryStates.set('artifact', {
      ...state,
      data: key === 'artifact' ? null : { ...HTML_DETAIL, kind: 'markdown' },
      refetch: key === 'artifact' ? retry : vi.fn(),
    })
    queryStates.set('artifactText', {
      ...state,
      data: null,
      refetch: key === 'artifactText' ? retry : vi.fn(),
    })
    const tree = InlineArtifactViewer({ scope: 'ws-1', artifact: HTML_ARTIFACT })
    expect(collectText(tree)).toContain(message)
    expandAndWalk(tree, (el) => {
      if (el.type === Button && collectText(el) === 'Retry' && typeof el.props?.onClick === 'function')
        el.props.onClick()
    })
    expect(retry).toHaveBeenCalledOnce()
  })

  it('B1: omits Loading artifact on HTML artifacts when disabled textQuery stays isPending=true, isLoading=false', () => {
    queryStates.set('artifact', {
      data: HTML_DETAIL,
      error: null,
      isPending: false,
      isLoading: false,
      refetch: vi.fn(),
    })
    const tree = InlineArtifactViewer({ scope: 'ws-1', artifact: HTML_ARTIFACT })
    const text = collectText(tree)
    expect(text).not.toContain('Loading artifact…')
    expect(text).toContain('report.html')
  })

  it('B1: omits Loading artifact and surfaces Notice when getArtifact fails', () => {
    const err = new ApiError(503, 'internal', undefined, 'req_art_503')
    queryStates.set('artifact', {
      data: undefined,
      error: err,
      isPending: false,
      isLoading: false,
      refetch: vi.fn(),
    })
    const tree = InlineArtifactViewer({ scope: 'ws-1', artifact: HTML_ARTIFACT })
    expect(collectText(tree)).not.toContain('Loading artifact…')
    const noticeErrors: unknown[] = []
    expandAndWalk(tree, (el) => {
      if (el.type === Notice && el.props?.error) noticeErrors.push(el.props.error)
    })
    expect(noticeErrors).toEqual([err])
  })

  it('renders inline CSV previews as keyboard-focusable regions with horizontal scroll cue', () => {
    const csvArtifact: ArtifactListItem = {
      ...HTML_ARTIFACT,
      id: 'art-csv-1',
      kind: 'markdown',
      title: 'load-test-results.csv',
    }
    queryStates.set('artifact', {
      data: { ...HTML_DETAIL, id: csvArtifact.id, kind: 'markdown', title: csvArtifact.title },
      error: null,
      isPending: false,
      isLoading: false,
      refetch: vi.fn(),
    })
    queryStates.set('artifactText', {
      data: 'Scenario,Region,Throughput (req/s),P99 (ms)\nBurst,us-east-1,13950,18\n',
      error: null,
      isPending: false,
      isLoading: false,
      refetch: vi.fn(),
    })
    const tree = InlineArtifactViewer({ scope: 'ws-1', artifact: csvArtifact })
    const regions: ElementNode[] = []
    const walk = (node: unknown) => {
      if (!node || typeof node !== 'object') return
      if (Array.isArray(node)) {
        for (const child of node) walk(child)
        return
      }
      const el = node as ElementNode
      if (el.props?.['data-slot'] === 'inbox-csv-preview') regions.push(el)
      if (typeof el.type === 'function' && ['ArtifactCsvTable', 'TableViewport'].includes(el.type.name)) {
        walk((el.type as (props: Record<string, unknown>) => unknown)(el.props ?? {}))
        return
      }
      if (el.props?.children !== undefined) walk(el.props.children)
    }
    walk(tree)
    expect(regions).toHaveLength(1)
    expect(regions[0].props?.tabIndex).toBe(0)
    expect(regions[0].props?.role).toBe('region')
    expect(regions[0].props?.['aria-label']).toBe('load-test-results.csv')
    expect(String(regions[0].props?.className)).toContain('capy-scroll-x')
  })

  it('B2: surfaces questionsError once on non-question open/done items and once on factory question items', () => {
    const specItem: InboxItem = {
      id: '00000000-0000-4000-8000-000000000081',
      type: 'task',
      title: 'Architecture plan ready',
      source: 'factory',
      runId: '00000000-0000-4000-8000-000000000011',
      threadId: '00000000-0000-4000-8000-000000000012',
      factoryTaskId: '00000000-0000-4000-8000-000000000081',
      factoryRevision: 3,
      factoryStage: 'spec',
      needsYouKind: 'spec_review',
      occurredAt: '2026-12-28T10:00:00Z',
      reason: 'review',
      snoozedUntil: null,
      actions: ['open', 'snooze', 'dismiss'],
    }
    const specErr = new ApiError(503, 'internal', undefined, 'req_q_spec_503')
    const collectNotices = (tree: unknown) => {
      const errors: unknown[] = []
      expandAndWalk(tree, (el) => {
        if (el.type === Notice && el.props?.error) errors.push(el.props.error)
      })
      return errors
    }

    expect(collectNotices(InboxDetailPane(baseDetailProps(specItem, { questionsError: specErr })))).toEqual([
      specErr,
    ])

    const doneErr = new ApiError(503, 'internal', undefined, 'req_q_done_503')
    expect(
      collectNotices(
        InboxDetailPane(
          baseDetailProps(
            {
              ...specItem,
              completion: {
                id: '00000000-0000-4000-8000-000000000088',
                at: '2026-12-28T09:00:00Z',
                action: 'dismissed',
                runId: null,
              },
              actions: ['open', 'reopen'],
            },
            { tab: 'done', questionsError: doneErr },
          ),
        ),
      ),
    ).toEqual([doneErr])

    const questionItem: InboxItem = {
      ...specItem,
      factoryStage: 'implement',
      needsYouKind: 'question',
      reason: 'needsReply',
      actions: ['open', 'reply'],
    }
    const qErr = new ApiError(503, 'internal', undefined, 'req_q_once_503')
    expect(collectNotices(InboxDetailPane(baseDetailProps(questionItem, { questionsError: qErr })))).toEqual([
      qErr,
    ])
  })

  it('B2: surfaces closed-panel threadError in InboxDetailPane', () => {
    const item: InboxItem = {
      id: '00000000-0000-4000-8000-000000000084',
      type: 'conversation',
      title: 'Quota paused worker',
      source: 'agent',
      runId: '00000000-0000-4000-8000-000000000011',
      threadId: '00000000-0000-4000-8000-000000000012',
      needsYouKind: 'blocked',
      reason: 'quota',
      snoozedUntil: null,
      actions: ['open'],
    }
    const threadErr = new ApiError(503, 'internal', undefined, 'req_thread_closed_503')
    const errors: unknown[] = []
    expandAndWalk(
      InboxDetailPane(baseDetailProps(item, { showPanelToggle: true, threadError: threadErr })),
      (el) => {
        if (el.type === Notice && el.props?.error) errors.push(el.props.error)
      },
    )
    expect(errors).toEqual([threadErr])
  })
})

it('offers setup only for current actionable blockers and keeps quota decisions in the thread', () => {
  const item: InboxItem = {
    id: 'blocked',
    type: 'conversation',
    title: 'Review',
    source: 'agent',
    runId: null,
    snoozedUntil: null,
    actions: ['open'],
    attentionKind: 'blocked',
    reason: 'subscription',
  }
  expect(inboxRecovery(item)).toBe('models')
  expect(inboxRecovery({ ...item, reason: 'api_key', attentionKind: 'failed' })).toBe('models')
  expect(inboxRecovery({ ...item, reason: 'access_denied' })).toBe('access_denied')
  expect(inboxRecovery({ ...item, reason: 'quota' })).toBeUndefined()
  expect(inboxRecovery({ ...item, reason: 'failed' })).toBeUndefined()
  expect(inboxRecovery({ ...item, attentionKind: 'question' })).toBeUndefined()
  expect(inboxRecovery({ ...item, actions: ['dismiss'] })).toBeUndefined()
  expect(
    inboxRecovery({
      ...item,
      completion: { id: 'receipt', action: 'dismissed', at: '2026-12-28T09:00:00Z', runId: null },
    }),
  ).toBeUndefined()
})

describe('Done receipts', () => {
  it.each([
    ['answered', 'Answered'],
    ['approved', 'Approved'],
    ['accepted', 'Accepted'],
    ['merged', 'Merged'],
    ['dismissed', 'Marked done'],
    ['rejected', 'Rejected'],
  ] as const)('uses %s history independently of the current question', (action, label) => {
    const item = {
      type: 'task' as const,
      completion: { action, id: 'receipt', at: '2026-12-29T08:15:00Z', runId: null },
      reason: 'needsReply' as const,
      attentionKind: 'question' as const,
    }
    expect(inboxCompletionLabel(item)).toBe(label)
    expect(resolveInboxAttentionKind(item)).toBe(action === 'answered' ? 'answered_question' : null)
  })
})
