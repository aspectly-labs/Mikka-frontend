import { describe, expect, it } from 'vitest'
import type {
  FactoryApprovalEvidence,
  FactoryFlowData,
  FactoryPendingQuestion,
  InboxItem,
} from '@mikka/client'
import {
  currentFactoryQuestions,
  projectWarpFactory,
  resolveDeliverableBinding,
  resolveMergeTarget,
  resolveFactoryHandoff,
} from './FactoryProjection'

const taskId = crypto.randomUUID()
const issueId = crypto.randomUUID()
const threadId = crypto.randomUUID()
const candidateId = crypto.randomUUID()
const binding = { taskId, issueId, revision: 7, candidateId, attemptId: crypto.randomUUID() }
const thread = { threadId, issueId, factoryTaskId: taskId, ownedByCurrentUser: true }
const row: InboxItem = {
  id: issueId,
  type: 'task',
  title: 'Report',
  source: 'agent',
  runId: null,
  threadId,
  factoryTaskId: taskId,
  factoryRevision: 7,
  factoryStage: 'handoff',
  attentionKind: 'pr_review',
  needsYouKind: 'pr_review',
  reason: 'review',
  snoozedUntil: null,
  actions: ['open', 'dismiss'],
}
const review: FactoryFlowData = {
  version: 2,
  id: taskId,
  issueId,
  threadId,
  revision: 7,
  stage: 'handoff',
  stages: ['triage', 'implement', 'handoff'],
  workStatus: 'needs_you',
  needsYou: { kind: 'pr_review', since: '2026-12-28T15:00:00Z' },
  pullRequest: null,
  acceptance: null,
  review: null,
}
const evidence: FactoryApprovalEvidence = {
  binding,
  evidenceDigest: 'a'.repeat(64),
  evidence: [],
  manifest: {
    candidateId,
    candidate: {
      kind: 'deliverable',
      sha: null,
      repository: 'owner/repo',
      scope: 'workspace',
      environment: 'cloud',
    },
    artifacts: [],
  },
}

function accept(
  flow: FactoryFlowData,
  current: FactoryApprovalEvidence | null,
  source: InboxItem | typeof thread,
) {
  const handoff = resolveFactoryHandoff(flow, source)
  return handoff?.kind === 'pr_review' ? resolveDeliverableBinding(handoff, current) : null
}

describe.each([
  ['Thread', thread],
  ['Inbox', row],
] as const)('%s handoffs', (_, source) => {
  it('requires explicit non-repository evidence even when a report artifact is present', () => {
    const flow = {
      ...review,
      acceptance: { candidateId, runId: 'producer', artifactId: 'result', version: 1, counts: {}, media: [] },
    }
    expect(accept(flow, null, source)).toBeNull()
    for (const kind of [undefined, 'repository', 'report', 'deliverable'] as const) {
      const candidate = {
        ...evidence.manifest.candidate,
        kind,
        sha: kind === 'deliverable' ? null : 'a'.repeat(40),
      }
      const current = { ...evidence, manifest: { ...evidence.manifest, candidate } }
      const expected = kind === 'deliverable' || kind === 'report' ? binding : null
      expect(accept(flow, current, source)).toEqual(expected)
      expect(accept(review, current, source)).toEqual(expected)
    }
  })

  it('never enables an approval for an unresolved, malformed, closed, merged or open publication', () => {
    const url = 'https://github.com/example/project/pull/81'
    for (const pullRequest of [
      undefined,
      { url, state: 'closed' },
      { url, state: 'merged' },
      { url, state: 'pending' },
      { url: 'https://github.com.example.invalid/project/repo/pull/1', state: 'open' },
      { url: 'http://github.com/example/project/pull/81', state: 'open' },
    ]) {
      expect(resolveFactoryHandoff({ ...review, pullRequest }, source)).toBeNull()
    }
    for (const state of ['open', 'draft']) {
      const flow = { ...review, pullRequest: { url, state } }
      expect(resolveFactoryHandoff(flow, source)).toMatchObject({ pullUrl: url })
      expect(accept(flow, evidence, source)).toBeNull()
    }
  })

  it('matches a published head, its current attempt and its candidate before offering a merge', () => {
    const url = 'https://github.com/owner/repo/pull/81'
    const sha = '3'.repeat(40)
    const approvalTarget = { attemptId: binding.attemptId, candidateId }
    const current = { ...review, approvalTarget, pullRequest: { url, state: 'open' } }
    const decision = resolveFactoryHandoff(current, source)
    if (decision?.kind !== 'pr_review') throw new Error('Expected a pending review')
    const candidate = { ...evidence.manifest.candidate, kind: 'repository' as const, sha }
    const manifest = { ...evidence.manifest, candidate }
    const mergeTarget = { url, sha, status: 'ready' as const }
    const proof = { ...evidence, mergeTarget, manifest }
    expect(resolveMergeTarget(decision, proof)).toEqual({
      binding,
      target: { ...mergeTarget, label: 'owner/repo#81' },
    })
    expect(resolveDeliverableBinding(decision, proof)).toBeNull()
    for (const patch of [
      { headSha: 'd'.repeat(40) },
      { attemptId: crypto.randomUUID() },
      { candidateId: null },
      { draft: true },
      { pullUrl: null },
    ]) {
      expect(resolveMergeTarget({ ...decision, ...patch }, proof)).toBeNull()
    }
    for (const change of [
      { binding: { ...binding, candidateId: crypto.randomUUID() } },
      { mergeTarget: { ...mergeTarget, url: url + '2' } },
      { mergeTarget: { ...mergeTarget, sha: 'd'.repeat(40) } },
      { mergeTarget: undefined },
      { manifest: { ...manifest, candidate: { ...candidate, kind: 'report' as const } } },
      { manifest: { ...manifest, candidate: { ...candidate, repository: 'other/team' } } },
    ]) {
      expect(resolveMergeTarget(decision, { ...proof, ...change })).toBeNull()
    }
  })

  it('binds evidence and current review to the exact task, issue, revision and candidate', () => {
    const changed = crypto.randomUUID()
    for (const patch of [
      { taskId: changed },
      { issueId: changed },
      { revision: 8 },
      { candidateId: changed },
      { candidateId: null },
    ]) {
      expect(accept(review, { ...evidence, binding: { ...binding, ...patch } }, source)).toBeNull()
    }
    const stale = {
      ...review,
      review: {
        verdict: 'passed' as const,
        candidateId: changed,
        currentCandidateReviewed: false,
        summary: null,
      },
    }
    expect(projectWarpFactory(stale).reviewVerdict).toBeUndefined()
    expect(resolveFactoryHandoff(stale, source)?.kind).toBe('pr_review')
    const mismatch = { ...review, review: { ...stale.review, currentCandidateReviewed: true } }
    expect(accept(mismatch, evidence, source)).toBeNull()
    const report = { candidateId, runId: 'producer', artifactId: 'result', version: 1, counts: {}, media: [] }
    expect(accept({ ...mismatch, acceptance: report }, evidence, source)).toBeNull()
    expect(projectWarpFactory({ ...mismatch, acceptance: report }).reviewVerdict).toBeUndefined()
    expect(
      accept({ ...review, review: { ...mismatch.review, candidateId: null } }, evidence, source),
    ).toBeNull()
    const wrongEvidence = {
      artifact: 'test.md',
      kind: 'report' as const,
      runId: crypto.randomUUID(),
      sessionId: 'session',
      candidateId: changed,
      sha: null,
      environment: 'cloud',
      recordedAt: '2026-12-29T10:00:00Z',
    }
    expect(accept(review, { ...evidence, evidence: [wrongEvidence] }, source)).toBeNull()
    const artifact = {
      ...wrongEvidence,
      stage: 'review',
      attemptId: crypto.randomUUID(),
      sourceTime: 'today',
      startedAt: 'today',
      finishedAt: 'today',
      sha256: 'b'.repeat(64),
    }
    expect(
      accept(review, { ...evidence, manifest: { ...evidence.manifest, artifacts: [artifact] } }, source),
    ).toBeNull()

    expect(
      accept({ ...review, acceptance: { ...report, candidateId: changed } }, evidence, source),
    ).toBeNull()
  })

  it('does not revive stale handoffs after reassignment, completion, cancellation, or a new attention reason', () => {
    for (const patch of [
      { id: crypto.randomUUID() },
      { issueId: crypto.randomUUID() },
      { threadId: crypto.randomUUID() },
      { stage: 'completed' },
      { stage: 'cancelled' },
      { stage: 'review' },
      { completion: 'accepted' },
      { needsYou: null },
      { workStatus: 'blocked' },
      { workStatus: 'done' },
    ] satisfies Partial<FactoryFlowData>[]) {
      expect(resolveFactoryHandoff({ ...review, ...patch }, source)).toBeNull()
    }
  })
})

it.each(['different_head', 'unverified_head'] as const)(
  'lets the user inspect a merged PR with %s without approving it',
  (mergeIssue) => {
    const url = 'https://github.com/example/project/pull/81'
    const flow: FactoryFlowData = {
      ...review,
      workStatus: 'blocked',
      needsYou: { kind: 'blocked', since: '2026-12-28T15:00:00Z' },
      pullRequest: { url, state: 'merged', mergeIssue },
    }
    const ui = projectWarpFactory(flow)
    expect(ui.mergeIssue).toEqual({ kind: mergeIssue, url })
    expect(ui.pullUrl).toBeUndefined()
    expect(ui.completion).toBeUndefined()
    expect(resolveFactoryHandoff(flow, thread)).toBeNull()
    expect(resolveFactoryHandoff(flow, row)).toBeNull()
    const unsafe = { ...flow, pullRequest: { ...flow.pullRequest!, url: 'https://example.test/pull/81' } }
    expect(projectWarpFactory(unsafe).mergeIssue?.url).toBeUndefined()
    expect(projectWarpFactory({ ...flow, stage: 'cancelled' }).mergeIssue).toBeUndefined()
  },
)

it('checks Inbox grants and revision separately from Thread ownership', () => {
  for (const update of [
    { actions: [] },
    { actions: ['dismiss'] },
    { factoryRevision: 6 },
    { factoryRevision: null },
    { factoryStage: 'spec' },
    { attentionKind: 'blocked' },
    { attentionKind: null },
    { needsYouKind: null },
    { workStatus: 'done' },
    { workStatus: 'blocked' },
    { workStatus: 'waiting' },
    { needsYouKind: 'question' },
  ] satisfies Partial<InboxItem>[]) {
    expect(resolveFactoryHandoff(review, { ...row, ...update })).toBeNull()
  }
  expect(
    resolveFactoryHandoff(review, { ...row, workStatus: 'waiting', snoozedUntil: '2026-12-29T12:00:00Z' }),
  ).toMatchObject({ kind: 'pr_review' })
  expect(resolveFactoryHandoff(review, { ...thread, ownedByCurrentUser: false })).toBeNull()
  const spec: FactoryFlowData = {
    ...review,
    stage: 'spec',
    needsYou: { kind: 'spec_review', since: 'today' },
  }
  const item: InboxItem = {
    ...row,
    factoryStage: 'spec',
    attentionKind: 'spec_review',
    needsYouKind: 'spec_review',
  }
  expect(resolveFactoryHandoff(spec, item)).toMatchObject({ kind: 'spec_review', taskId, revision: 7 })
  expect(resolveFactoryHandoff(spec, { ...item, actions: ['dismiss'] })).toBeNull()
  expect(resolveFactoryHandoff(spec, { ...item, factoryRevision: 6 })).toBeNull()
})

it('offers only the current readable plan to an authorized Thread or Inbox decision', () => {
  const runId = crypto.randomUUID()
  const specification = {
    runId,
    digest: 'a'.repeat(64),
    previousRevision: {
      feedback: 'Include keyboard navigation.',
      plan: { title: null, summary: 'Search by title.', sections: [], criteria: [] },
    },
    title: 'Keyboard search',
    summary: null,
    sections: [{ heading: 'Query', items: ['Search by title.'] }],
    criteria: [{ heading: 'Selection', items: ['Enter opens the first result.'] }],
  }
  const spec: FactoryFlowData = {
    ...review,
    stage: 'spec',
    stages: ['triage', 'spec'],
    needsYou: { kind: 'spec_review', since: 'today', runId },
    specification,
  }
  const item: InboxItem = {
    ...row,
    factoryStage: 'spec',
    attentionKind: 'spec_review',
    needsYouKind: 'spec_review',
  }
  const summary = { ...specification, title: null, summary: 'Filter results by title.', sections: [] }
  const oversized = { ...specification, digest: null }
  for (const source of [thread, item]) {
    expect(resolveFactoryHandoff(spec, source)).toMatchObject({ kind: 'spec_review', specification })
    expect(resolveFactoryHandoff({ ...spec, specification: oversized }, source)).toMatchObject({
      specification: oversized,
    })
    expect(resolveFactoryHandoff({ ...spec, specification: summary }, source)).toMatchObject({
      specification: summary,
    })
    for (const unavailable of [
      undefined,
      { ...specification, runId: crypto.randomUUID() },
      { ...specification, sections: [] },
      { ...specification, summary: ' ', sections: [{ heading: 'Title only', items: ['\n'] }] },
    ]) {
      expect(resolveFactoryHandoff({ ...spec, specification: unavailable }, source)).toEqual({
        kind: 'spec_review',
        taskId,
        issueId,
        revision: 7,
        specification: undefined,
      })
    }
    for (const patch of [
      { threadId: crypto.randomUUID() },
      { id: crypto.randomUUID() },
      { issueId: crypto.randomUUID() },
      { workStatus: 'working' },
      { stage: 'implement' },
    ] satisfies Partial<FactoryFlowData>[]) {
      expect(resolveFactoryHandoff({ ...spec, ...patch }, source)).toBeNull()
    }
  }
  expect(resolveFactoryHandoff(spec, { ...thread, ownedByCurrentUser: false })).toBeNull()
  expect(resolveFactoryHandoff({ ...review, specification }, thread)).not.toHaveProperty('specification')
})

it('filters the pending feed by the complete question reference before enabling replies', () => {
  const questionId = crypto.randomUUID()
  const runId = crypto.randomUUID()
  const reference = {
    binding,
    questionId,
    questionRevision: 3,
    originRunId: runId,
    originSessionId: 'session',
  }
  const current: FactoryPendingQuestion = {
    questionId,
    runId,
    taskId,
    reference,
    status: 'open',
    type: 'decision',
    header: 'Choose',
    question: 'Which?',
    originalText: 'Which?',
    options: [],
    multiSelect: false,
  }
  const invalid = [
    { ...current, status: 'resolved' as const },
    { ...current, status: 'resuming' as const, recordedAnswer: 'yes' },
    { ...current, questionId: 'other' },
    { ...current, runId: 'other' },
    { ...current, taskId: 'other' },
    ...[{ taskId: 'other' }, { issueId: 'other' }, { revision: 2 }].map((patch) => ({
      ...current,
      reference: { ...reference, binding: { ...binding, ...patch } },
    })),
  ]
  expect(currentFactoryQuestions([...invalid, current], binding)).toEqual([current])
})
