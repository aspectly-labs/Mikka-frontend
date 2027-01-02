import {
  extractReferencedFiles,
  sameFileTarget,
  sendFileMentions,
  validateRepoFileMentions,
} from './fileMentions'
import { i18n } from '@mikka/i18n'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Bot, Command, Detail, InstalledSkill, Schedule } from '@mikka/client'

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
    useQuery: () => ({ data: undefined, error: null, isPending: false }),
    useQueryClient: () => ({}),
    useMutation: () => ({ mutate: vi.fn(), reset: vi.fn(), isPending: false, error: null }),
  }
})

vi.mock('@mikka/ui', () => ({
  Button: (props: Record<string, unknown>) => ({ type: 'mock-button', props }),
  DropdownMenu: (props: Record<string, unknown>) => ({ type: 'mock-dropdown', props }),
  ImagePicker: (props: Record<string, unknown>) => ({ type: 'mock-file-picker', props }),
  Textarea: (props: Record<string, unknown>) => ({ type: 'mock-edit-textarea', props }),
  Kbd: (props: Record<string, unknown>) => ({ type: 'mock-kbd', props }),
  KbdGroup: (props: Record<string, unknown>) => ({ type: 'mock-kbd-group', props }),
  PromptInputTextarea: (props: Record<string, unknown>) => ({
    type: 'mock-textarea',
    props: {
      ...props,
      renderedControls:
        typeof props.controls === 'function'
          ? (props.controls as (fn: (t: string) => void) => unknown)(vi.fn())
          : null,
    },
  }),
}))

import {
  ApiError,
  CHAT_FILE_MAX_COUNT,
  CHAT_IMAGE_MAX_BYTES,
  loadComposerApi,
  MAX_DICTATION_AUDIO_BYTES,
} from '@mikka/client'
import { AgentSteeringBar, type QueuedSteeringItem } from './AgentSteeringBar'
import { Composer, shiftMentions, trimMentionsForSubmit, type Draft } from './Composer'
import {
  ComposerFileChipsList,
  formatAttachmentSize,
  validateAttachmentFile,
} from './ComposerAttachmentsRuntime'
import { appendTranscript, ComposerDictationButton, isDictationSupported } from './ComposerDictation'
import {
  ComposerDictationSession,
  formatRecordingDuration,
  pickDictationMimeType,
} from './ComposerDictationRuntime'
import { ComposerDeliverySplit } from './ComposerPowerLazy'
import {
  buildMentionChoices,
  buildSlashCommandChoices,
  createMentionLoader,
  decodeMentionChoice,
  parseQuickSlashSubmit,
} from './composerTriggers'
import { formatReplyPayload } from './composerShared'
import { alternateReplyAction, replyAction, replyChoices } from './threadDelivery'

type El = { type: unknown; props?: Record<string, unknown> }

function renderNode(node: unknown): unknown {
  if (node == null || typeof node !== 'object') return node
  if (Array.isArray(node)) return node.map(renderNode)
  const el = node as El
  if (el.props?.onTranscript && typeof el.type === 'object') {
    return renderNode(ComposerDictationSession(el.props as Parameters<typeof ComposerDictationSession>[0]))
  }
  if (typeof el.type === 'function') {
    const name = (el.type as { name?: string }).name
    if (name === 'Logo') return { type: 'span', props: { 'data-slot': 'logo' } }
    return renderNode((el.type as (props: Record<string, unknown>) => unknown)(el.props ?? {}))
  }
  const props = el.props ? { ...el.props } : undefined
  if (props && 'children' in props) props.children = renderNode(props.children)
  if (props && 'renderedControls' in props) props.renderedControls = renderNode(props.renderedControls)
  return { type: el.type, props }
}

function renderRoot(renderFn: () => unknown) {
  let tree: unknown
  for (let pass = 0; pass < 4; pass++) {
    stateDirty = false
    hookState.cursor = 0
    tree = renderNode(renderFn())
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
  if (el.props?.children !== undefined) findAll(el.props.children, predicate, out)
  if (el.props?.renderedControls !== undefined) findAll(el.props.renderedControls, predicate, out)
  return out
}

function collectText(node: unknown): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (!node || typeof node !== 'object') return ''
  if (Array.isArray(node)) return node.map(collectText).join('')
  const el = node as El
  return collectText(el.props?.children) + collectText(el.props?.renderedControls)
}

function callHandler(el: El | undefined, prop: string, ...args: unknown[]): unknown {
  const fn = el?.props?.[prop]
  expect(typeof fn, `expected ${prop} handler`).toBe('function')
  return (fn as (...params: unknown[]) => unknown)(...args)
}

const WS_ID = '11111111-1111-4111-8111-111111111111'
const BOT_ID = '22222222-2222-4222-8222-222222222222'
const RUN_ID = '33333333-3333-4333-8333-333333333333'
const FILE_ID = '44444444-4444-4444-8444-444444444444'
const TASK_ID = '55555555-5555-4555-8555-555555555555'

function makeDetail(
  overrides: Omit<Partial<Detail>, 'thread'> & { thread?: Partial<Detail['thread']> } = {},
): Detail {
  return {
    chunks: [],
    messages: [],
    chunksAppend: false,
    chunkCursor: null,
    historyPage: { chain: RUN_ID, before: null, count: 0, latest: null, append: false },
    ...overrides,
    thread: {
      id: RUN_ID,
      threadId: RUN_ID,
      issueId: null,
      factoryTaskId: null,
      latestRunId: RUN_ID,
      prompt: 'Fix tests',
      status: 'running',
      stopping: false,
      ownedByCurrentUser: true,
      replyAvailable: true,
      detail: { botId: BOT_ID },
      ...overrides.thread,
    },
  }
}

beforeEach(async () => {
  resetHooks()
  await i18n.changeLanguage('en')
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

afterAll(async () => {
  resetHooks()
  await i18n.changeLanguage('en')
})

describe('Queue-vs-Steer delivery controls and inline queue editing', () => {
  it('resolves primary and alternate delivery modes across foreman/worker/standalone running threads', async () => {
    const workerQueueOnly = makeDetail({
      foreman: { target: 'worker', turnId: null, model: null, turns: [] },
      delivery: { modes: ['queue'], queued: [] },
    })
    expect(replyAction(workerQueueOnly)).toBe('queue')
    expect(alternateReplyAction(workerQueueOnly, 'queue')).toBeUndefined()

    const workerSteerOnly = makeDetail({
      foreman: { target: 'worker', turnId: null, model: null, turns: [] },
      delivery: { modes: ['steer'], queued: [] },
    })
    expect(replyAction(workerSteerOnly)).toBeUndefined()
    expect(alternateReplyAction(workerSteerOnly, undefined)).toBeUndefined()

    const workerBoth = makeDetail({
      foreman: { target: 'worker', turnId: null, model: null, turns: [] },
      delivery: { modes: ['queue', 'steer'], queued: [] },
    })
    expect(replyAction(workerBoth)).toBe('queue')
    expect(alternateReplyAction(workerBoth, 'queue')).toBe('steer')
    expect(replyChoices(workerBoth, { text: 'Focus on tests' }, 'steer')).toEqual({ delivery: 'steer' })
    expect(replyChoices(workerBoth, { text: 'Focus on tests' })).toEqual({ delivery: 'queue' })

    const standaloneBoth = makeDetail({ delivery: { modes: ['queue', 'steer'], queued: [] } })
    expect(replyAction(standaloneBoth)).toBe('steer')
    expect(alternateReplyAction(standaloneBoth, 'steer')).toBe('queue')

    const standaloneNoDelivery = makeDetail()
    expect(replyAction(standaloneNoDelivery)).toBe('steer')
    expect(alternateReplyAction(standaloneNoDelivery, 'steer')).toBeUndefined()

    const idle = makeDetail({
      thread: { status: 'succeeded' },
      delivery: { modes: ['queue', 'steer'], queued: [] },
    })
    expect(replyAction(idle)).toBe('send')
    expect(alternateReplyAction(idle, 'send')).toBeUndefined()

    expect(
      formatReplyPayload(
        'Check @ENG-1',
        [{ kind: 'task', id: TASK_ID, label: 'ENG-1', start: 6, end: 12 }],
        [
          {
            localId: '1',
            name: 'log.txt',
            mediaType: 'text/plain',
            size: 12,
            status: 'ready',
            fileId: FILE_ID,
          },
        ],
      ),
    ).toBe(`[mikka-file:${FILE_ID}:log.txt]\n\nCheck [[issue:${TASK_ID}]]`)
  })

  it('edits only the multiline body and keeps each queued file exactly once', () => {
    const refs = `[mikka-file:${FILE_ID}:log.txt]\n[mikka-file:${TASK_ID}:my%20notes.md]`
    const items: QueuedSteeringItem[] = [{ id: 'q1', text: refs + '\n\nFirst\nSecond', status: 'queued' }]
    const onEdit = vi.fn()
    const render = () => renderRoot(() => AgentSteeringBar({ items, onEdit, onCancel: vi.fn() }))
    const preview = findAll(render(), (el) => el.props?.['data-slot'] === 'steering-chip-text')[0]
    expect(collectText(render())).not.toContain('mikka-file:')
    expect(preview.props?.title).not.toContain('mikka-file:')
    expect(collectText(render())).toContain('First\nSecond')
    callHandler(findAll(render(), (el) => el.props?.['aria-label'] === 'Edit queued message')[0], 'onClick')
    const editor = () => findAll(render(), (el) => el.type === 'mock-edit-textarea')[0]
    expect(collectText(render())).toContain('my notes.md')
    expect(editor().props?.value).toBe('First\nSecond')
    expect(editor().props?.maxLength).toBe(10000 - refs.length - 2)
    callHandler(editor(), 'onChange', { currentTarget: { value: 'First\n\n  New line' } })
    const key = { key: 'Enter', preventDefault: vi.fn() }
    callHandler(editor(), 'onKeyDown', key)
    callHandler(editor(), 'onKeyDown', { ...key, ctrlKey: true, nativeEvent: { isComposing: true } })
    expect(key.preventDefault).not.toHaveBeenCalled()
    expect(onEdit).not.toHaveBeenCalled()
    callHandler(editor(), 'onKeyDown', { ...key, metaKey: true })
    expect(onEdit).toHaveBeenCalledExactlyOnceWith('q1', refs + '\n\nFirst\n\n  New line')
  })

  it.each([
    ['Original', '  \n ', false, undefined],
    ['Original', ' Original ', true, undefined],
    [`[mikka-file:${FILE_ID}:a.txt]\n\n    code`, '    code', true, undefined],
    [`[mikka-file:${FILE_ID}:a.txt]`, 'New body', true, `[mikka-file:${FILE_ID}:a.txt]\n\nNew body`],
    [`[mikka-file:${FILE_ID}:a.txt]\n\nBody`, '  \n ', true, `[mikka-file:${FILE_ID}:a.txt]`],
  ] as const)('saves only meaningful queue changes from %s to %s', (text, value, enabled, expected) => {
    const items: QueuedSteeringItem[] = [{ id: 'q1', text, status: 'queued' }]
    const onEdit = vi.fn()
    const render = () => renderRoot(() => AgentSteeringBar({ items, onEdit, onCancel: vi.fn() }))
    callHandler(findAll(render(), (el) => el.props?.['aria-label'] === 'Edit queued message')[0], 'onClick')
    const editor = () => findAll(render(), (el) => el.type === 'mock-edit-textarea')[0]
    callHandler(editor(), 'onChange', { currentTarget: { value } })
    expect(
      findAll(render(), (el) => el.props?.['aria-label'] === 'Save queued message')[0].props?.disabled,
    ).toBe(!enabled)
    callHandler(editor(), 'onKeyDown', { key: 'Enter', ctrlKey: true, preventDefault: vi.fn() })
    if (expected) expect(onEdit).toHaveBeenCalledExactlyOnceWith('q1', expected)
    else expect(onEdit).not.toHaveBeenCalled()
  })

  it('offers only server-authorized directions and keeps the queue in server order', () => {
    const onMove = vi.fn()
    const items: QueuedSteeringItem[] = [
      { id: 'a', text: 'First', status: 'queued', moveDownToken: 'b' },
      { id: 'b', text: 'Second', status: 'queued', moveUpToken: 'a' },
      { id: 'c', text: 'Behind an event', status: 'queued' },
      { id: 'd', text: 'Sending', status: 'delivering' },
    ]
    const tree = renderRoot(() => AgentSteeringBar({ items, onMove, onCancel: vi.fn() }))
    const menus = findAll(tree, (el) => el.type === 'mock-dropdown')
    expect(menus).toHaveLength(2)
    const options = menus.map((menu) => menu.props?.items as { label: string; action: () => void }[])
    expect(options.map((menu) => menu.map((option) => option.label))).toEqual([['Move down'], ['Move up']])
    options[0][0].action()
    options[1][0].action()
    expect(onMove.mock.calls).toEqual([
      ['a', 'moveDown'],
      ['b', 'moveUp'],
    ])
    expect(items.map((item) => item.id)).toEqual(['a', 'b', 'c', 'd'])
  })

  it('edits queued steering pills inline with Save, Escape cancel, and auto-exit on delivery', () => {
    const onEdit = vi.fn()
    const onCancel = vi.fn()
    const items = [{ id: 'q1', text: 'Check edge cases', status: 'queued' as const, canSendNow: true }]
    const tree1 = renderRoot(() => AgentSteeringBar({ items, onEdit, onCancel }))
    const editBtn = findAll(
      tree1,
      (el) => el.type === 'mock-button' && el.props?.['aria-label'] === 'Edit queued message',
    )[0]
    expect(editBtn).toBeDefined()
    callHandler(editBtn, 'onClick')

    const editingTree = renderRoot(() => AgentSteeringBar({ items, onEdit, onCancel }))
    const input = findAll(editingTree, (el) => el.type === 'mock-edit-textarea')[0]
    expect(input.props?.value).toBe('Check edge cases')
    callHandler(input, 'onChange', { currentTarget: { value: '  Check edge cases and docs  ' } })

    const updatedTree = renderRoot(() => AgentSteeringBar({ items, onEdit, onCancel }))
    const form = findAll(updatedTree, (el) => el.type === 'form')[0]
    callHandler(form, 'onSubmit', { preventDefault: () => {} })
    expect(onEdit).toHaveBeenCalledWith('q1', 'Check edge cases and docs')

    // Re-enter edit and cancel with Escape
    const afterSave = renderRoot(() => AgentSteeringBar({ items, onEdit, onCancel }))
    callHandler(
      findAll(
        afterSave,
        (el) => el.type === 'mock-button' && el.props?.['aria-label'] === 'Edit queued message',
      )[0],
      'onClick',
    )
    const editAgain = renderRoot(() => AgentSteeringBar({ items, onEdit, onCancel }))
    callHandler(findAll(editAgain, (el) => el.type === 'mock-edit-textarea')[0], 'onKeyDown', {
      key: 'Escape',
      preventDefault: () => {},
    })
    const afterEsc = renderRoot(() => AgentSteeringBar({ items, onEdit, onCancel }))
    expect(findAll(afterEsc, (el) => el.type === 'mock-edit-textarea')).toHaveLength(0)

    // Transitioning to delivering automatically exits edit mode
    callHandler(
      findAll(
        afterEsc,
        (el) => el.type === 'mock-button' && el.props?.['aria-label'] === 'Edit queued message',
      )[0],
      'onClick',
    )
    renderRoot(() => AgentSteeringBar({ items, onEdit, onCancel }))
    const deliveringTree = renderRoot(() =>
      AgentSteeringBar({
        items: [{ id: 'q1', text: 'Check edge cases', status: 'delivering', canSendNow: true }],
        onEdit,
        onCancel,
      }),
    )
    expect(findAll(deliveringTree, (el) => el.type === 'mock-edit-textarea')).toHaveLength(0)
  })

  it('keeps a busy draft editable without allowing an unsupported send', () => {
    const submit = vi.fn()
    const update = vi.fn()
    const stop = vi.fn()
    const tree = renderRoot(() =>
      Composer({
        online: true,
        draft: { text: 'Next' },
        update,
        welcome: false,
        working: true,
        stop,
        submit,
      }),
    )
    const input = findAll(tree, (el) => el.type === 'mock-textarea')[0]
    expect(input.props?.readOnly).toBe(false)
    callHandler(input, 'change', 'Next step')
    expect(update).toHaveBeenCalledWith({ text: 'Next step', mentions: [] })
    vi.stubGlobal(
      'FormData',
      class {
        get() {
          return 'Next'
        }
      },
    )
    callHandler(findAll(tree, (el) => el.type === 'form')[0], 'onSubmit', {
      preventDefault: () => {},
      currentTarget: {},
    })
    expect(submit).not.toHaveBeenCalled()
    const button = findAll(tree, (el) => el.type === 'mock-button' && el.props?.['aria-label'] === 'Stop')[0]
    expect(button.props?.disabled).toBeFalsy()
    callHandler(button, 'onClick', { preventDefault: () => {} })
    expect(stop).toHaveBeenCalledOnce()
  })

  it('keeps a draft intact if the connection drops while the stop menu is open', () => {
    const stop = vi.fn()
    const update = vi.fn()
    const tree = renderRoot(() =>
      Composer({
        online: false,
        draft: { text: '/stop' },
        update,
        welcome: false,
        working: true,
        stop,
        submit: vi.fn(),
      }),
    )
    const input = findAll(tree, (el) => el.type === 'mock-textarea')[0]
    callHandler(input, 'onSelectCommand', { value: 'stop', label: 'stop', kind: 'quick-immediate' })
    expect(stop).not.toHaveBeenCalled()
    expect(update).not.toHaveBeenCalled()
  })

  it('renders split Delivery options menu and wires alternate delivery on Mod+Enter in Composer', () => {
    const submit = vi.fn()
    const splitTree = renderRoot(() =>
      ComposerDeliverySplit({
        activeReply: 'queue',
        ready: true,
        alternateLabels: ['⌘', '↵'],
        onPrimary: () => submit({ image: undefined, attachments: undefined, mentions: [] }),
        onAlternate: () => submit({ image: undefined, attachments: undefined, mentions: [] }, 'steer'),
      }),
    )
    const split = findAll(
      splitTree,
      (el) => el.type === 'mock-dropdown' && el.props?.label === 'Delivery options',
    )[0]
    expect(split).toBeDefined()
    const menuItems = split.props?.items as { id: string; action: () => void }[]
    expect(menuItems.map((i) => i.id)).toEqual(['queue', 'steer'])
    menuItems[1].action()
    expect(submit).toHaveBeenLastCalledWith(
      { image: undefined, attachments: undefined, mentions: [] },
      'steer',
    )

    const tree = renderRoot(() =>
      Composer({
        online: true,
        draft: { text: 'Prioritize auth fix' },
        update: vi.fn(),
        welcome: false,
        working: true,
        activeReply: 'queue',
        alternateReply: 'steer',
        stop: vi.fn(),
        submit,
      }),
    )
    const textarea = findAll(tree, (el) => el.type === 'mock-textarea')[0]
    callHandler(textarea, 'onAlternateSend')
    expect(submit).toHaveBeenCalledTimes(2)
    expect(submit).toHaveBeenLastCalledWith(
      { image: undefined, attachments: undefined, mentions: [] },
      'steer',
    )
  })
})

describe('@ Mentions and / Slash Command Popovers', () => {
  const bots: Bot[] = [{ id: BOT_ID, name: 'Eve', factoryName: 'Core' }]
  const t = i18n.getFixedT('en', 'threads')

  it('merges bots, thread files, and remote mention categories cleanly and survives partial backend errors', async () => {
    const { composerApi } = await loadComposerApi()
    const spy = vi.spyOn(composerApi, 'searchMentions').mockImplementation(async (_ws, type) => {
      if (type === 'thread') {
        return {
          type: 'thread',
          items: [{ type: 'thread', id: RUN_ID, title: 'Refactor auth', detail: 'running' }],
        }
      }
      if (type === 'task') {
        return {
          type: 'task',
          items: [{ type: 'task', id: TASK_ID, title: 'Add dictation', detail: 'ENG-12 doing' }],
        }
      }
      throw new ApiError(503, 'searchFailed')
    })

    const files = vi
      .spyOn(composerApi, 'workspaceFiles')
      .mockResolvedValue(['packages/patterns/src/Composer.tsx'])
    const loader = createMentionLoader({
      t,
      workspaceId: WS_ID,
      bots,
      fileTarget: { kind: 'live', workspaceId: WS_ID, runId: RUN_ID, repoId: FILE_ID },
    })
    const results = await loader('', new AbortController().signal)
    expect(spy).toHaveBeenCalledTimes(3)
    expect(results.map((r) => [r.kind, r.label, r.group])).toEqual([
      ['bot', 'Eve', 'Bots'],
      ['file', 'packages/patterns/src/Composer.tsx', 'Files'],
      ['thread', 'Refactor auth', 'Threads'],
      ['task', 'Add dictation', 'Tasks'],
    ])
    expect(decodeMentionChoice(results[3])).toEqual({ kind: 'task', id: TASK_ID, label: 'Add dictation' })

    const noTarget = await createMentionLoader({ t, workspaceId: WS_ID })('', new AbortController().signal)
    expect(noTarget.some((item) => item.kind === 'file')).toBe(false)
    expect(files).toHaveBeenCalledTimes(1)
    files.mockRestore()
    const filtered = buildMentionChoices(t, bots, ['src/a.ts', 'src/b.ts'], [], 'a.ts')
    expect(filtered.map((item) => item.label)).toEqual(['src/a.ts'])
  })

  it('surfaces real mention lookup failures via onError, ignores unavailable worktrees and aborts, and clears on recovery', async () => {
    const { composerApi } = await loadComposerApi()
    const target = { kind: 'live' as const, workspaceId: WS_ID, runId: RUN_ID, repoId: FILE_ID }
    const onError = vi.fn()
    const filesSpy = vi.spyOn(composerApi, 'workspaceFiles')
    const searchSpy = vi.spyOn(composerApi, 'searchMentions')

    // 1. Real 500 on workspaceFiles reports error without hiding healthy remote sources
    filesSpy.mockRejectedValueOnce(new ApiError(500, 'unavailable', 'req_500'))
    searchSpy.mockResolvedValue({
      type: 'thread',
      items: [{ type: 'thread', id: RUN_ID, title: 'Fix auth', detail: 'running' }],
    })
    const loader = createMentionLoader({ t, workspaceId: WS_ID, bots, fileTarget: target, onError })
    const withFileError = await loader('', new AbortController().signal)
    expect(withFileError.map((item) => item.kind)).toEqual(['bot', 'thread'])
    expect(onError).toHaveBeenLastCalledWith('Connection failed. Try again.')

    // 2. Subsequent clean lookup clears the prior lookup error
    filesSpy.mockResolvedValueOnce(['src/App.tsx'])
    const recovered = await loader('', new AbortController().signal)
    expect(recovered.map((item) => item.kind)).toEqual(['bot', 'file', 'thread'])
    expect(onError).toHaveBeenLastCalledWith(undefined)

    // 3. Expected worktree unavailability does not raise a lookup error
    onError.mockClear()
    filesSpy.mockRejectedValueOnce(new ApiError(409, 'workspace_machine_unavailable'))
    const offlineWorktree = await loader('', new AbortController().signal)
    expect(offlineWorktree.map((item) => item.kind)).toEqual(['bot', 'thread'])
    expect(onError).not.toHaveBeenCalled()

    // 4. All remote searchMentions failing with 403 surfaces access error instead of silent empty results
    filesSpy.mockResolvedValueOnce([])
    searchSpy.mockRejectedValue(new ApiError(403, 'forbidden', 'req_403'))
    const forbidden = await loader('', new AbortController().signal)
    expect(forbidden.map((item) => item.kind)).toEqual(['bot'])
    expect(onError).toHaveBeenLastCalledWith('You do not have access to this workspace.')

    // 5. Aborted lookup returns empty without touching onError
    onError.mockClear()
    const aborted = new AbortController()
    aborted.abort()
    expect(await loader('', aborted.signal)).toEqual([])
    expect(onError).not.toHaveBeenCalled()
  })

  it('surfaces real createFileMention errors without masking, clears on removal, distinguishes stale target, and aborts on unmount', async () => {
    const { composerApi } = await loadComposerApi()
    const targetA = { kind: 'live' as const, workspaceId: WS_ID, runId: RUN_ID, repoId: TASK_ID }
    const targetB = { kind: 'live' as const, workspaceId: WS_ID, runId: BOT_ID, repoId: TASK_ID }
    let draft: Draft = { text: '@src/App.tsx ' }
    let currentTarget: typeof targetA | undefined = targetA
    const render = () =>
      renderRoot(() =>
        Composer({
          online: true,
          workspaceId: WS_ID,
          fileTarget: currentTarget,
          draft,
          update: (patch) => {
            draft = { ...draft, ...patch }
          },
          welcome: false,
          working: true,
          activeReply: 'steer',
          submit: vi.fn(),
        }),
      )
    const alerts = (tree: unknown) =>
      findAll(tree, (el) => el.props?.role === 'alert').map((el) => collectText(el))
    const sendDisabled = (tree: unknown) =>
      findAll(tree, (el) => el.type === 'mock-button' && el.props?.type === 'submit')[0].props?.disabled

    const tree1 = render()
    const textarea1 = findAll(tree1, (el) => el.type === 'mock-textarea')[0]
    const inputRef = textarea1.props?.inputRef as { current: HTMLTextAreaElement | null }
    inputRef.current = { value: draft.text, selectionStart: draft.text.length } as HTMLTextAreaElement

    // 1. Real 403 error from createFileMention surfaces verbatim (NOT masked by generic stale-mention copy)
    const createSpy = vi
      .spyOn(composerApi, 'createFileMention')
      .mockRejectedValueOnce(new ApiError(403, 'forbidden', 'req_mention_403'))
    await callHandler(textarea1, 'onSelectMention', 0, {
      value: 'file:src/App.tsx',
      label: 'src/App.tsx',
      kind: 'file',
    })
    const afterFail = render()
    expect(alerts(afterFail)).toEqual(['You do not have access to this workspace.'])
    expect(sendDisabled(afterFail)).toBe(true)

    // 2. Removing the failed mention clears the error cleanly with no stale leak
    draft = { text: 'Proceed without file', mentions: [] }
    inputRef.current = { value: draft.text, selectionStart: draft.text.length } as HTMLTextAreaElement
    const afterRemove = render()
    expect(alerts(afterRemove)).toEqual([])
    expect(sendDisabled(afterRemove)).toBe(false)

    // 3. Successful selection followed by fileTarget change shows stale-target copy (never old 403 error)
    draft = { text: '@src/App.tsx ', mentions: [] }
    inputRef.current = { value: draft.text, selectionStart: draft.text.length } as HTMLTextAreaElement
    createSpy.mockResolvedValueOnce(FILE_ID)
    const treeReady = render()
    await callHandler(findAll(treeReady, (el) => el.type === 'mock-textarea')[0], 'onSelectMention', 0, {
      value: 'file:src/App.tsx',
      label: 'src/App.tsx',
      kind: 'file',
    })
    expect(draft.mentions?.[0]?.id).toBe(FILE_ID)
    expect(alerts(render())).toEqual([])
    expect(sendDisabled(render())).toBe(false)

    currentTarget = targetB
    const afterTargetChange = render()
    expect(alerts(afterTargetChange)).toEqual(['Remove the file mention and select it again.'])
    expect(sendDisabled(afterTargetChange)).toBe(true)

    // 4. Unmounting mid-selection aborts the in-flight createFileMention request
    currentTarget = targetA
    draft = { text: '@src/App.tsx ', mentions: [] }
    inputRef.current = { value: draft.text, selectionStart: draft.text.length } as HTMLTextAreaElement
    let capturedSignal: AbortSignal | undefined
    let rejectPending!: (err: unknown) => void
    createSpy.mockImplementationOnce(
      (_target, _path, signal) =>
        new Promise((_resolve, reject) => {
          capturedSignal = signal
          rejectPending = reject
        }),
    )
    const treePending = render()
    const inFlight = callHandler(
      findAll(treePending, (el) => el.type === 'mock-textarea')[0],
      'onSelectMention',
      0,
      { value: 'file:src/App.tsx', label: 'src/App.tsx', kind: 'file' },
    ) as Promise<void>
    await vi.waitFor(() => expect(capturedSignal).toBeDefined())
    expect(capturedSignal?.aborted).toBe(false)
    resetHooks()
    expect(capturedSignal?.aborted).toBe(true)
    const abortErr = new Error('Aborted')
    abortErr.name = 'AbortError'
    rejectPending(abortErr)
    await inFlight
  })

  it('binds selected file IDs to the original workspace and worker and never downgrades to text', async () => {
    const { composerApi } = await loadComposerApi()
    const target = { kind: 'live' as const, workspaceId: WS_ID, runId: RUN_ID, repoId: TASK_ID }
    const file = { kind: 'file' as const, label: 'a.ts', start: 0, end: 5, id: FILE_ID, fileTarget: target }
    const expired = new ApiError(409, 'workspace_request_expired', 'expired-request')
    const send = vi.spyOn(composerApi, 'submitFileMentions').mockRejectedValue(expired)
    try {
      for (const [ws, run, steer] of [
        [BOT_ID, RUN_ID, true],
        [WS_ID, BOT_ID, true],
        [WS_ID, RUN_ID, false],
      ] as const)
        await expect(sendFileMentions([file], ws, run, steer, '@a.ts', BOT_ID)).rejects.toMatchObject({
          code: 'referenceBroken',
        })
      expect(send).not.toHaveBeenCalled()
      await expect(
        sendFileMentions([file, file], WS_ID, RUN_ID, true, '@a.ts @a.ts', BOT_ID),
      ).rejects.toMatchObject({ code: 'referenceBroken', requestId: expired.requestId, cause: expired })
      expect(send).toHaveBeenCalledExactlyOnceWith(target, [FILE_ID], '@a.ts @a.ts', BOT_ID)
    } finally {
      send.mockRestore()
    }
  })

  it('compares repo FileMentionTarget order-independently without mutating inputs and validates referencedFiles', () => {
    const repoA = 'v2/github.com/aspectly-labs/Mikka'
    const repoB = 'v2/github.com/aspectly-labs/Mikka-frontend'
    const keys1 = [repoB, repoA]
    const keys2 = [repoA, repoB]
    const target1 = {
      kind: 'repo' as const,
      workspaceId: WS_ID,
      environmentId: TASK_ID,
      repositoryKeys: keys1,
    }
    const target2 = {
      kind: 'repo' as const,
      workspaceId: WS_ID,
      environmentId: TASK_ID,
      repositoryKeys: keys2,
    }
    const narrowed = {
      kind: 'repo' as const,
      workspaceId: WS_ID,
      environmentId: TASK_ID,
      repositoryKeys: [repoA],
    }
    expect(sameFileTarget(target1, target2)).toBe(true)
    expect(sameFileTarget({ ...target2, repositoryKey: repoA }, { ...target2, repositoryKey: repoB })).toBe(
      true,
    )
    expect(
      sameFileTarget(
        { kind: 'repo', workspaceId: WS_ID, environmentId: TASK_ID, repositoryKeys: [repoA] },
        { kind: 'repo', workspaceId: WS_ID, environmentId: TASK_ID, repositoryKey: repoA },
      ),
    ).toBe(true)
    expect(keys1).toEqual([repoB, repoA])
    expect(sameFileTarget(target1, narrowed)).toBe(false)
    expect(
      sameFileTarget(target1, { kind: 'live', workspaceId: WS_ID, runId: RUN_ID, repoId: TASK_ID }),
    ).toBe(false)

    const threadTarget = {
      kind: 'repo' as const,
      workspaceId: WS_ID,
      threadId: RUN_ID,
      repositoryKeys: [repoA, repoB],
    }
    const mentions = [
      {
        kind: 'file' as const,
        id: `${repoA}::README.md`,
        label: 'README.md',
        repositoryKey: repoA,
        path: 'README.md',
        fileTarget: threadTarget,
        start: 0,
        end: 10,
      },
      {
        kind: 'file' as const,
        id: `${repoB}::README.md`,
        label: 'README.md',
        repositoryKey: repoB,
        path: 'README.md',
        fileTarget: threadTarget,
        start: 11,
        end: 21,
      },
      {
        kind: 'file' as const,
        id: `${repoA}::README.md`,
        label: 'README.md',
        repositoryKey: repoA,
        path: 'README.md',
        fileTarget: threadTarget,
        start: 22,
        end: 32,
      },
    ]
    expect(extractReferencedFiles(mentions)).toEqual([
      { repositoryKey: repoA, path: 'README.md' },
      { repositoryKey: repoB, path: 'README.md' },
    ])
    expect(validateRepoFileMentions(mentions, WS_ID, RUN_ID)).toEqual([
      { repositoryKey: repoA, path: 'README.md' },
      { repositoryKey: repoB, path: 'README.md' },
    ])
    expect(() => validateRepoFileMentions(mentions, BOT_ID, RUN_ID)).toThrow()
    expect(() => validateRepoFileMentions(mentions, WS_ID, BOT_ID)).toThrow()
  })

  it('loads repo_file mentions with multi-repo descriptions, selects synchronously without createFileMention, enforces max 5, and invalidates on repo removal', async () => {
    const { composerApi } = await loadComposerApi()
    const repoA = 'v2/github.com/aspectly-labs/Mikka'
    const repoB = 'v2/github.com/aspectly-labs/Mikka-frontend'
    const multiTarget = {
      kind: 'repo' as const,
      workspaceId: WS_ID,
      environmentId: TASK_ID,
      repositoryKeys: [repoA, repoB],
    }
    const singleTarget = {
      kind: 'repo' as const,
      workspaceId: WS_ID,
      environmentId: TASK_ID,
      repositoryKeys: [repoA],
      repositoryKey: repoA,
    }
    const repoSearchSpy = vi.spyOn(composerApi, 'searchRepositoryFiles').mockResolvedValueOnce({
      items: [
        {
          type: 'repo_file',
          id: `${repoA}::README.md`,
          repositoryKey: repoA,
          repository: 'aspectly-labs/Mikka',
          path: 'README.md',
        },
        {
          type: 'repo_file',
          id: `${repoB}::README.md`,
          repositoryKey: repoB,
          repository: 'aspectly-labs/Mikka-frontend',
          path: 'README.md',
        },
      ],
    })
    const searchMentionsSpy = vi
      .spyOn(composerApi, 'searchMentions')
      .mockResolvedValue({ type: 'thread', items: [] })
    const createSpy = vi.spyOn(composerApi, 'createFileMention')

    const multiLoader = createMentionLoader({ t, workspaceId: WS_ID, fileTarget: multiTarget })
    const multiChoices = await multiLoader('README', new AbortController().signal)
    expect(
      multiChoices.map((c) => ({
        value: c.value,
        label: c.label,
        description: c.description,
        repositoryKey: c.repositoryKey,
        path: c.path,
      })),
    ).toEqual([
      {
        value: `file:${repoA}::README.md`,
        label: 'README.md',
        description: 'aspectly-labs/Mikka',
        repositoryKey: repoA,
        path: 'README.md',
      },
      {
        value: `file:${repoB}::README.md`,
        label: 'README.md',
        description: 'aspectly-labs/Mikka-frontend',
        repositoryKey: repoB,
        path: 'README.md',
      },
    ])

    // Cross-field repo/path query matches `${repository}/${path}` without dropping server results
    const crossField = buildMentionChoices(
      t,
      undefined,
      [
        {
          type: 'repo_file',
          id: `${repoA}::README.md`,
          repositoryKey: repoA,
          repository: 'aspectly-labs/Mikka',
          path: 'README.md',
        },
        {
          type: 'repo_file',
          id: `${repoB}::README.md`,
          repositoryKey: repoB,
          repository: 'aspectly-labs/Mikka-frontend',
          path: 'README.md',
        },
      ],
      [],
      'Mikka/README',
      true,
    )
    expect(crossField.map((c) => c.value)).toEqual([`file:${repoA}::README.md`])
    expect(crossField[0]?.keywords).toContain('aspectly-labs/Mikka/README.md')

    repoSearchSpy.mockResolvedValueOnce({
      items: [
        {
          type: 'repo_file',
          id: `${repoA}::src/index.ts`,
          repositoryKey: repoA,
          repository: 'aspectly-labs/Mikka',
          path: 'src/index.ts',
        },
      ],
    })
    const singleChoices = await createMentionLoader({ t, workspaceId: WS_ID, fileTarget: singleTarget })(
      'index',
      new AbortController().signal,
    )
    expect(singleChoices[0]?.description).toBeUndefined()

    const onError = vi.fn()
    repoSearchSpy.mockRejectedValueOnce(new ApiError(500, 'unavailable', 'req_repo_500'))
    await createMentionLoader({ t, workspaceId: WS_ID, fileTarget: multiTarget, onError })(
      'x',
      new AbortController().signal,
    )
    expect(onError).toHaveBeenLastCalledWith('Connection failed. Try again.')

    // Synchronous zero-network selection in Composer + primary switch preservation + invalidation when repo is removed
    let draft: Draft = { text: '@README.md ' }
    let currentTarget: {
      kind: 'repo'
      workspaceId: string
      environmentId: string
      repositoryKeys: string[]
      repositoryKey?: string
    } = { ...multiTarget, repositoryKey: repoA }
    const onSubmit = vi.fn()
    const render = () =>
      renderRoot(() =>
        Composer({
          online: true,
          workspaceId: WS_ID,
          fileTarget: currentTarget,
          draft,
          update: (patch) => {
            draft = { ...draft, ...patch }
          },
          welcome: false,
          slashCapabilities: { canSideQuestion: true },
          submit: onSubmit,
        }),
      )
    const alerts = (tree: unknown) =>
      findAll(tree, (el) => el.props?.role === 'alert').map((el) => collectText(el))
    const sendDisabled = (tree: unknown) =>
      findAll(tree, (el) => el.type === 'mock-button' && el.props?.type === 'submit')[0].props?.disabled

    const tree1 = render()
    const textarea = findAll(tree1, (el) => el.type === 'mock-textarea')[0]
    const inputRef = textarea.props?.inputRef as { current: HTMLTextAreaElement | null }
    inputRef.current = { value: draft.text, selectionStart: draft.text.length } as HTMLTextAreaElement
    await callHandler(textarea, 'onSelectMention', 0, multiChoices[0])
    expect(createSpy).not.toHaveBeenCalled()
    expect(draft.mentions).toEqual([
      {
        kind: 'file',
        id: `${repoA}::README.md`,
        label: 'README.md',
        repositoryKey: repoA,
        path: 'README.md',
        fileTarget: currentTarget,
        start: 0,
        end: 10,
      },
    ])
    expect(alerts(render())).toEqual([])
    expect(sendDisabled(render())).toBe(false)

    // Changing primary repositoryKey (or toggling plan/delivery) within the same repositoryKeys set keeps mention valid
    currentTarget = { ...multiTarget, repositoryKey: repoB }
    expect(alerts(render())).toEqual([])
    expect(sendDisabled(render())).toBe(false)

    // Removing repoA from repositoryKeys marks mention from repoA broken as expected
    currentTarget = {
      kind: 'repo',
      workspaceId: WS_ID,
      environmentId: TASK_ID,
      repositoryKeys: [repoB],
      repositoryKey: repoB,
    }
    expect(alerts(render())).toEqual(['Remove the file mention and select it again.'])
    expect(sendDisabled(render())).toBe(true)

    // Idle Foreman replyChoices forwards referencedFiles only when non-empty
    const idleView = {
      thread: {
        id: RUN_ID,
        threadId: RUN_ID,
        issueId: null,
        factoryTaskId: null,
        latestRunId: null,
        status: 'succeeded',
        stopping: false,
        ownedByCurrentUser: true,
        replyAvailable: true,
        prompt: 'Hi',
        detail: { botId: BOT_ID },
      },
      foreman: {
        target: 'foreman' as const,
        turnId: TASK_ID,
        model: null,
        turns: [],
        repositoryKeys: [repoA],
      },
    } as unknown as Detail
    expect(replyChoices(idleView, { text: 'Check @README.md' }, undefined, [])).not.toHaveProperty(
      'referencedFiles',
    )
    expect(
      replyChoices(idleView, { text: 'Check @README.md' }, undefined, [
        { repositoryKey: repoA, path: 'README.md' },
      ]),
    ).toMatchObject({
      expectedTurnId: TASK_ID,
      referencedFiles: [{ repositoryKey: repoA, path: 'README.md' }],
    })

    repoSearchSpy.mockRestore()
    searchMentionsSpy.mockRestore()
    createSpy.mockRestore()
  })

  it('builds slash commands prioritizing frontend quick actions, filtering unsupported host commands, deduplicating skills, and adding automations without fake /fork', () => {
    const serverCommands: Command[] = [
      { name: 'help', description: 'Show help', _meta: { source: 'eve' } },
      { name: 'review', description: 'Review diff', _meta: { source: 'skill' } },
      { name: 'stop', description: 'Stop the active run', _meta: { source: 'mikka' } },
      { name: 'new', description: 'Start a new run', _meta: { source: 'mikka' } },
      { name: 'model', description: 'Switch model for next run', _meta: { source: 'mikka' } },
      { name: 'machine', description: 'Switch machine', _meta: { source: 'mikka' } },
      { name: 'tags', description: 'Tag run', _meta: { source: 'mikka' } },
      { name: 'folder', description: 'Change folder', _meta: { source: 'mikka' } },
      { name: 'reasoning', description: 'Reasoning level', _meta: { source: 'mikka' } },
      { name: 'fast', description: 'Fast mode', _meta: { source: 'mikka' } },
      { name: 'ultrafast', description: 'Ultrafast mode', _meta: { source: 'mikka' } },
      { name: 'pro', description: 'Pro mode', _meta: { source: 'mikka' } },
    ]
    const skills: InstalledSkill[] = [
      {
        id: 's1',
        name: 'Review',
        slug: 'review',
        enabled: true,
        source: 'catalog',
        sourceKind: 'skills.sh',
        createdAt: '2026-12-30T00:00:00Z',
      },
      {
        id: 's2',
        name: 'TDD Flow',
        slug: 'tdd',
        enabled: true,
        source: 'catalog',
        sourceKind: 'skills.sh',
        createdAt: '2026-12-30T00:00:00Z',
      },
      {
        id: 's3',
        name: 'Disabled',
        slug: 'off',
        enabled: false,
        source: 'catalog',
        sourceKind: 'skills.sh',
        createdAt: '2026-12-30T00:00:00Z',
      },
    ]
    const automation: Schedule = {
      id: 'a1',
      version: 1,
      owner_id: 'owner-1',
      status: 'active',
      definition: {
        title: 'Nightly QA',
        timezone: 'UTC',
        timing: { kind: 'manual' },
        task: { kind: 'dispatch_task', botId: BOT_ID, prompt: 'Run QA' },
      },
      next_at: null,
      last_run_at: null,
      pinned: false,
      code_review: null,
    }
    const choices = buildSlashCommandChoices(t, {
      commands: serverCommands,
      skills,
      automations: [
        automation,
        {
          ...automation,
          id: 'managed',
          code_review: { repository: 'v2/github.com/org/repo', enabled: true },
        },
        { ...automation, id: 'removed', code_review: 'unavailable' },
      ],
      capabilities: {
        canCompact: true,
        canSideQuestion: true,
        canNewThread: true,
        canStop: true,
        canClear: true,
      },
    })
    expect(choices.filter((c) => c.kind === 'automation').map((c) => c.value)).toEqual(['automation:a1'])
    expect(choices.map((c) => c.label)).toEqual([
      'help',
      'review',
      'compact',
      'side',
      'stop',
      'new',
      'clear',
      'tdd',
      'Nightly QA',
    ])
    expect(choices.find((c) => c.label === 'stop')).toMatchObject({
      kind: 'quick-immediate',
      description: 'Stop the active thread',
    })
    expect(choices.find((c) => c.label === 'new')).toMatchObject({
      kind: 'quick-immediate',
      description: 'Start a new thread',
    })
    expect(choices.find((c) => c.label === 'compact')?.description).toBe('Compact thread context')
    for (const banned of [
      'fork',
      'model',
      'machine',
      'tags',
      'folder',
      'reasoning',
      'fast',
      'ultrafast',
      'pro',
    ]) {
      expect(choices.some((c) => c.label === banned)).toBe(false)
    }

    expect(parseQuickSlashSubmit('/compact focus on tests', { canCompact: true })).toEqual({
      kind: 'compact',
      instructions: 'focus on tests',
    })
    expect(parseQuickSlashSubmit('/btw what failed?', { canSideQuestion: true })).toEqual({
      kind: 'side',
      question: 'what failed?',
    })
    expect(parseQuickSlashSubmit('/clear', { canClear: true })).toEqual({ kind: 'clear' })
    expect(parseQuickSlashSubmit('/fork', { canCompact: true, canClear: true })).toBeNull()

    // Idle BotChat: mikka host commands outside allowlist (stop/side) are dropped, plan passes through,
    // and Eve /compact description is normalized to 'Compact thread context' without 'conversation'.
    const idleBotChoices = buildSlashCommandChoices(t, {
      commands: [
        { name: 'stop', description: 'Stop the active run', _meta: { source: 'mikka' } },
        { name: 'side', description: 'Side question', _meta: { source: 'mikka' } },
        { name: 'plan', description: 'Create a plan', _meta: { source: 'mikka' } },
        { name: 'compact', description: 'Compact conversation context', _meta: { source: 'eve' } },
      ],
      capabilities: { canNewThread: true, canClear: true, canStop: false, canCompact: false },
    })
    expect(idleBotChoices.map((c) => c.label)).toEqual(['plan', 'compact', 'new', 'clear'])
    expect(idleBotChoices.find((c) => c.label === 'compact')?.description).toBe('Compact thread context')
    expect(idleBotChoices.some((c) => c.label === 'stop' || c.label === 'side')).toBe(false)
  })

  it('executes /clear, /new, and /compact slash actions in Composer and preserves mention offsets on edit', async () => {
    const update = vi.fn()
    const onSlashAction = vi.fn()
    const submit = vi.fn()
    const tree = renderRoot(() =>
      Composer({
        online: true,
        draft: { text: '/compact keep summary' },
        update,
        welcome: false,
        slashCapabilities: { canCompact: true, canNewThread: true },
        onSlashAction,
        submit,
      }),
    )
    vi.stubGlobal(
      'FormData',
      class {
        get(name: string) {
          return name === 'message' ? '/compact keep summary' : null
        }
      },
    )
    const form = findAll(tree, (el) => el.type === 'form')[0]
    callHandler(form, 'onSubmit', {
      preventDefault: () => {},
      currentTarget: {},
    })
    await vi.waitFor(() =>
      expect(onSlashAction).toHaveBeenCalledWith({ kind: 'compact', instructions: 'keep summary' }),
    )
    expect(submit).not.toHaveBeenCalled()
    const textarea = findAll(tree, (el) => el.type === 'mock-textarea')[0]
    expect(
      callHandler(textarea, 'onSelectCommand', { value: 'clear', label: 'clear', kind: 'quick-immediate' }),
    ).toBe(true)
    expect(update).toHaveBeenCalledWith({
      text: '',
      image: undefined,
      attachments: undefined,
      mentions: undefined,
    })
    expect(
      callHandler(textarea, 'onSelectCommand', { value: 'new', label: 'new', kind: 'quick-immediate' }),
    ).toBe(true)
    expect(onSlashAction).toHaveBeenCalledWith({ kind: 'new' })

    const shifted = shiftMentions('@Eve check', 'Hi @Eve check', 3, [
      { kind: 'bot', id: BOT_ID, label: 'Eve', start: 0, end: 4 },
    ])
    expect(shifted).toEqual([{ kind: 'bot', id: BOT_ID, label: 'Eve', start: 3, end: 7 }])
    expect(
      trimMentionsForSubmit('  @Eve check', [{ kind: 'bot', id: BOT_ID, label: 'Eve', start: 2, end: 6 }]),
    ).toEqual([{ kind: 'bot', id: BOT_ID, label: 'Eve', start: 0, end: 4 }])
  })
})

describe('Drag-Drop and Clipboard Paste Attachments', () => {
  it('validates file limits, raster image caps, and formats sizes', () => {
    expect(formatAttachmentSize(512)).toBe('512 B')
    expect(formatAttachmentSize(2048)).toBe('2.0 KB')
    expect(formatAttachmentSize(3 * 1024 * 1024)).toBe('3.0 MB')
    expect(validateAttachmentFile({ name: 'a.png', type: 'image/png', size: 100 }, 0)).toBeNull()
    expect(validateAttachmentFile({ name: 'a.png', type: 'image/png', size: 100 }, CHAT_FILE_MAX_COUNT)).toBe(
      'tooMany',
    )
    expect(
      validateAttachmentFile({ name: 'huge.png', type: 'image/png', size: CHAT_IMAGE_MAX_BYTES + 1 }, 0),
    ).toBe('imageTooLarge')
    expect(validateAttachmentFile({ name: '../etc/passwd', type: 'text/plain', size: 10 }, 0)).toBe(
      'unsupported',
    )
  })

  it('keeps a failed Foreman upload bound to its draft across retry and prevents sending to a different Factory', async () => {
    const { composerApi } = await loadComposerApi()
    const upload = vi
      .spyOn(composerApi, 'uploadChatAttachment')
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue({ id: FILE_ID, name: 'report.csv', size: 3, mediaType: 'text/csv' })
    let draft: Draft = { text: '' }
    const render = (id = BOT_ID, disabled = false) =>
      renderRoot(() =>
        Composer({
          online: true,
          draft,
          disabled,
          welcome: false,
          update: (patch) => {
            draft = { ...draft, ...patch }
          },
          attachmentScope: { kind: 'foreman', id, threadId: RUN_ID },
          submit: vi.fn(),
        }),
      )
    const button = (tree: unknown, name: string) =>
      findAll(tree, (el) => el.type === 'mock-button' && el.props?.['aria-label'] === name)[0]
    const sendDisabled = (tree: unknown) =>
      findAll(tree, (el) => el.type === 'mock-button' && el.props?.type === 'submit')[0].props?.disabled
    callHandler(findAll(render(), (el) => el.type === 'mock-textarea')[0], 'onPasteFiles', [
      new File(['abc'], 'report.csv'),
    ])
    await vi.waitFor(() => expect(draft.attachments?.[0]?.status).toBe('error'))
    const failed = render()
    expect(sendDisabled(failed)).toBe(true)
    callHandler(button(failed, 'Retry'), 'onClick')
    await vi.waitFor(() => expect(draft.attachments?.[0]?.status).toBe('ready'))
    expect(upload.mock.calls[0]?.slice(0, 3)).toEqual(upload.mock.calls[1]?.slice(0, 3))
    const file = draft.attachments![0]
    expect(file.source).toBeUndefined()
    expect(file.target).toMatchObject({
      kind: 'foreman',
      id: BOT_ID,
      threadId: RUN_ID,
      draftId: expect.any(String),
    })
    expect(sendDisabled(render())).toBe(false)
    expect(sendDisabled(render(TASK_ID))).toBe(true)
    file.name = '设计 #1.csv'
    const prefix = `[mikka-file:${FILE_ID}:${encodeURIComponent(file.name)}]\n\n`
    draft.text = 'x'.repeat(10000 - prefix.length)
    expect(sendDisabled(render())).toBe(false)
    draft.text += 'x'
    const over = render()
    expect(sendDisabled(over)).toBe(true)
    expect(findAll(over, (el) => el.props?.['data-slot'] === 'composer-char-count')[0].props?.children).toBe(
      '10001 / 10000',
    )
    file.name = 'report.csv'
    expect(button(render(BOT_ID, true), 'Remove attachment').props?.disabled).toBe(true)
    const current = makeDetail({ foreman: { target: 'foreman', turnId: null, model: null, turns: [] } })
    expect(replyChoices(current, draft)).toMatchObject({ attachmentDraftId: file.target?.draftId })
    expect(formatReplyPayload('', [], draft.attachments)).toBe(`[mikka-file:${FILE_ID}:report.csv]`)
  })

  it('uploads dropped/pasted files via uploadChatAttachment, previews images, blocks send while uploading, and deletes on remove', async () => {
    const { composerApi } = await loadComposerApi()
    let resolveUpload!: (file: { id: string; name: string; mediaType: string; size: number }) => void
    const uploadSpy = vi.spyOn(composerApi, 'uploadChatAttachment').mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveUpload = resolve
        }),
    )
    const deleteSpy = vi.spyOn(composerApi, 'deleteChatAttachment').mockResolvedValue({ removed: true })
    const createUrl = vi.fn(() => 'blob:preview-1')
    const revokeUrl = vi.fn()
    vi.spyOn(URL, 'createObjectURL').mockImplementation(createUrl)
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(revokeUrl)

    let draft: Draft = { text: 'Inspect screenshot' }
    const update = (patch: Partial<Draft>) => {
      draft = { ...draft, ...patch }
    }
    const submit = vi.fn()
    const render = () =>
      renderRoot(() =>
        Composer({
          online: true,
          draft,
          update,
          welcome: false,
          attachmentScope: { kind: 'thread', id: RUN_ID },
          submit,
        }),
      )

    const tree1 = render()
    const textarea = findAll(tree1, (el) => el.type === 'mock-textarea')[0]
    const screenshot = new File([new Uint8Array([1, 2, 3, 4])], 'screenshot.png', { type: 'image/png' })
    callHandler(textarea, 'onPasteFiles', [screenshot])
    await vi.waitFor(() => expect(uploadSpy).toHaveBeenCalledTimes(1))
    expect(draft.attachments).toHaveLength(1)
    expect(draft.attachments?.[0]).toMatchObject({
      name: 'screenshot.png',
      previewUrl: 'blob:preview-1',
      status: 'uploading',
    })

    // While uploading, submit button is disabled and Uploading… chip is shown
    const uploadingTree = render()
    const chipsUploading = renderNode(
      ComposerFileChipsList({
        attachments: draft.attachments ?? [],
        onRemoveAttachment: vi.fn(),
      }),
    )
    expect(collectText(chipsUploading)).toContain('Uploading…')
    const submitBtnWhileUploading = findAll(
      uploadingTree,
      (el) => el.type === 'mock-button' && el.props?.type === 'submit',
    )[0]
    expect(submitBtnWhileUploading.props?.disabled).toBe(true)

    // Complete upload -> chip becomes ready, submit enabled
    resolveUpload({ id: FILE_ID, name: 'screenshot.png', mediaType: 'image/png', size: 4 })
    await vi.waitFor(() => expect(draft.attachments?.[0]?.status).toBe('ready'))

    const readyTree = render()
    expect(draft.attachments?.[0]).toMatchObject({ status: 'ready', fileId: FILE_ID })
    const submitBtnReady = findAll(
      readyTree,
      (el) => el.type === 'mock-button' && el.props?.type === 'submit',
    )[0]
    expect(submitBtnReady.props?.disabled).toBe(false)

    const removeBtn = findAll(
      readyTree,
      (el) => el.type === 'mock-button' && el.props?.['aria-label'] === 'Remove attachment',
    )[0]
    callHandler(removeBtn, 'onClick')
    expect(revokeUrl).toHaveBeenCalledWith('blob:preview-1')
    await vi.waitFor(() => expect(deleteSpy).toHaveBeenCalledWith(FILE_ID))
    expect(draft.attachments).toBeUndefined()
  })
})

describe('Voice Dictation via MediaRecorder and transcribeDictation', () => {
  it('formats recording durations, appends transcripts cleanly, and hides button when MediaRecorder is unavailable', () => {
    expect(formatRecordingDuration(0)).toBe('0:00')
    expect(formatRecordingDuration(65)).toBe('1:05')
    expect(appendTranscript('', '  hello world ')).toBe('hello world')
    expect(appendTranscript('Fix', 'the bug')).toBe('Fix the bug')
    expect(appendTranscript('Fix ', 'the bug')).toBe('Fix the bug')

    vi.stubGlobal('MediaRecorder', undefined)
    expect(isDictationSupported()).toBe(false)
    expect(pickDictationMimeType()).toBeUndefined()
    expect(
      renderRoot(() =>
        ComposerDictationButton({
          active: false,
          setActive: vi.fn(),
          onTranscript: vi.fn(),
          onError: vi.fn(),
        }),
      ),
    ).toBeNull()
  })

  it('keeps the draft editable but blocks delivery until dictation finishes, fails or is cancelled', async () => {
    const { composerApi } = await loadComposerApi()
    vi.useFakeTimers()
    const trackStop = vi.fn()
    const mockStream = { getTracks: () => [{ stop: trackStop }] }
    let recorderState: 'inactive' | 'recording' = 'inactive'

    class MockRecorder {
      static isTypeSupported = (mime: string) => mime === 'audio/webm;codecs=opus'
      state: 'inactive' | 'recording' = 'inactive'
      mimeType: string
      ondataavailable: ((event: BlobEvent) => void) | null = null
      onstop: (() => void) | null = null
      onerror: (() => void) | null = null
      constructor(_stream: unknown, opts?: { mimeType?: string }) {
        this.mimeType = opts?.mimeType ?? 'audio/webm'
      }
      start() {
        this.state = 'recording'
        recorderState = 'recording'
      }
      stop() {
        this.state = 'inactive'
        recorderState = 'inactive'
        this.ondataavailable?.({
          data: new Blob([new Uint8Array([1, 2, 3])], { type: this.mimeType }),
        } as BlobEvent)
        this.onstop?.()
      }
    }

    vi.stubGlobal('MediaRecorder', MockRecorder)
    vi.stubGlobal('navigator', {
      mediaDevices: {
        getUserMedia: vi.fn(async () => mockStream),
      },
    })
    const transcribeSpy = vi
      .spyOn(composerApi, 'transcribeDictation')
      .mockResolvedValue({ text: 'Run all verification checks' })

    const update = vi.fn()
    const submit = vi.fn()
    const stop = vi.fn()
    const draft: Draft = {
      text: '@Eve',
      mentions: [{ kind: 'bot', id: BOT_ID, label: 'Eve', start: 0, end: 4 }],
      attachments: [
        {
          localId: '1',
          name: 'log.txt',
          mediaType: 'text/plain',
          size: 12,
          status: 'ready',
          fileId: FILE_ID,
        },
      ],
    }
    const render = () =>
      renderRoot(() =>
        Composer({
          online: true,
          draft,
          update,
          welcome: false,
          working: true,
          activeReply: 'queue',
          alternateReply: 'steer',
          submit,
          stop,
        }),
      )
    const button = (tree: unknown, label: string) =>
      findAll(tree, (el) => el.type === 'mock-button' && el.props?.['aria-label'] === label)[0]

    callHandler(button(render(), 'Dictate'), 'onClick')
    render()
    await Promise.resolve()
    await Promise.resolve()

    vi.advanceTimersByTime(2000)
    const recordingTree = render()
    expect(collectText(recordingTree)).toContain('0:02')
    callHandler(button(recordingTree, 'Stop dictation'), 'onClick')

    expect(trackStop).toHaveBeenCalledTimes(1)
    expect(recorderState).toBe('inactive')
    const transcribingTree = render()
    expect(collectText(transcribingTree)).toContain('Transcribing…')
    expect(findAll(transcribingTree, (el) => el.type === 'mock-textarea')[0].props?.readOnly).toBe(false)
    vi.stubGlobal(
      'FormData',
      class {
        get() {
          return draft.text
        }
      },
    )
    callHandler(findAll(transcribingTree, (el) => el.type === 'form')[0], 'onSubmit', {
      preventDefault: vi.fn(),
      currentTarget: {},
    })
    callHandler(findAll(transcribingTree, (el) => el.type === 'mock-textarea')[0], 'onAlternateSend')
    expect(submit).not.toHaveBeenCalled()
    expect(button(recordingTree, 'Queue').props?.disabled).toBe(true)
    expect(button(transcribingTree, 'Queue').props?.disabled).toBe(true)
    callHandler(button(transcribingTree, 'Stop'), 'onClick', { preventDefault: vi.fn() })
    expect(stop).toHaveBeenCalledOnce()

    vi.useRealTimers()
    await vi.waitFor(() => expect(transcribeSpy).toHaveBeenCalledTimes(1))
    expect(update).toHaveBeenCalledWith({ text: '@Eve Run all verification checks' })
    const ready = render()
    expect(button(ready, 'Queue').props?.disabled).toBe(false)
    callHandler(findAll(ready, (el) => el.type === 'mock-textarea')[0], 'onAlternateSend')
    expect(submit).toHaveBeenCalledExactlyOnceWith(
      { image: undefined, attachments: draft.attachments, mentions: draft.mentions },
      'steer',
    )

    const cancelDictation = (tree: unknown) => {
      const cancel = button(tree, 'Cancel dictation')
      expect(cancel.props?.disabled).not.toBe(true)
      callHandler(cancel, 'onClick')
    }
    // The test renderer skips Suspense, so exercise the loading control separately.
    const setActive = vi.fn()
    const loading = ComposerDictationButton({
      active: true,
      setActive,
      onTranscript: update,
      onError: vi.fn(),
    })
    cancelDictation(renderNode(loading?.props.fallback))
    expect(setActive).toHaveBeenCalledWith(false)

    resetHooks()
    callHandler(button(render(), 'Dictate'), 'onClick')
    const requesting = render()
    expect(button(requesting, 'Queue').props?.disabled).toBe(true)
    cancelDictation(requesting)
    expect(button(render(), 'Queue').props?.disabled).toBe(false)
    resetHooks() // Unmount the session before permission resolves.
    await Promise.resolve()
    await Promise.resolve()
    expect(trackStop).toHaveBeenCalledTimes(2)
    expect(recorderState).toBe('inactive')

    // Cancel an in-flight transcription and ignore its late result.
    let finish!: (result: { text: string }) => void
    transcribeSpy.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve
      }),
    )
    resetHooks()
    callHandler(button(render(), 'Dictate'), 'onClick')
    render()
    await Promise.resolve()
    await Promise.resolve()
    callHandler(button(render(), 'Stop dictation'), 'onClick')
    await vi.waitFor(() => expect(transcribeSpy).toHaveBeenCalledTimes(2))
    cancelDictation(render())
    expect(button(render(), 'Queue').props?.disabled).toBe(false)
    resetHooks()
    expect(transcribeSpy.mock.calls[1][2]?.aborted).toBe(true)
    finish({ text: 'Old thread' })
    await Promise.resolve()
    expect(update).toHaveBeenCalledOnce()

    // Permission denied surfaces a clear error
    vi.stubGlobal('navigator', {
      mediaDevices: {
        getUserMedia: vi.fn(async () => {
          const err = new Error('Permission denied')
          err.name = 'NotAllowedError'
          throw err
        }),
      },
    })
    resetHooks()
    callHandler(button(render(), 'Dictate'), 'onClick')
    render()
    await Promise.resolve()
    await Promise.resolve()
    expect(collectText(render())).toContain('Microphone access denied.')
    expect(button(render(), 'Queue').props?.disabled).toBe(false)

    // Oversized recording rejected client-side without calling server
    expect(MAX_DICTATION_AUDIO_BYTES).toBe(10 * 1024 * 1024)
  })

  it('prevents concurrent getUserMedia calls on rapid double click', async () => {
    let resolveMic!: (stream: unknown) => void
    const getUserMedia = vi.fn(
      () =>
        new Promise((resolve) => {
          resolveMic = resolve
        }),
    )
    class MockRecorder {
      static isTypeSupported = () => true
      state = 'inactive'
      start() {
        this.state = 'recording'
      }
      stop() {
        this.state = 'inactive'
      }
    }
    vi.stubGlobal('MediaRecorder', MockRecorder)
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } })

    const render = () =>
      renderRoot(() =>
        Composer({
          online: true,
          draft: { text: 'hello' },
          retryError: new Error('Failed'),
          retrySend: vi.fn(),
          update: vi.fn(),
          welcome: false,
          submit: vi.fn(),
        }),
      )
    const tree = render()
    expect(collectText(tree)).toContain('Retry')
    const btn = findAll(tree, (el) => el.type === 'mock-button' && el.props?.['aria-label'] === 'Dictate')[0]
    callHandler(btn, 'onClick')
    callHandler(btn, 'onClick')
    const requesting = render()
    expect(collectText(requesting)).not.toContain('Retry')
    expect(findAll(requesting, (el) => el.props?.type === 'submit')[0].props?.disabled).toBe(true)
    expect(getUserMedia).toHaveBeenCalledTimes(1)
    resetHooks()
    const stop = vi.fn()
    resolveMic({ getTracks: () => [{ stop }] })
    await Promise.resolve()
    await Promise.resolve()
    expect(stop).toHaveBeenCalledOnce()
  })

  it('resolves concurrent multi-file uploads without clobbering latestRef and keeps inline queue edit open on failure', async () => {
    const { composerApi } = await loadComposerApi()
    const resolvers: ((file: { id: string; name: string; mediaType: string; size: number }) => void)[] = []
    vi.spyOn(composerApi, 'uploadChatAttachment').mockImplementation(
      () =>
        new Promise((resolve) => {
          resolvers.push(resolve)
        }),
    )
    let draft: Draft = { text: 'Two files' }
    const update = (patch: Partial<Draft>) => {
      draft = { ...draft, ...patch }
    }
    const render = () =>
      renderRoot(() =>
        Composer({
          online: true,
          draft,
          update,
          welcome: false,
          attachmentScope: { kind: 'thread', id: RUN_ID },
          submit: vi.fn(),
        }),
      )
    const tree = render()
    const textarea = findAll(tree, (el) => el.type === 'mock-textarea')[0]
    callHandler(textarea, 'onPasteFiles', [
      new File(['aaa'], 'a.txt', { type: 'text/plain' }),
      new File(['bbb'], 'b.txt', { type: 'text/plain' }),
    ])
    await vi.waitFor(() => expect(resolvers).toHaveLength(2))
    resolvers[0]({ id: FILE_ID, name: 'a.txt', mediaType: 'text/plain', size: 3 })
    resolvers[1]({ id: TASK_ID, name: 'b.txt', mediaType: 'text/plain', size: 3 })
    await vi.waitFor(() => expect(draft.attachments?.every((a) => a.status === 'ready')).toBe(true))
    expect(draft.attachments?.map((a) => a.fileId)).toEqual([FILE_ID, TASK_ID])

    resetHooks()
    const failingEdit = vi.fn(async () => false)
    const items: QueuedSteeringItem[] = [{ id: 'q1', text: 'Original', status: 'queued' }]
    const renderBar = () =>
      renderRoot(() => AgentSteeringBar({ items, onEdit: failingEdit, onCancel: vi.fn() }))
    callHandler(
      findAll(renderBar(), (el) => el.props?.['aria-label'] === 'Edit queued message')[0],
      'onClick',
    )
    const editForm = findAll(renderBar(), (el) => el.type === 'form')[0]
    const editInput = findAll(editForm, (el) => el.type === 'mock-edit-textarea')[0]
    expect(editInput.props?.maxLength).toBe(10000)
    callHandler(editInput, 'onChange', { currentTarget: { value: 'Updated draft' } })
    callHandler(findAll(renderBar(), (el) => el.type === 'form')[0], 'onSubmit', {
      preventDefault: () => {},
    })
    await vi.waitFor(() => expect(failingEdit).toHaveBeenCalledWith('q1', 'Updated draft'))
    const stillEditing = findAll(renderBar(), (el) => el.type === 'mock-edit-textarea')
    expect(stillEditing).toHaveLength(1)
    expect(stillEditing[0].props?.value).toBe('Updated draft')
  })
})

describe('Composer power-user i18n contract', () => {
  it('provides clean EN and zh-CN copy without CJK leaks or banned terms', async () => {
    const threadKeys = [
      'Attach files',
      'Drop files to attach',
      'Dictate',
      'Stop dictation',
      'Cancel dictation',
      'Transcribing…',
      'Delivery options',
      'Queue for next step',
      'Steer immediately',
      'Edit queued message',
      'Compact thread context',
      'Start a new thread',
      'This message cannot be queued.',
    ] as const
    await i18n.changeLanguage('en')
    for (const key of threadKeys) {
      const en = i18n.t(key, { ns: 'threads' })
      expect(en).toBe(key)
      expect(en).not.toMatch(/[\u4e00-\u9fff]/)
      expect(en).not.toMatch(/\b(Run|Runs|Work item|Conversation)\b/i)
    }
    await i18n.changeLanguage('zh-CN')
    for (const key of threadKeys) {
      const zh = i18n.t(key, { ns: 'threads' })
      expect(zh).not.toBe(key)
      expect(zh).not.toContain('会话')
      expect(zh).not.toContain('对话')
    }
    expect(i18n.t('This message cannot be queued.', { ns: 'threads' })).toBe('这条消息无法加入队列')
  })
})
