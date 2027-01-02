import { i18n } from '@mikka/i18n'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Detail, FactoryActivityData, ThreadGitStatus, ThreadPlanItem } from '@mikka/client'

type StateEntry = { value: unknown }
type EffectEntry = { deps: unknown[] | undefined; cleanup?: (() => void) | void }

const hookState = {
  cursor: 0,
  states: [] as StateEntry[],
  refs: [] as { current: unknown }[],
  effects: [] as EffectEntry[],
  pendingEffects: [] as { index: number; fn: () => (() => void) | void; deps: unknown[] | undefined }[],
}

function resetHooks() {
  for (const effect of hookState.effects) effect?.cleanup?.()
  hookState.cursor = 0
  hookState.states = []
  hookState.refs = []
  hookState.effects = []
  hookState.pendingEffects = []
}

function depsChanged(prev: unknown[] | undefined, next: unknown[] | undefined): boolean {
  if (!prev || !next || prev.length !== next.length) return true
  return prev.some((item, idx) => !Object.is(item, next[idx]))
}

let stateDirty = false

function flushEffects() {
  const queue = hookState.pendingEffects.splice(0)
  for (const item of queue) {
    const existing = hookState.effects[item.index]
    if (!existing || depsChanged(existing.deps, item.deps)) {
      existing?.cleanup?.()
      hookState.effects[item.index] = { deps: item.deps, cleanup: item.fn() }
    }
  }
}

const queryResult: {
  current: Record<
    string,
    { data?: unknown; error?: unknown; isLoading?: boolean; refetch: ReturnType<typeof vi.fn> }
  >
} = {
  current: {},
}

vi.mock('react-i18next', () => ({
  useTranslation: (ns: Parameters<typeof i18n.getFixedT>[1]) => ({
    t: i18n.getFixedT(i18n.language, ns ?? null),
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
        const value = typeof initial === 'function' ? (initial as () => T)() : initial
        hookState.states[idx] = { value }
      }
      const entry = hookState.states[idx]
      const setState = (next: T | ((prev: T) => T)) => {
        const resolved = typeof next === 'function' ? (next as (prev: T) => T)(entry.value as T) : next
        if (!Object.is(entry.value, resolved)) {
          entry.value = resolved
          stateDirty = true
        }
      }
      return [entry.value as T, setState] as const
    },
    useRef: <T>(initial: T) => {
      const idx = hookState.cursor++
      if (!(idx in hookState.refs)) hookState.refs[idx] = { current: initial }
      return hookState.refs[idx] as { current: T }
    },
    useMemo: <T>(factory: () => T) => factory(),
    useCallback: <T>(fn: T) => fn,
    useContext: () => 'enter',
    useSyncExternalStore: <T>(_sub: unknown, getSnapshot: () => T) => getSnapshot(),
    useEffect: (fn: () => (() => void) | void, deps?: unknown[]) => {
      const idx = hookState.cursor++
      hookState.pendingEffects.push({ index: idx, fn, deps })
    },
  }
})

vi.mock('@tanstack/react-query', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-query')>()
  return {
    ...actual,
    useQueryClient: () => ({}),
    useIsMutating: () => 0,
    useMutation: () => ({ mutate: vi.fn(), reset: vi.fn(), isPending: false, isSuccess: false, error: null }),
    useMutationState: () => [],
    useQuery: (opts: { queryKey: readonly unknown[] }) => {
      const key = String(opts.queryKey[1] ?? '')
      return queryResult.current[key] ?? { data: undefined, error: null, isLoading: false, refetch: vi.fn() }
    },
  }
})

vi.mock('@mikka/ui', () => ({
  Button: (props: Record<string, unknown>) => ({ type: 'mock-button', props }),
  Disclosure: (props: Record<string, unknown>) => ({ type: 'mock-disclosure', props }),
  Input: (props: Record<string, unknown>) => ({ type: 'mock-input', props }),
  Kbd: (props: Record<string, unknown>) => ({ type: 'mock-kbd', props }),
  KbdGroup: (props: Record<string, unknown>) => ({ type: 'mock-kbd-group', props }),
  PromptInputTextarea: (props: Record<string, unknown>) => ({ type: 'mock-textarea', props }),
  SegmentedControl: (props: Record<string, unknown>) => ({ type: 'mock-segmented', props }),
}))

import { ThreadPlanChecklist } from './ThreadPlanChecklist'
import { extractPatchPayload, extractPlanPayload, extractShellPayload } from './ToolPayloadView'
import { ToolCallCard } from './ToolCallCard'
import { DecisionOptionRow } from './DecisionCard'
import { SpecificationPreview } from './FactoryHandoffCards'
import NativeQuestions from './NativeQuestions'
import { WorkerStepPane } from './WorkerStepPane'
import { useInspectorState } from './ConversationPanes'
import { InspectorFilesTab, ThreadGitSummaryStrip } from './InspectorFilesTab'
import {
  clearLocalShortcuts,
  findShortcutConflict,
  preferenceOwner,
  SHORTCUT_ACTIONS,
} from './usePersonalPreferences'
import { useWorkspaceShortcuts } from './desktopMenuCommands'

type El = { type: unknown; props?: Record<string, unknown> }

function renderNode(node: unknown, expandDisclosures = false): unknown {
  if (node == null || typeof node !== 'object') return node
  if (Array.isArray(node)) return node.map((child) => renderNode(child, expandDisclosures))
  const el = node as El
  if (typeof el.type === 'function') {
    const name = (el.type as { name?: string }).name
    if (name === 'Logo') return { type: 'span', props: { 'data-slot': 'logo' } }
    if (name === 'Link') return { type: 'a', props: el.props ?? {} }
    return renderNode(
      (el.type as (props: Record<string, unknown>) => unknown)(el.props ?? {}),
      expandDisclosures,
    )
  }
  if (el.type === 'mock-disclosure') {
    const props = el.props ?? {}
    const isOpen =
      expandDisclosures || (props.open !== undefined ? Boolean(props.open) : Boolean(props.defaultOpen))
    return {
      type: 'mock-disclosure',
      props: {
        ...props,
        __open: isOpen,
        trigger: renderNode(props.trigger, expandDisclosures),
        children: isOpen ? renderNode(props.children, expandDisclosures) : null,
      },
    }
  }
  const props = el.props ? { ...el.props } : undefined
  if (props && 'children' in props) props.children = renderNode(props.children, expandDisclosures)
  return { type: el.type, props }
}

function renderRoot(renderFn: () => unknown, expandDisclosures = false) {
  let tree: unknown
  for (let pass = 0; pass < 3; pass++) {
    stateDirty = false
    hookState.cursor = 0
    tree = renderNode(renderFn(), expandDisclosures)
    flushEffects()
    if (!stateDirty) break
  }
  return tree
}

function findAll(node: unknown, predicate: (el: El) => boolean, out: El[] = []): El[] {
  if (!node || typeof node !== 'object') return out
  if (Array.isArray(node)) {
    for (const child of node) findAll(child, predicate, out)
    return out
  }
  const el = node as El
  if (predicate(el)) out.push(el)
  if (el.props?.trigger !== undefined) findAll(el.props.trigger, predicate, out)
  if (el.props?.children !== undefined) findAll(el.props.children, predicate, out)
  return out
}

function collectText(node: unknown): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (!node || typeof node !== 'object') return ''
  if (Array.isArray(node)) return node.map(collectText).join('')
  const el = node as El
  return collectText(el.props?.trigger) + collectText(el.props?.children)
}

beforeEach(async () => {
  resetHooks()
  queryResult.current = {}
  await i18n.changeLanguage('en')
  Object.defineProperty(globalThis, 'window', { configurable: true, value: new EventTarget() })
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: { documentElement: { dataset: {} } },
  })
})

afterAll(async () => {
  resetHooks()
  await i18n.changeLanguage('en')
})

describe('Thread file reports', () => {
  function filesTab(
    data: Parameters<typeof InspectorFilesTab>[0]['data'],
    working = false,
    onSelectFile = vi.fn(),
  ) {
    return renderRoot(() =>
      InspectorFilesTab({
        scope: 'scope',
        owned: true,
        latestRunId: 'r1',
        active: true,
        working,
        data,
        error: null,
        isPending: false,
        isFetching: false,
        refetch: vi.fn(),
        onSelectFile,
        onSelectArtifact: vi.fn(),
      }),
    )
  }

  it('keeps same-path files distinct with real statuses and never invokes primary file reader', () => {
    const onSelectFile = vi.fn()
    const files = [
      { repositoryKey: 'v2/github.com/org/first', path: 'docs/README.md', status: 'added' as const },
      { repositoryKey: 'v2/github.com/org/second', path: 'docs/README.md', status: 'deleted' as const },
      { repositoryKey: 'v2/github.com/org/first', path: 'draft.txt', status: 'untracked' as const },
      { repositoryKey: 'v2/github.com/org/second', path: 'renamed.ts', status: 'renamed' as const },
    ]
    const tree = filesTab({ source: 'report', files }, false, onSelectFile)
    const rows = findAll(tree, (el) => el.type === 'li')
    expect(rows.map(collectText)).toEqual([
      expect.stringContaining('org/first'),
      expect.stringContaining('org/second'),
      expect.stringContaining('org/first'),
      expect.stringContaining('org/second'),
    ])
    const badges = findAll(tree, (el) => el.props?.['data-status'] !== undefined)
    expect(badges.map((el) => [el.props?.['data-status'], collectText(el)])).toEqual([
      ['added', 'Added'],
      ['deleted', 'Deleted'],
      ['untracked', 'Untracked'],
      ['renamed', 'Renamed'],
    ])
    for (const row of rows) {
      expect(findAll(row, (el) => !!el.props?.onClick)).toHaveLength(0)
    }
    expect(onSelectFile).not.toHaveBeenCalled()
  })

  it('renders partial unavailable repositories above still-rendered available files', async () => {
    const onSelectFile = vi.fn()
    const tree = filesTab(
      {
        source: 'report',
        files: [
          { repositoryKey: 'v2/github.com/org/first', path: 'src/app.ts', status: 'added' },
          { repositoryKey: 'v2/github.com/org/first', path: 'old.ts', status: 'deleted' },
        ],
        unavailable: ['v2/github.com/org/second', 'v2/github.com/org/third'],
      },
      false,
      onSelectFile,
    )
    const slots = findAll(
      tree,
      (el) =>
        el.props?.['data-slot'] === 'thread-files-unavailable' ||
        el.props?.['data-slot'] === 'thread-files-list',
    )
    expect(slots.map((el) => el.props?.['data-slot'])).toEqual([
      'thread-files-unavailable',
      'thread-files-list',
    ])
    expect(collectText(slots[0])).toContain('Some repositories unavailable')
    expect(collectText(slots[0])).toContain('org/second, org/third')
    expect(collectText(slots[1])).toContain('src/app.ts')
    expect(collectText(slots[1])).toContain('old.ts')
    expect(findAll(slots[1], (el) => !!el.props?.onClick)).toHaveLength(0)
    expect(onSelectFile).not.toHaveBeenCalled()

    const emptyWithUnavailable = filesTab(
      { source: 'report', files: [], unavailable: ['v2/github.com/org/broken'] },
      true,
    )
    const text = collectText(emptyWithUnavailable)
    expect(text).toContain('Some repositories unavailable')
    expect(text).toContain('org/broken')
    expect(text).not.toContain('No changed files in this thread')

    await i18n.changeLanguage('zh-CN')
    try {
      expect(
        collectText(filesTab({ source: 'report', files: [], unavailable: ['v2/github.com/org/broken'] })),
      ).toContain('部分仓库暂时无法读取')
    } finally {
      await i18n.changeLanguage('en')
    }
  })

  it('keeps unqualified report files selectable in the primary checkout', () => {
    const tree = filesTab({ source: 'report', files: [{ path: 'README.md', status: 'modified' }] })
    const buttons = findAll(tree, (el) => el.type === 'mock-button' && el.props?.title === 'README.md')
    expect(buttons[0]?.props?.onClick).toBeTypeOf('function')
  })

  it('distinguishes unavailable and unfinished reports from completed empty reports', () => {
    expect(collectText(filesTab(null))).toContain('File list unavailable')
    const empty = { source: 'report' as const, files: [] }
    expect(collectText(filesTab(empty, true))).toContain('File list unavailable')
    expect(collectText(filesTab(empty))).toContain('No changed files in this thread')
  })
})

describe('Slice 1A: ThreadPlanChecklist', () => {
  it('returns null when empty and renders compact progress summary plus expandable step statuses', () => {
    expect(renderRoot(() => ThreadPlanChecklist({ items: null }))).toBeNull()
    expect(renderRoot(() => ThreadPlanChecklist({ items: [] }))).toBeNull()

    const items: ThreadPlanItem[] = [
      { id: '1', text: 'Read backend schema', status: 'completed' },
      { id: '2', text: 'Build rich tool renderer', status: 'in_progress' },
      { id: '3', text: 'Run verification', status: 'pending' },
    ]
    const collapsed = renderRoot(() => ThreadPlanChecklist({ items }))
    expect(
      collectText(findAll(collapsed, (el) => el.props?.['data-slot'] === 'thread-plan-progress')[0]),
    ).toBe('1/3')
    expect(
      collectText(findAll(collapsed, (el) => el.props?.['data-slot'] === 'thread-plan-current')[0]),
    ).toBe('Build rich tool renderer')
    expect(findAll(collapsed, (el) => el.props?.['data-slot'] === 'thread-plan-item')).toHaveLength(0)

    const expanded = renderRoot(() => ThreadPlanChecklist({ items }), true)
    const rows = findAll(expanded, (el) => el.props?.['data-slot'] === 'thread-plan-item')
    expect(rows.map((row) => row.props?.['data-status'])).toEqual(['completed', 'in_progress', 'pending'])

    const allDone = renderRoot(() =>
      ThreadPlanChecklist({ items: items.map((item) => ({ ...item, status: 'completed' })) }),
    )
    expect(collectText(findAll(allDone, (el) => el.props?.['data-slot'] === 'thread-plan-progress')[0])).toBe(
      '3/3',
    )
    expect(collectText(findAll(allDone, (el) => el.props?.['data-slot'] === 'thread-plan-current')[0])).toBe(
      'All completed',
    )
  })
})

describe('Slice 1B: ToolPayloadView rich renderers and generic fallback', () => {
  it('renders Shell/Terminal payload with $ command, monospace output, and non-zero exit badge', () => {
    const shell = {
      id: 'sh-1',
      name: 'bash',
      status: 'error' as const,
      args: { command: 'pnpm test' },
      output: { exitCode: 2, output: 'FAIL packages/client\nAssertionError' },
    }
    expect(extractShellPayload(shell)).toEqual({
      command: 'pnpm test',
      outputText: 'FAIL packages/client\nAssertionError',
      exitCode: 2,
    })
    const tree = renderRoot(() => ToolCallCard({ item: shell, defaultOpen: true }))
    expect(findAll(tree, (el) => el.props?.['data-slot'] === 'tool-terminal')).toHaveLength(1)
    expect(collectText(findAll(tree, (el) => el.props?.['data-slot'] === 'tool-exit-code')[0])).toBe('exit 2')
    expect(collectText(tree)).toContain('$ pnpm test')
    expect(collectText(tree)).toContain('AssertionError')

    const cleanTree = renderRoot(() =>
      ToolCallCard({
        item: {
          id: 'sh-2',
          name: 'exec_command',
          status: 'completed',
          args: { cmd: 'git status' },
          output: { exitCode: 0, output: 'combined', stdout: 'combined', stderr: '' },
        },
        defaultOpen: true,
      }),
    )
    expect(findAll(cleanTree, (el) => el.props?.['data-slot'] === 'tool-exit-code')).toHaveLength(0)
    expect(
      extractShellPayload({
        id: 'sh-2',
        name: 'exec_command',
        status: 'completed',
        args: { cmd: 'git status' },
        output: { exitCode: 0, output: 'combined', stdout: 'combined' },
      })?.outputText,
    ).toBe('combined')
    expect(
      extractShellPayload({
        id: 'sh-3',
        name: 'bash',
        status: 'completed',
        args: { command: 'jq .' },
        output: { ok: true, count: 4 },
      })?.outputText,
    ).toContain('"count": 4')
  })

  it('renders Edit/Patch inline unified diffs across single and multi-file patches and falls back cleanly on file lists', () => {
    const edit = {
      id: 'ed-1',
      name: 'str_replace',
      status: 'completed' as const,
      args: { file_path: 'src/app.ts', old_string: 'const a = 1', new_string: 'const a = 2\nconst b = 3' },
    }
    const patch = extractPatchPayload(edit)
    expect(patch).toHaveLength(1)
    expect(patch?.[0]).toMatchObject({ path: 'src/app.ts', additions: 2, deletions: 1 })
    const tree = renderRoot(() => ToolCallCard({ item: edit, defaultOpen: true }))
    expect(findAll(tree, (el) => el.props?.['data-slot'] === 'tool-patch')).toHaveLength(1)
    expect(findAll(tree, (el) => el.props?.['data-diff-line'] === 'remove')).toHaveLength(1)
    expect(findAll(tree, (el) => el.props?.['data-diff-line'] === 'add')).toHaveLength(2)

    const multiPatch = {
      id: 'ed-multi',
      name: 'apply_patch',
      summary: 'patch summary should not overwrite file names',
      status: 'completed' as const,
      args: {
        patch: [
          'diff --git a/src/one.ts b/src/one.ts',
          '--- a/src/one.ts',
          '+++ b/src/one.ts',
          '@@ -1 +1 @@',
          '-old1',
          '+new1',
          'diff --git a/src/two.ts b/src/two.ts',
          '--- a/src/two.ts',
          '+++ b/src/two.ts',
          '@@ -1 +1 @@',
          '-old2',
          '+new2',
        ].join('\n'),
      },
    }
    const multiFiles = extractPatchPayload(multiPatch)
    expect(multiFiles?.map((f) => f.path)).toEqual(['src/one.ts', 'src/two.ts'])
    const multiTree = renderRoot(() => ToolCallCard({ item: multiPatch, defaultOpen: true }))
    expect(findAll(multiTree, (el) => el.props?.['data-slot'] === 'tool-patch-file')).toHaveLength(2)

    const fileListOnly = {
      id: 'ed-2',
      name: 'apply_patch',
      status: 'completed' as const,
      args: { files: ['src/a.ts'] },
    }
    expect(extractPatchPayload(fileListOnly)).toBeNull()
    const fallbackTree = renderRoot(() => ToolCallCard({ item: fileListOnly, defaultOpen: true }))
    expect(findAll(fallbackTree, (el) => el.props?.['data-slot'] === 'tool-payload')).toHaveLength(1)
  })

  it('renders Plan tool calls (TodoWrite / update_plan) as a structured checklist', () => {
    const planItem = {
      id: 'pl-1',
      name: 'TodoWrite',
      status: 'completed' as const,
      args: {
        todos: [
          { content: 'Audit schema', status: 'completed' },
          { content: 'Implement UI', status: 'inProgress' },
        ],
      },
    }
    expect(extractPlanPayload(planItem)).toEqual([
      { id: '0', text: 'Audit schema', status: 'completed' },
      { id: '1', text: 'Implement UI', status: 'in_progress' },
    ])
    const tree = renderRoot(() => ToolCallCard({ item: planItem, defaultOpen: true }))
    expect(findAll(tree, (el) => el.props?.['data-slot'] === 'tool-plan')).toHaveLength(1)
    expect(findAll(tree, (el) => el.props?.['data-slot'] === 'thread-plan-item')).toHaveLength(2)
  })
})

describe('Slice 1C: SpecificationPreview SafeMarkdown', () => {
  it('routes plan summary and section/criteria items through lazy SafeMarkdown while preserving text', () => {
    const spec = {
      runId: crypto.randomUUID(),
      digest: 'abc',
      title: 'Auth refactor',
      summary: 'Switch to `token` refresh flow.',
      sections: [{ heading: 'Changes', items: ['Update `packages/client/src/stream.ts`'] }],
      criteria: [{ heading: 'Tests', items: ['Run `pnpm test`'] }],
    }
    const tree = renderRoot(() => SpecificationPreview({ plan: spec }))
    const root = findAll(tree, (el) => el.props?.['data-slot'] === 'specification-preview')[0]
    expect(String(root.props?.className ?? '')).toContain('message')
    expect(String(root.props?.className ?? '')).not.toContain('whitespace-pre-wrap')
    expect(collectText(tree)).toContain('Switch to `token` refresh flow.')
    expect(collectText(tree)).toContain('Update `packages/client/src/stream.ts`')
    expect(collectText(tree)).toContain('Run `pnpm test`')
  })

  it('wires 1-5 Kbd hints, arrow navigation, and form-scoped numeric shortcuts in NativeQuestions', () => {
    const request = {
      method: 'AskUserQuestion' as const,
      requestId: 'req-1',
      params: {
        questions: [
          {
            header: 'Runtime',
            question: 'Choose runner',
            multiSelect: false,
            options: [
              { label: 'Cloud sandbox', description: 'Isolated container' },
              { label: 'Local device', description: 'Uses local checkout' },
            ],
          },
        ],
      },
    }
    const target = {
      account: {
        currentAccountId: 'u1',
        workspace: { id: 'w1', name: 'Demo', kind: 'personal' as const },
        accounts: [],
      },
      scope: 'scope',
      threadId: 't1',
      runId: 'r1',
      requests: [request],
    }
    const render = () => renderRoot(() => NativeQuestions({ target, refresh: vi.fn(), stopping: false }))
    const tree = render()
    const optionButtons = findAll(
      tree,
      (el) => el.type === 'mock-button' && Boolean(el.props?.['aria-keyshortcuts']),
    )
    expect(optionButtons.map((el) => el.props?.['aria-keyshortcuts'])).toEqual(['1', '2'])
    expect(findAll(tree, (el) => el.type === 'mock-kbd').length).toBeGreaterThanOrEqual(2)
    const onKeyDown = optionButtons[0].props?.onKeyDown as (e: {
      key: string
      preventDefault: () => void
    }) => void
    onKeyDown({ key: 'ArrowDown', preventDefault: vi.fn() })
    const movedTree = render()
    const movedButtons = findAll(
      movedTree,
      (el) => el.type === 'mock-button' && Boolean(el.props?.['aria-keyshortcuts']),
    )
    expect(movedButtons.map((el) => el.props?.['aria-pressed'])).toEqual([false, true])
  })
})

describe('Slice 1D: WorkerStepPane live timer & step nav, ThreadGitSummaryStrip, and keyboard shortcuts', () => {
  it('isolates live 1s elapsed timer outside role=status and wires Prev/Next step navigation in WorkerStepPane', () => {
    const intervalSpy = vi.spyOn(globalThis, 'setInterval')
    const taskId = crypto.randomUUID()
    const issueId = crypto.randomUUID()
    const threadId = crypto.randomUUID()
    const runId = crypto.randomUUID()
    const activity: FactoryActivityData = {
      version: 1,
      observedAt: '2026-12-30T10:05:00Z',
      liveWorkspaceId: crypto.randomUUID(),
      task: {
        version: 2,
        id: taskId,
        issueId,
        botId: null,
        revision: 1,
        stage: 'implement',
        stages: ['triage', 'implement'],
        workStatus: 'working',
        status: 'running',
        createdAt: '2026-12-30T10:00:00Z',
        startedAt: '2026-12-30T10:00:00Z',
        endedAt: null,
        endedAtSource: null,
      },
      timeline: {
        attempts: [
          {
            id: 'att-1',
            runId,
            candidateId: null,
            position: 1,
            stage: 'triage',
            role: 'plan',
            title: 'Triage task',
            revisionOf: null,
            status: 'succeeded',
            artifactIds: [],
            plan: null,
            createdAt: '2026-12-30T10:00:00Z',
            startedAt: '2026-12-30T10:00:00Z',
            endedAt: '2026-12-30T10:01:00Z',
          },
          {
            id: 'att-2',
            runId,
            candidateId: null,
            position: 2,
            stage: 'implement',
            role: 'implement',
            title: 'Implement changes',
            revisionOf: null,
            status: 'running',
            artifactIds: [],
            plan: null,
            createdAt: '2026-12-30T10:01:00Z',
            startedAt: '2026-12-30T10:01:00Z',
            endedAt: null,
          },
        ],
        computers: [],
        waits: [],
      },
      agents: [],
      artifacts: [],
      events: [],
    }
    const history: Detail = {
      thread: {
        id: runId,
        threadId,
        issueId,
        factoryTaskId: taskId,
        latestRunId: runId,
        prompt: 'Implement',
        status: 'running',
        stopping: false,
        ownedByCurrentUser: true,
        replyAvailable: true,
        detail: { name: 'Implement' },
      },
      chunks: [],
      chunksAppend: false,
      chunkCursor: null,
      messages: [],
      historyPage: { chain: threadId, before: null, count: 0, latest: null, append: false },
    }
    queryResult.current = {
      factoryFlow: { data: activity.task, error: null, refetch: vi.fn() },
      factoryActivity: { data: activity, error: null, isLoading: false, refetch: vi.fn() },
    }

    const onSelectStep = vi.fn()
    const tree = renderRoot(() =>
      WorkerStepPane({
        scope: 'scope',
        history,
        stepId: 'att-2',
        onBack: vi.fn(),
        onSelectStep,
      }),
    )

    // Live 1s timer started and isolated from role="status"
    expect(intervalSpy).toHaveBeenCalledTimes(1)
    const statusNodes = findAll(tree, (el) => el.props?.role === 'status')
    expect(statusNodes).toHaveLength(1)
    expect(collectText(statusNodes[0])).toBe('Working…')
    const elapsedNodes = findAll(tree, (el) => el.props?.['data-slot'] === 'worker-step-elapsed')
    expect(elapsedNodes).toHaveLength(1)
    expect(elapsedNodes[0].props?.['aria-hidden']).toBe('true')
    expect(collectText(elapsedNodes[0])).toContain('Working… · 4m')

    // Prev/Next step switcher navigates to att-1 and disables Next on last step
    const prevBtn = findAll(
      tree,
      (el) => el.type === 'mock-button' && el.props?.['aria-label'] === 'Previous step',
    )[0]
    const nextBtn = findAll(
      tree,
      (el) => el.type === 'mock-button' && el.props?.['aria-label'] === 'Next step',
    )[0]
    expect(prevBtn.props?.disabled).toBe(false)
    expect(nextBtn.props?.disabled).toBe(true)
    const onPrevClick = prevBtn.props?.onClick as () => void
    onPrevClick()
    expect(onSelectStep).toHaveBeenCalledWith('att-1')
    intervalSpy.mockRestore()
  })

  it('renders ThreadGitSummaryStrip with branch and dirty count badge and surfaces errors', () => {
    const onlineStatus: ThreadGitStatus = {
      ok: true,
      kind: 'git_status',
      observedAt: '2026-12-30T10:00:00Z',
      availability: 'online',
      branch: {
        headSha: 'a'.repeat(40),
        baseSha: null,
        branch: 'feat/wave1-ux',
        detached: false,
        upstream: { remote: 'origin', branch: 'feat/wave1-ux', ahead: 1, behind: 0 },
      },
      commitSha: 'a'.repeat(40),
      truncated: false,
      entries: [
        {
          path: 'a.ts',
          index: 'modified',
          worktree: null,
          untracked: false,
          conflicted: false,
          previousPath: null,
        },
        {
          path: 'b.ts',
          index: null,
          worktree: 'modified',
          untracked: false,
          conflicted: false,
          previousPath: null,
        },
        {
          path: 'c.ts',
          index: null,
          worktree: 'modified',
          untracked: false,
          conflicted: false,
          previousPath: null,
        },
      ],
    }
    queryResult.current = { threadGitStatus: { data: onlineStatus, error: null, refetch: vi.fn() } }
    const tree = renderRoot(() => ThreadGitSummaryStrip({ scope: 'scope', runId: 'r1', enabled: true }))
    expect(findAll(tree, (el) => el.props?.['data-slot'] === 'thread-git-summary')).toHaveLength(1)
    expect(collectText(tree)).toContain('feat/wave1-ux')
    expect(collectText(tree)).toContain('3 uncommitted changes')
  })

  it('registers local inspector.toggle (Mod+Shift+KeyB) and thread.stop (Mod+Period), prevents default only when handled, detects conflicts, and clears on sign-out', () => {
    const inspectorDef = SHORTCUT_ACTIONS.find((a) => a.action === 'inspector.toggle')
    const stopDef = SHORTCUT_ACTIONS.find((a) => a.action === 'thread.stop')
    expect(inspectorDef).toMatchObject({ defaultBinding: 'Mod+Shift+KeyB', editable: true, local: true })
    expect(stopDef).toMatchObject({ defaultBinding: 'Mod+Period', editable: true, local: true })

    let inspectorActive = true
    let stopActive = false
    const toggleInspector = vi.fn(() => inspectorActive)
    const stopThread = vi.fn(() => stopActive)
    const shortcuts = Object.fromEntries(SHORTCUT_ACTIONS.map((a) => [a.action, a.defaultBinding])) as Record<
      (typeof SHORTCUT_ACTIONS)[number]['action'],
      string
    >

    expect(findShortcutConflict(shortcuts, 'inspector.toggle', 'Mod+KeyK')).toBe('search.open')
    expect(findShortcutConflict(shortcuts, 'search.open', 'Mod+Shift+KeyB')).toBe('inspector.toggle')
    expect(findShortcutConflict(shortcuts, 'theme.toggle', 'Mod+KeyK')).toBeNull()
    expect(findShortcutConflict(shortcuts, 'inspector.toggle', 'Mod+Shift+KeyB')).toBeNull()
    expect(findShortcutConflict(shortcuts, 'inspector.toggle', '')).toBeNull()

    const store = new Map<string, string>()
    vi.stubGlobal('location', { origin: 'https://mikka.test' })
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    })
    const key = 'mikka:local-shortcuts:' + preferenceOwner('acct-1')
    store.set(key, JSON.stringify({ 'inspector.toggle': 'Mod+Shift+KeyI' }))
    clearLocalShortcuts('acct-1')
    expect(store.has(key)).toBe(false)
    vi.unstubAllGlobals()
    Object.defineProperty(globalThis, 'window', { configurable: true, value: new EventTarget() })
    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      value: { documentElement: { dataset: {} } },
    })

    renderRoot(() => {
      useWorkspaceShortcuts({
        toggleSidebar: vi.fn(),
        toggleInspector,
        stopThread,
        openSettings: vi.fn(),
        createThread: vi.fn(),
        select: vi.fn(async () => {}),
        validView: (v): v is string => typeof v === 'string',
        onMenuCommand: vi.fn(),
        busy: false,
        sidebarHidden: false,
        toggleTheme: vi.fn(),
        openPalette: vi.fn(),
        modalOpen: false,
        paletteOpen: false,
        shortcuts,
      })
      return null
    })

    const editableTarget = { closest: () => ({}) }
    const fire = (code: string, opts: { ctrlKey?: boolean; shiftKey?: boolean }) => {
      const event = new Event('keydown', { cancelable: true })
      Object.defineProperty(event, 'code', { value: code })
      Object.defineProperty(event, 'ctrlKey', { value: Boolean(opts.ctrlKey) })
      Object.defineProperty(event, 'metaKey', { value: false })
      Object.defineProperty(event, 'altKey', { value: false })
      Object.defineProperty(event, 'shiftKey', { value: Boolean(opts.shiftKey) })
      Object.defineProperty(event, 'target', { value: editableTarget })
      window.dispatchEvent(event)
      return event
    }

    const ev1 = fire('KeyB', { ctrlKey: true, shiftKey: true })
    expect(ev1.defaultPrevented).toBe(true)
    expect(toggleInspector).toHaveBeenCalledTimes(1)

    const ev2Unhandled = fire('Period', { ctrlKey: true })
    expect(ev2Unhandled.defaultPrevented).toBe(false)
    expect(stopThread).toHaveBeenCalledTimes(1)

    stopActive = true
    const ev2Handled = fire('Period', { ctrlKey: true })
    expect(ev2Handled.defaultPrevented).toBe(true)
    expect(stopThread).toHaveBeenCalledTimes(2)

    inspectorActive = false
    const ev1Unhandled = fire('KeyB', { ctrlKey: true, shiftKey: true })
    expect(ev1Unhandled.defaultPrevented).toBe(false)

    const onMove = vi.fn(() => true)
    const optTree = renderRoot(() =>
      DecisionOptionRow({ option: { label: 'A' }, index: 0, selected: false, onSelect: vi.fn(), onMove }),
    )
    const optBtn = findAll(optTree, (el) => el.type === 'mock-button')[0]
    const btnKeyDown = optBtn.props?.onKeyDown as (e: Record<string, unknown>) => void
    const prevMod = vi.fn()
    btnKeyDown({
      key: 'ArrowDown',
      altKey: true,
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
      preventDefault: prevMod,
    })
    expect(onMove).not.toHaveBeenCalled()
    expect(prevMod).not.toHaveBeenCalled()
  })

  it('emits strictly monotonic seq values across consecutive requestInspectorTab calls and clears requestedTab on toggle/close', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false }))
    let state!: ReturnType<typeof useInspectorState>
    const render = () => {
      renderRoot(() => {
        state = useInspectorState('scope:thread-inspector', true, true, false)
        return null
      })
    }
    render()
    expect(state.requestedTab).toBeNull()

    state.requestInspectorTab('diff')
    render()
    expect(state.openInspector).toBe(true)
    expect(state.requestedTab).toEqual({ tab: 'diff', seq: 1 })

    state.requestInspectorTab('files')
    render()
    expect(state.requestedTab).toEqual({ tab: 'files', seq: 2 })

    state.toggleInspector()
    render()
    expect(state.openInspector).toBe(false)
    expect(state.requestedTab).toBeNull()

    state.requestInspectorTab('setup')
    render()
    expect(state.openInspector).toBe(true)
    expect(state.requestedTab).toEqual({ tab: 'setup', seq: 3 })
    vi.unstubAllGlobals()
  })
})
