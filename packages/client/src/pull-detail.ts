import {
  array as a,
  boolean,
  enum as en,
  extend,
  int,
  literal as lit,
  minLength,
  nonnegative,
  nullable as nul,
  nullish as nsh,
  object as o,
  optional as opt,
  pipe,
  positive,
  refine,
  regex,
  string,
  transform,
  union,
  type ZodMiniType,
  type infer as Infer,
} from 'zod/mini'
import { readApi, rest } from './transport'
import { fileChanges } from './workspace'

const str = string()
const nonEmpty = string().check(minLength(1))
const bool = boolean()
const boolO = opt(bool)
const posInt = int().check(positive())
const nonNeg = int().check(nonnegative())
const nonNegO = opt(nonNeg)
const strN = nul(str)
const strO = opt(str)
const strNO = nsh(str)
const intN = nul(int())
const sideN = nul(en(['LEFT', 'RIGHT']))
const urlN = nul(
  pipe(
    str,
    transform((v) => (/^https?:\/\/[^\s]+$/i.test(v.trim()) ? v.trim() : null)),
  ),
)
const urlNO = opt(urlN)
const refused = o({ kind: lit('refused'), code: nonEmpty })

export const pullCheck = o({
  name: str,
  state: en(['success', 'failure', 'pending', 'skipped']),
  url: urlN,
  kind: opt(en(['check_run', 'status_context'])),
  id: strNO,
  status: strNO,
  conclusion: strNO,
  title: strNO,
  summary: strNO,
  startedAt: strNO,
  completedAt: strNO,
  appName: strNO,
  appSlug: strNO,
  description: strNO,
})
export type PullCheck = Infer<typeof pullCheck>

export const pullReview = o({
  id: strO,
  databaseId: strNO,
  author: strN,
  authorAvatar: urlNO,
  authorType: strNO,
  state: en(['APPROVED', 'CHANGES_REQUESTED', 'COMMENTED', 'DISMISSED', 'PENDING']),
  submittedAt: strN,
  body: strNO,
  bodyMarkdown: strNO,
  url: urlNO,
})
export type PullReview = Infer<typeof pullReview>

const commentBase = o({
  id: nonEmpty,
  databaseId: strN,
  author: strN,
  authorAvatar: urlN,
  authorType: strN,
  body: str,
  bodyText: str,
  createdAt: strN,
  updatedAt: strN,
  url: urlN,
})

export const pullIssueComment = extend(commentBase, { authorAssociation: strN, isMinimized: bool })
export type PullIssueComment = Infer<typeof pullIssueComment>

export const pullThreadComment = extend(commentBase, { diffHunk: strNO, outdated: bool })
export type PullThreadComment = Infer<typeof pullThreadComment>

export const pullReviewThread = o({
  id: nonEmpty,
  isResolved: bool,
  isOutdated: bool,
  isCollapsed: bool,
  resolvedBy: strN,
  path: strN,
  line: intN,
  originalLine: intN,
  startLine: intN,
  originalStartLine: intN,
  side: sideN,
  startSide: sideN,
  diffHunk: strNO,
  comments: a(pullThreadComment),
  totalComments: nonNeg,
  hasMoreComments: bool,
})
export type PullReviewThread = Infer<typeof pullReviewThread>

export const pullMergeMethod = en(['merge', 'squash', 'rebase'])
export type PullMergeMethod = Infer<typeof pullMergeMethod>

export const pullRepositoryMergeSettings = o({
  mergeCommitAllowed: bool,
  squashMergeAllowed: bool,
  rebaseMergeAllowed: bool,
  autoMergeAllowed: bool,
  deleteBranchOnMerge: bool,
  allowedMethods: a(pullMergeMethod),
  mergeQueueEnabled: bool,
  mergeQueueUrl: urlN,
})
export type PullRepositoryMergeSettings = Infer<typeof pullRepositoryMergeSettings>

const pullUrl = string().check(regex(/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/[1-9]\d*\/?$/))

export const pullDetail = o({
  url: pullUrl,
  state: en(['open', 'draft', 'merged', 'closed']),
  title: strO,
  additions: nonNegO,
  deletions: nonNegO,
  repo: nonEmpty,
  number: posInt,
  author: strN,
  authorAvatar: urlN,
  updatedAt: str,
  createdAt: strN,
  body: strN,
  head: strN,
  base: strN,
  headSha: strN,
  baseSha: strNO,
  checks: nul(en(['SUCCESS', 'PENDING', 'FAILURE', 'ERROR', 'EXPECTED'])),
  mergeState: strN,
  reviewDecision: strN,
  labels: a(str),
  nodeId: strO,
  isDraft: boolO,
  bodyMarkdown: strO,
  changedFiles: nonNeg,
  mergeable: en(['MERGEABLE', 'CONFLICTING', 'UNKNOWN']),
  viewerCanUpdateBranch: boolO,
  isInMergeQueue: boolO,
  isMergeQueueEnabled: boolO,
  mergeSettings: opt(pullRepositoryMergeSettings),
  checkRuns: a(pullCheck),
  moreChecks: bool,
  reviews: a(pullReview),
  reviewsCount: nonNegO,
  moreReviews: boolO,
  issueComments: opt(a(pullIssueComment)),
  issueCommentsCount: nonNegO,
  moreIssueComments: boolO,
  reviewThreads: opt(a(pullReviewThread)),
  reviewThreadsCount: nonNegO,
  moreReviewThreads: boolO,
})
export type PullDetail = Infer<typeof pullDetail>

export type PullMergeInput = {
  repo: string
  number: number
  expectedHeadSha: string
  method?: PullMergeMethod
  confirmFailedChecks?: boolean
}
export const pullMergeResult = union([
  o({ kind: lit('merged'), mergeCommitSha: strN }),
  o({ kind: lit('needs_confirm'), failing: nonNeg }),
  refused,
])
export type PullMergeResult = Infer<typeof pullMergeResult>

export type PullReviewEvent = 'APPROVE' | 'REQUEST_CHANGES' | 'COMMENT'
export type PullReviewInlineComment = {
  path: string
  line: number
  side?: 'LEFT' | 'RIGHT'
  startLine?: number
  startSide?: 'LEFT' | 'RIGHT'
  body: string
}
export type PullReviewInput = {
  repo: string
  number: number
  event?: PullReviewEvent
  body?: string
  expectedHeadSha?: string
  comments?: PullReviewInlineComment[]
}
export const pullReviewResult = union([o({ kind: lit('submitted'), id: intN }), refused])
export type PullReviewResult = Infer<typeof pullReviewResult>

export type PullIssueCommentInput = { repo: string; number: number; body: string }
export const pullIssueCommentResult = union([
  o({ kind: lit('commented'), comment: pullIssueComment }),
  refused,
])
export type PullIssueCommentResult = Infer<typeof pullIssueCommentResult>

export const pullLifecycleAction = en(['mark_ready', 'convert_to_draft', 'close', 'reopen', 'update_branch'])
export type PullLifecycleAction = Infer<typeof pullLifecycleAction>
export type PullLifecycleInput = {
  repo: string
  number: number
  action: PullLifecycleAction
  expectedHeadSha?: string
}
export const pullLifecycleResult = union([
  o({
    kind: lit('updated'),
    action: pullLifecycleAction,
    state: en(['open', 'draft', 'closed']),
    isDraft: bool,
    message: strNO,
  }),
  refused,
])
export type PullLifecycleResult = Infer<typeof pullLifecycleResult>

export type PullThreadReplyInput = { repo: string; number: number; threadId: string; body: string }
export const pullThreadReplyResult = union([
  o({ kind: lit('replied'), threadId: nonEmpty, comment: pullThreadComment }),
  refused,
])
export type PullThreadReplyResult = Infer<typeof pullThreadReplyResult>

export type PullThreadResolveInput = { repo: string; number: number; threadId: string; resolved: boolean }
export const pullThreadResolveResult = union([
  o({ kind: lit('updated'), threadId: nonEmpty, isResolved: bool, resolvedBy: strN }),
  refused,
])
export type PullThreadResolveResult = Infer<typeof pullThreadResolveResult>

const PULLS = 'integrations/github/repositories/pulls/'

async function pullPost<T>(schema: ZodMiniType<T>, path: string, body: unknown, idempotencyKey?: string) {
  const result = await readApi(PULLS + path, { body, idempotencyKey, timeoutMs: 60_000 })
  if ('data' in result) return schema.parse(result.data)
  const { failure, error } = result
  if (
    (error.status === 403 || error.status === 404 || error.status === 409) &&
    (failure?.kind === 'refused' || failure?.kind === 'needs_confirm')
  ) {
    const parsed = schema.safeParse(failure)
    if (parsed.success) return parsed.data
  }
  throw error
}

const revision = o({ ref: nonEmpty, sha: string().check(regex(/^[a-f0-9]{40}$/)) })
const pullFiles = o({
  repository: nonEmpty,
  number: posInt,
  url: pullUrl,
  base: revision,
  head: revision,
  changes: fileChanges,
  moreFiles: bool,
  patchUnavailable: nonNeg,
})

function matchesPull(
  repo: string,
  number: number,
  repository: string,
  result: { number: number; url: string },
) {
  return (
    result.number === number &&
    repository.toLowerCase() === repo.toLowerCase() &&
    result.url.replace(/\/$/, '').toLowerCase() === `https://github.com/${repo.toLowerCase()}/pull/${number}`
  )
}

export const pullDetailApi = {
  pullDetail: (repo: string, number: number, signal?: AbortSignal) =>
    rest(
      pullDetail.check(refine((data) => matchesPull(repo, number, data.repo, data))),
      PULLS + 'detail?' + new URLSearchParams({ repo, number: String(number) }),
      { signal },
    ),
  pullFiles: (repo: string, number: number, signal?: AbortSignal) =>
    rest(
      pullFiles.check(refine((data) => matchesPull(repo, number, data.repository, data))),
      PULLS + 'files?' + new URLSearchParams({ repo, number: String(number) }),
      { signal },
    ),
  commentOnPull: (input: PullIssueCommentInput, idempotencyKey?: string) =>
    pullPost(pullIssueCommentResult, 'comments', input, idempotencyKey),
  reviewPull: (input: PullReviewInput, idempotencyKey?: string) =>
    pullPost(pullReviewResult, 'review', input, idempotencyKey),
  mutatePullLifecycle: (input: PullLifecycleInput, idempotencyKey?: string) =>
    pullPost(pullLifecycleResult, 'lifecycle', input, idempotencyKey),
  mergePull: (input: PullMergeInput, idempotencyKey?: string) =>
    pullPost(pullMergeResult, 'merge', input, idempotencyKey),
  replyPullThread: (input: PullThreadReplyInput, idempotencyKey?: string) =>
    pullPost(pullThreadReplyResult, 'threads/reply', input, idempotencyKey),
  resolvePullThread: (input: PullThreadResolveInput, idempotencyKey?: string) =>
    pullPost(pullThreadResolveResult, 'threads/resolve', input, idempotencyKey),
}
