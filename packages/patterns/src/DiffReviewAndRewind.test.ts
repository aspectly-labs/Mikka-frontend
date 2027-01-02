import { i18n } from '@mikka/i18n'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, type Detail } from '@mikka/client'

type StateEntry = { value: unknown }
const hookState = { cursor: 0, states: [] as StateEntry[], refs: [] as { current: unknown }[] }
function resetHooks() {
  hookState.cursor = 0
  hookState.states = []
  hookState.refs = []
}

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
    useState: <T>(initial: T | (() => T)) => {
      const idx = hookState.cursor++
      if (!(idx in hookState.states)) {
        hookState.states[idx] = { value: typeof initial === 'function' ? (initial as () => T)() : initial }
      }
      const entry = hookState.states[idx]
      const setState = (next: T | ((prev: T) => T)) => {
        entry.value = typeof next === 'function' ? (next as (prev: T) => T)(entry.value as T) : next
      }
      return [entry.value as T, setState] as const
    },
    useRef: <T>(initial: T) => {
      const idx = hookState.cursor++
      if (!(idx in hookState.refs)) hookState.refs[idx] = { current: initial }
      return hookState.refs[idx] as { current: T }
    },
    useEffect: () => {},
  }
})

import { Button, Disclosure, SegmentedControl, Textarea } from '@mikka/ui'
import { changedFileToDiffFile, parseUnifiedDiff } from './diffParsing'
import {
  applyExpandedLines,
  computeUnchangedGapRange,
  expandNonTextMessageKey,
  extractHunkContext,
  filterDiffFiles,
  formatDiffReviewMarkdown,
  type DiffReviewDraftComment,
} from './diffReviewHelpers'
import { DiffReviewBatchBar, InlineDiffCommentEditor } from './DiffReviewBatch'
import { DiffFileRevertModal } from './DiffFileRevertModal'
import { DiffFileContent, DiffViewPresentation } from './DiffViewer'
import { MessageActions } from './MessageActions'
import { MessageRenderer } from './MessageRenderer'
import {
  resolveTurnBranchTarget,
  resolveTurnCheckpointTarget,
  resolveTurnForkTarget,
} from './threadTurnTargets'

const RUN_ID = '11111111-1111-4111-8111-111111111111'
const TURN_RUN_ID = '22222222-2222-4222-8222-222222222222'
const REPO_ID = '33333333-3333-4333-8333-333333333333'
const WORKSPACE_ID = '44444444-4444-4444-8444-444444444444'
const MSG_ID = '55555555-5555-4555-8555-555555555555'

const SAMPLE_DIFF = [
  'diff --git a/src/timeout.ts b/src/timeout.ts',
  '--- a/src/timeout.ts',
  '+++ b/src/timeout.ts',
  '@@ -10,4 +10,5 @@ export function createTimeout() {',
  ' const retries = 3',
  '-const timeout = 5000',
  '+const timeout = 30000',
  '+const jitter = 250',
  ' return { retries, timeout }',
].join('\n')

type ElementNode = { type: unknown; props?: Record<string, unknown> }

function walkTree(node: unknown, visit: (el: ElementNode) => void) {
  if (!node || typeof node !== 'object') return
  if (Array.isArray(node)) {
    for (const child of node) walkTree(child, visit)
    return
  }
  const el = node as ElementNode
  if (el.type === Disclosure) {
    visit(el)
    if (el.props?.trigger !== undefined) walkTree(el.props.trigger, visit)
    if (el.props?.children !== undefined) walkTree(el.props.children, visit)
    return
  }
  if (el.type === SegmentedControl || el.type === Textarea) {
    visit(el)
    return
  }
  if (el.type === Button || el.props?.['data-slot'] === 'button') {
    visit(el)
    if (el.props?.children !== undefined) walkTree(el.props.children, visit)
    return
  }
  if (typeof el.type === 'function') {
    walkTree((el.type as (props: Record<string, unknown>) => unknown)(el.props ?? {}), visit)
    return
  }
  if (typeof el.type === 'string') {
    visit(el)
    if (el.props?.children !== undefined) walkTree(el.props.children, visit)
    return
  }
  if (typeof el.type === 'symbol' && el.props?.children !== undefined) {
    walkTree(el.props.children, visit)
  }
}

function collectText(node: unknown): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (!node || typeof node !== 'object') return ''
  if (Array.isArray(node)) return node.map(collectText).join('')
  const el = node as ElementNode
  if (el.type === Disclosure) return collectText(el.props?.trigger) + collectText(el.props?.children)
  if (el.type === SegmentedControl || el.type === Textarea) return ''
  if (el.type === Button) return collectText(el.props?.children)
  if (typeof el.type === 'function')
    return collectText((el.type as (props: Record<string, unknown>) => unknown)(el.props ?? {}))
  return collectText(el.props?.children)
}

beforeEach(async () => {
  resetHooks()
  await i18n.changeLanguage('en')
})

afterAll(async () => {
  await i18n.changeLanguage('en')
})

const revert = vi.hoisted(() => ({ patch: null as string | null, error: null as ApiError | null }))
vi.mock('@tanstack/react-query', async (original) => ({
  ...(await original<typeof import('@tanstack/react-query')>()),
  useQuery: () => ({
    data: {
      file: { path: 'src/app.ts', status: 'modified' },
      before: { mode: '100644' },
      after: { exists: true, mode: '100644' },
      patch: revert.patch,
      additions: 1,
      deletions: 1,
      undoAvailable: true,
    },
  }),
  useMutation: () => ({ isPending: false, error: revert.error }),
}))

describe('working file revert', () => {
  function renderPreview(patch: string | null, error: ApiError | null = null) {
    revert.error = error
    revert.patch = patch
    const modal = DiffFileRevertModal({
      target: {
        runId: RUN_ID,
        repoId: REPO_ID,
        workspaceId: WORKSPACE_ID,
        snapshotId: MSG_ID,
        path: 'src/app.ts',
      },
      onClose: vi.fn(),
      onApplied: vi.fn(),
      onRefresh: vi.fn(),
    })
    let disabled: unknown
    walkTree(modal.props.children, (el) => {
      if (el.type === Button && el.props?.variant === 'destructive') disabled = el.props.disabled
    })
    return { text: collectText(modal.props.children), disabled }
  }

  it('shows the actual edit that will be removed even when the checkpoint has identical counts', () => {
    const patch =
      'diff --git a/src/app.ts b/src/app.ts\n--- a/src/app.ts\n+++ b/src/app.ts\n@@ -1,1 +1,1 @@\n-manual edit\n+original\n'
    const preview = renderPreview(patch)
    expect(preview.text).toContain('-manual edit')
    expect(preview.text).toContain('+original')
    expect(preview.disabled).toBe(false)
  })

  it.each(['workspace_version_conflict', 'workspace_git_operation_expired'])(
    'blocks an old preview after %s',
    (code) => {
      expect(renderPreview(SAMPLE_DIFF, new ApiError(409, code, '')).disabled).toBe(true)
    },
  )

  it('blocks a metadata-only preview', () => {
    expect(renderPreview(null).disabled).toBe(true)
  })
})

describe('diffParsing review formatting, file filtering, and unchanged context expansion', () => {
  it('filters files case-insensitively across both path and previousPath', () => {
    const files = [
      { path: 'packages/client/src/thread.ts', additions: 1, deletions: 0, hunks: [] },
      {
        path: 'packages/patterns/src/DiffViewer.tsx',
        previousPath: 'packages/patterns/src/LegacyDiff.tsx',
        additions: 2,
        deletions: 1,
        hunks: [],
      },
    ]
    expect(filterDiffFiles(files, '')).toHaveLength(2)
    expect(filterDiffFiles(files, 'THREAD')).toHaveLength(1)
    expect(filterDiffFiles(files, 'legacydiff')).toHaveLength(1)
    expect(filterDiffFiles(files, 'nonexistent')).toHaveLength(0)
  })

  it('extracts bounded hunk context around added, removed, and context lines', () => {
    const [file] = parseUnifiedDiff(SAMPLE_DIFF)
    const snippet = extractHunkContext(file.hunks[0], 2, 1)
    expect(snippet).toEqual(['- const timeout = 5000', '+ const timeout = 30000', '+ const jitter = 250'])
    expect(extractHunkContext(file.hunks[0], -1)).toEqual([])
    expect(extractHunkContext(file.hunks[0], 99)).toEqual([])
  })

  it('computes exact unchanged gap ranges and splices fetched context lines cleanly', () => {
    const file = changedFileToDiffFile({
      path: 'src/config.ts',
      previousPath: null,
      status: 'modified',
      binary: false,
      additions: 1,
      deletions: 0,
      blocks: [
        { kind: 'unchanged', count: 50 },
        { kind: 'line', line: { kind: 'context', old: 51, new: 51, text: 'export const a = 1' } },
        { kind: 'line', line: { kind: 'added', old: null, new: 52, text: 'export const b = 2' } },
        { kind: 'unchanged', count: 6 },
      ],
    })

    const beforeGap = computeUnchangedGapRange(file, 0, 'before')
    expect(beforeGap).toEqual({
      hunkIndex: 0,
      edge: 'before',
      count: 50,
      startLine: 31,
      endLine: 50,
      oldStartLine: 31,
    })

    const expandedBefore = applyExpandedLines(
      file,
      beforeGap!,
      Array.from({ length: 20 }, (_, i) => `line ${31 + i}`),
    )
    expect(expandedBefore.hunks[0].unchangedBefore).toBe(30)
    expect(expandedBefore.hunks[0].lines[0]).toEqual({
      kind: 'context',
      text: 'line 31',
      oldLine: 31,
      newLine: 31,
    })

    const afterGap = computeUnchangedGapRange(expandedBefore, 0, 'after')
    expect(afterGap).toEqual({
      hunkIndex: 0,
      edge: 'after',
      count: 6,
      startLine: 53,
      endLine: 58,
      oldStartLine: 52,
    })
    const expandedAfter = applyExpandedLines(
      expandedBefore,
      afterGap!,
      Array.from({ length: 6 }, (_, i) => `tail ${53 + i}`),
    )
    expect(expandedAfter.hunks[0].unchangedAfter).toBeUndefined()
    expect(expandedAfter.hunks[0].lines.at(-1)).toEqual({
      kind: 'context',
      text: 'tail 58',
      oldLine: 57,
      newLine: 58,
    })

    expect(computeUnchangedGapRange({ ...file, binary: true }, 0, 'before')).toBeNull()
    expect(computeUnchangedGapRange({ ...file, status: 'deleted' }, 0, 'before')).toBeNull()

    // Reaching EOF with fewer returned lines than estimated clears unchangedAfter to prevent HTTP 400 loop
    const tailGap = computeUnchangedGapRange(expandedBefore, 0, 'after')
    const atEof = applyExpandedLines(expandedBefore, tailGap!, ['tail 53', 'tail 54'], {
      endLine: 54,
      totalLines: 54,
    })
    expect(atEof.hunks[0].unchangedAfter).toBeUndefined()

    // Non-text file responses map to explicit localized user notices instead of silent no-ops
    expect(expandNonTextMessageKey('binary')).toEqual({
      ns: 'inspector',
      key: 'No line diff for binary files',
    })
    expect(expandNonTextMessageKey('too_large')).toEqual({
      ns: 'threads',
      key: 'These changes are too large to preview.',
    })
    expect(expandNonTextMessageKey('unsupported')).toEqual({
      ns: 'common',
      key: 'This action is unavailable in the current stage. Refresh to confirm.',
    })
  })

  it('formats structured markdown review feedback with file paths, lines, fenced hunks, and length cap', () => {
    const comments: DiffReviewDraftComment[] = [
      {
        id: '1',
        path: 'src/timeout.ts',
        side: 'new',
        line: 12,
        kind: 'add',
        codeLine: 'const jitter = 250',
        hunkContext: ['+ const timeout = 30000', '+ const jitter = 250'],
        body: 'Make jitter configurable.',
      },
      {
        id: '2',
        path: 'src/timeout.ts',
        side: 'old',
        line: 11,
        kind: 'remove',
        codeLine: 'const timeout = 5000',
        hunkContext: ['- const timeout = 5000'],
        body: 'Verify old default is documented.',
      },
      {
        id: '3',
        path: 'src/docs.md',
        side: 'new',
        line: 4,
        kind: 'context',
        codeLine: '```ts',
        hunkContext: ['  ```ts'],
        body: 'Avoid nested fence breakage.',
      },
    ]

    const md = formatDiffReviewMarkdown(comments, 'Re-run unit tests after editing.')
    expect(md).toContain('Code review feedback (3 comments):')
    expect(md).toContain('### `src/timeout.ts`')
    expect(md.indexOf('Line 11 (original)')).toBeLessThan(md.indexOf('Line 12 (new)'))
    expect(md).toContain('Make jitter configurable.')
    expect(md).toContain('````')
    expect(md).toContain('### Additional note\nRe-run unit tests after editing.')

    const bounded = formatDiffReviewMarkdown(comments, '', 140)
    expect(bounded.length).toBeLessThanOrEqual(140)
    expect(bounded.endsWith('…')).toBe(true)
  })
})

describe('DiffViewer interactive line context, expand divider, and review batch UI', () => {
  it('passes DiffLine + DiffHunk context to LineReview on add/remove/context lines in unified and split views', () => {
    const [file] = parseUnifiedDiff(SAMPLE_DIFF)
    for (const layout of ['unified', 'split'] as const) {
      const seen: Array<{ line: number; side: string; kind?: string; text?: string }> = []
      const tree = DiffFileContent({
        file,
        layout,
        review: (line, side, label, context) => {
          seen.push({ line, side, kind: context?.line.kind, text: context?.line.text })
          return { trigger: label, inline: null }
        },
      })
      walkTree(tree, () => {})
      expect(seen.some((entry) => entry.kind === 'context' && entry.line === 10)).toBe(true)
      expect(seen.some((entry) => entry.kind === 'remove' && entry.side === 'old' && entry.line === 11)).toBe(
        true,
      )
      expect(seen.some((entry) => entry.kind === 'add' && entry.side === 'new' && entry.line === 11)).toBe(
        true,
      )
    }
  })

  it('renders an interactive expand button only when onExpandUnchanged is provided and keeps fileActions out of Disclosure triggers', () => {
    const file = changedFileToDiffFile({
      path: 'src/app.ts',
      previousPath: null,
      status: 'modified',
      binary: false,
      additions: 1,
      deletions: 0,
      blocks: [
        { kind: 'unchanged', count: 10 },
        { kind: 'line', line: { kind: 'added', old: null, new: 11, text: 'export const ok = true' } },
      ],
    })
    const onExpand = vi.fn()
    const tree = DiffViewPresentation({
      files: [file],
      layout: 'unified',
      fileCommentCount: () => 2,
      renderFileContent: (item) =>
        DiffFileContent({
          file: item,
          layout: 'unified',
          onExpandUnchanged: onExpand,
          fileActions: Button({ variant: 'ghost', children: 'Revert file' }),
        }),
    })
    const elements: ElementNode[] = []
    walkTree(tree, (el) => elements.push(el))

    expect(elements.some((el) => el.props?.['data-slot'] === 'diff-file-comment-count')).toBe(true)

    const expandBtn = elements.find(
      (el) => el.type === Button && String(el.props?.['aria-label'] ?? '').includes('Expand 10 unchanged'),
    )
    expect(expandBtn).toBeDefined()
    ;(expandBtn?.props?.onClick as (() => void) | undefined)?.()
    expect(onExpand).toHaveBeenCalledWith(0, 'before')

    const disclosure = elements.find((el) => el.type === Disclosure)
    const triggerNodes: ElementNode[] = []
    walkTree(disclosure?.props?.trigger, (el) => triggerNodes.push(el))
    expect(triggerNodes.some((el) => el.type === Button)).toBe(false)
  })

  it('guards InlineDiffCommentEditor Cmd+Enter against IME composition and handles Escape cancel', () => {
    const onSave = vi.fn()
    const onCancel = vi.fn()
    const tree = InlineDiffCommentEditor({
      anchor: {
        path: 'src/timeout.ts',
        side: 'new',
        line: 11,
        kind: 'add',
        codeLine: 'const timeout = 30000',
        hunkContext: [],
      },
      initialBody: 'Use named constant',
      busy: false,
      onSave,
      onCancel,
    })
    const elements: ElementNode[] = []
    walkTree(tree, (el) => elements.push(el))
    const textarea = elements.find((el) => el.type === Textarea)
    const onKeyDown = textarea?.props?.onKeyDown as ((e: Record<string, unknown>) => void) | undefined
    expect(onKeyDown).toBeDefined()

    // IME composition active -> must NOT save
    onKeyDown?.({
      key: 'Enter',
      metaKey: true,
      ctrlKey: false,
      keyCode: 229,
      nativeEvent: { isComposing: true },
      preventDefault: vi.fn(),
    })
    expect(onSave).not.toHaveBeenCalled()

    // Clean Cmd+Enter -> saves trimmed body
    onKeyDown?.({
      key: 'Enter',
      metaKey: true,
      ctrlKey: false,
      keyCode: 13,
      nativeEvent: { isComposing: false },
      preventDefault: vi.fn(),
    })
    expect(onSave).toHaveBeenCalledWith('Use named constant')

    // Escape -> cancels editor
    onKeyDown?.({ key: 'Escape', stopPropagation: vi.fn() })
    expect(onCancel).toHaveBeenCalledTimes(1)
  })

  it('renders DiffReviewBatchBar count badge and disables Send when offline or reply unavailable', () => {
    const comment: DiffReviewDraftComment = {
      id: 'c1',
      path: 'src/timeout.ts',
      side: 'new',
      line: 11,
      kind: 'add',
      codeLine: 'const timeout = 30000',
      hunkContext: [],
      body: 'Extract constant',
    }
    const onSend = vi.fn()
    const tree = DiffReviewBatchBar({
      draft: { comments: [comment], note: '' },
      busy: false,
      online: true,
      canReply: true,
      sendError: null,
      sent: false,
      onNoteChange: vi.fn(),
      onEditComment: vi.fn(),
      onDeleteComment: vi.fn(),
      onClear: vi.fn(),
      onSend,
    })
    expect(collectText(tree)).toContain('1 comment')
    const elements: ElementNode[] = []
    walkTree(tree, (el) => elements.push(el))
    const sendBtn = elements.find((el) => el.type === Button && el.props?.variant === 'primary')
    expect(sendBtn?.props?.disabled).toBe(false)
    ;(sendBtn?.props?.onClick as (() => void) | undefined)?.()
    expect(onSend).toHaveBeenCalledTimes(1)

    resetHooks()
    const offlineTree = DiffReviewBatchBar({
      draft: { comments: [comment], note: '' },
      busy: false,
      online: false,
      canReply: true,
      sendError: null,
      sent: false,
      onNoteChange: vi.fn(),
      onEditComment: vi.fn(),
      onDeleteComment: vi.fn(),
      onClear: vi.fn(),
      onSend: vi.fn(),
    })
    const offlineEls: ElementNode[] = []
    walkTree(offlineTree, (el) => offlineEls.push(el))
    const offlineSend = offlineEls.find((el) => el.type === Button && el.props?.variant === 'primary')
    expect(offlineSend?.props?.disabled).toBe(true)
  })
})

describe('Thread turn quote & checkpoint restore targets and message action controls', () => {
  const ownedThread: Pick<Detail['thread'], 'ownedByCurrentUser' | 'latestRunId' | 'threadId'> = {
    ownedByCurrentUser: true,
    latestRunId: RUN_ID,
    threadId: RUN_ID,
  }
  const repo = { repoId: REPO_ID, workspaceId: WORKSPACE_ID }

  it('quotes only a persisted owner message, using its original source', () => {
    const item = { id: MSG_ID, quoteSourceRunId: TURN_RUN_ID, text: 'Use a simpler retry loop' }
    expect(resolveTurnForkTarget(item, ownedThread)).toEqual({
      runId: TURN_RUN_ID,
      messageId: MSG_ID,
      excerpt: item.text,
    })
    expect(resolveTurnForkTarget(item, { ownedByCurrentUser: false })).toBeNull()
    expect(resolveTurnForkTarget({ ...item, id: '' }, ownedThread)).toBeNull()
    expect(resolveTurnForkTarget({ ...item, text: '  ' }, ownedThread)).toBeNull()
    expect(resolveTurnForkTarget({ id: RUN_ID, text: 'Initial prompt' }, ownedThread)).toBeNull()
    expect(resolveTurnForkTarget({ id: TURN_RUN_ID + ':0', text: 'Reply' }, ownedThread)).toBeNull()
  })

  it('branches only from owned, settled, non-empty items with a valid branchAnchor', () => {
    const anchor = { kind: 'foreman_turn' as const, attemptId: MSG_ID }
    expect(
      resolveTurnBranchTarget({ text: '  Compare   architectures  ', branchAnchor: anchor }, ownedThread),
    ).toEqual({
      threadId: RUN_ID,
      anchor,
      excerpt: 'Compare architectures',
    })
    expect(
      resolveTurnBranchTarget({ text: 'Long ' + 'x'.repeat(150), branchAnchor: anchor }, ownedThread)
        ?.excerpt,
    ).toHaveLength(140)
    expect(
      resolveTurnBranchTarget(
        { text: 'Owned text', branchAnchor: anchor },
        { ownedByCurrentUser: false, threadId: RUN_ID },
      ),
    ).toBeNull()
    expect(
      resolveTurnBranchTarget({ text: 'Pending text', branchAnchor: anchor, pending: true }, ownedThread),
    ).toBeNull()
    expect(resolveTurnBranchTarget({ text: '   ', branchAnchor: anchor }, ownedThread)).toBeNull()
    expect(resolveTurnBranchTarget({ text: 'No anchor' }, ownedThread)).toBeNull()
  })

  it('exposes checkpoint restore only when owned, live repo is online, and turn/run has checkpoint evidence', () => {
    expect(
      resolveTurnCheckpointTarget(
        {
          from: 'coordinator',
          delivery: {
            turnRunId: TURN_RUN_ID,
            state: 'ready',
            fileCount: 1,
            files: ['src/app.ts'],
            additions: 1,
            deletions: 0,
          },
        },
        ownedThread,
        repo,
        false,
      ),
    ).toEqual({
      runId: TURN_RUN_ID,
      repoId: REPO_ID,
      workspaceId: WORKSPACE_ID,
    })

    expect(resolveTurnCheckpointTarget({ from: 'coordinator' }, ownedThread, repo, true)).toEqual({
      runId: RUN_ID,
      repoId: REPO_ID,
      workspaceId: WORKSPACE_ID,
    })

    expect(resolveTurnCheckpointTarget({ from: 'coordinator' }, ownedThread, null, true)).toBeNull()
    expect(resolveTurnCheckpointTarget({ from: 'coordinator' }, ownedThread, repo, false)).toBeNull()
    expect(resolveTurnCheckpointTarget({ from: 'person' }, ownedThread, repo, true)).toBeNull()
  })

  it('renders Branch from here, Quote in new thread, and Restore checkpoint buttons in MessageActions and user/assistant turns', () => {
    const onFork = vi.fn()
    const onBranch = vi.fn()
    const onRestore = vi.fn()
    const actionsTree = MessageActions({
      text: 'Reply text',
      onFork,
      onBranch,
      onRestoreCheckpoint: onRestore,
    })
    const actionEls: ElementNode[] = []
    walkTree(actionsTree, (el) => actionEls.push(el))
    const branchBtn = actionEls.find(
      (el) => el.type === Button && el.props?.['aria-label'] === 'Branch from here',
    )
    const forkBtn = actionEls.find(
      (el) => el.type === Button && el.props?.['aria-label'] === 'Quote in new thread',
    )
    const restoreBtn = actionEls.find(
      (el) => el.type === Button && el.props?.['aria-label'] === 'Restore checkpoint',
    )
    expect(branchBtn).toBeDefined()
    expect(forkBtn).toBeDefined()
    expect(restoreBtn).toBeDefined()
    ;(branchBtn?.props?.onClick as (() => void) | undefined)?.()
    ;(forkBtn?.props?.onClick as (() => void) | undefined)?.()
    ;(restoreBtn?.props?.onClick as (() => void) | undefined)?.()
    expect(onBranch).toHaveBeenCalledTimes(1)
    expect(onFork).toHaveBeenCalledTimes(1)
    expect(onRestore).toHaveBeenCalledTimes(1)

    resetHooks()
    const userMsgTree = MessageRenderer({
      name: 'Mikka',
      item: { id: MSG_ID, from: 'person', text: 'Try refactor', tools: [] },
      onBranch,
    })
    const userEls: ElementNode[] = []
    walkTree(userMsgTree, (el) => userEls.push(el))
    expect(userEls.some((el) => el.props?.['data-slot'] === 'person-message-actions')).toBe(true)
  })
})

describe('Diff review and rewind i18n contract (en + zh-CN)', () => {
  it('provides clean singular/plural and localized strings without banned terms', async () => {
    await i18n.changeLanguage('en')
    expect(i18n.t('{{count, number}} comments', { ns: 'inspector', count: 1 })).toBe('1 comment')
    expect(i18n.t('{{count, number}} comments', { ns: 'inspector', count: 3 })).toBe('3 comments')
    expect(i18n.t('Expand {{count, number}} unchanged lines', { ns: 'inspector', count: 1 })).toBe(
      'Expand 1 unchanged line',
    )
    expect(i18n.t('{{count, number}} conflicts', { ns: 'threads', count: 1 })).toBe('1 conflict')
    expect(i18n.t('{{count, number}} conflicts', { ns: 'threads', count: 2 })).toBe('2 conflicts')
    expect(i18n.t('Quote in new thread', { ns: 'threads' })).toBe('Quote in new thread')
    expect(i18n.t('Branch from here', { ns: 'threads' })).toBe('Branch from here')
    expect(i18n.t('Continue from here…', { ns: 'threads' })).toBe('Continue from here…')
    expect(i18n.t('Branch', { ns: 'threads' })).toBe('Branch')
    expect(i18n.t('Branching…', { ns: 'threads' })).toBe('Branching…')
    expect(i18n.t('Restore checkpoint', { ns: 'threads' })).toBe('Restore checkpoint')
    expect(i18n.t('Delete/modify conflict', { ns: 'threads' })).toBe('Delete/modify conflict')

    await i18n.changeLanguage('zh-CN')
    expect(i18n.t('{{count, number}} comments', { ns: 'inspector', count: 3 })).toBe('3 条批注')
    expect(i18n.t('Send review to Agent', { ns: 'inspector' })).toBe('发送评审给 Agent')
    expect(i18n.t('Revert file', { ns: 'inspector' })).toBe('还原文件')
    expect(i18n.t('Quote in new thread', { ns: 'threads' })).toBe('在新线程中引用')
    expect(i18n.t('Branch from here', { ns: 'threads' })).toBe('从此处分支')
    expect(i18n.t('Continue from here…', { ns: 'threads' })).toBe('从这里继续…')
    expect(i18n.t('Branch', { ns: 'threads' })).toBe('创建分支')
    expect(i18n.t('Branching…', { ns: 'threads' })).toBe('正在创建分支…')
    expect(i18n.t('Restore checkpoint', { ns: 'threads' })).toBe('恢复检查点')
    expect(i18n.t('Delete/modify conflict', { ns: 'threads' })).toBe('删除与修改冲突')
    expect(i18n.t('Quote in new thread', { ns: 'threads' })).not.toContain('会话')
    expect(i18n.t('Branch from here', { ns: 'threads' })).not.toContain('会话')
  })
})
