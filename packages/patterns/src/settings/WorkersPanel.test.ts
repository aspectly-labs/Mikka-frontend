import { i18n } from '@mikka/i18n'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { api, ApiError, type FactoryWorker, type FactoryWorkersData } from '@mikka/client'
import { Button, Input, Picker, Textarea } from '@mikka/ui'

type StateSlot = { value: unknown; setter: ReturnType<typeof vi.fn> }
const stateOverrides: unknown[] = []
const stateSlots: StateSlot[] = []
const queryResults = new Map<string, Record<string, unknown>>()
const mutations: {
  mutationFn: (arg: unknown) => Promise<unknown>
  onSuccess?: (res: unknown, arg: unknown) => void
  mutate: ReturnType<typeof vi.fn>
  reset: ReturnType<typeof vi.fn>
}[] = []

vi.mock('react-i18next', () => ({
  useTranslation: (ns: Parameters<typeof i18n.getFixedT>[1]) => ({
    t: i18n.getFixedT(i18n.language, ns),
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
    invalidateQueries: vi.fn(async () => {}),
  }),
  useQuery: (opts: { queryKey: unknown[] }) => {
    const key = String(opts.queryKey[1] ?? '')
    return {
      data: undefined,
      error: null,
      isPending: false,
      isError: false,
      refetch: vi.fn(),
      ...queryResults.get(key),
    }
  },
  useMutation: (opts: {
    mutationFn: (arg: unknown) => Promise<unknown>
    onSuccess?: (res: unknown, arg: unknown) => void
  }) => {
    const record = {
      mutationFn: opts.mutationFn,
      onSuccess: opts.onSuccess,
      mutate: vi.fn((arg: unknown) => void opts.mutationFn(arg)),
      reset: vi.fn(),
    }
    mutations.push(record)
    return { ...record, isPending: false, error: null }
  },
}))

import { Notice } from '../controls'
import { WorkersPanel } from './WorkersPanel'
import {
  applyWorkerDraftPatch,
  buildWorkerPayload,
  initialWorkerDraft,
  WorkerEditorPanel,
} from './WorkerEditorPanel'

const WORKSPACE_ID = '11111111-1111-4111-8111-111111111111'
const CUSTOM_ID = '22222222-2222-4222-8222-222222222222'

const BUILTIN_REVIEWER: FactoryWorker = {
  id: 'reviewer',
  name: 'Reviewer',
  description: 'Independent code reviewer',
  kind: 'builtin',
  capabilityRole: 'reviewer',
  stageIds: ['review'],
  conversationMode: 'isolated',
  routing: { harness: 'inherit', place: 'inherit', provider: null, model: null, effort: null },
  instructions: 'Check boundaries and tests',
  enabled: true,
  archivedAt: null,
}

const CUSTOM_WORKER: FactoryWorker = {
  id: CUSTOM_ID,
  name: 'Frontend Specialist',
  description: 'UI & accessibility worker',
  kind: 'custom',
  capabilityRole: 'implementer',
  stageIds: ['implement'],
  conversationMode: 'persistent',
  routing: { harness: 'claude_code', place: 'cloud', provider: null, model: null, effort: 'high' },
  instructions: 'Follow design tokens',
  enabled: true,
  version: 5,
  archivedAt: null,
}

type El = { type: unknown; props?: Record<string, unknown> }

function walk(node: unknown, visit: (el: El) => void) {
  if (!node || typeof node !== 'object') return
  if (Array.isArray(node)) {
    for (const child of node) walk(child, visit)
    return
  }
  const el = node as El
  visit(el)
  if (typeof el.type === 'function') {
    if (
      el.type === Button ||
      el.type === Input ||
      el.type === Picker ||
      el.type === Textarea ||
      el.type === Notice
    ) {
      walk(el.props?.children, visit)
      return
    }
    walk((el.type as (p: Record<string, unknown>) => unknown)(el.props ?? {}), visit)
    return
  }
  if (el.props?.children !== undefined) walk(el.props.children, visit)
}

function collectText(node: unknown): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (!node || typeof node !== 'object') return ''
  if (Array.isArray(node)) return node.map(collectText).join(' ')
  const el = node as El
  if (typeof el.type === 'function') {
    if (el.type === Button || el.type === Picker) return collectText(el.props?.children)
    if (el.type === Input || el.type === Textarea || el.type === Notice) return ''
    return collectText((el.type as (p: Record<string, unknown>) => unknown)(el.props ?? {}))
  }
  return collectText(el.props?.children)
}

beforeEach(async () => {
  await i18n.changeLanguage('en')
  stateOverrides.length = 0
  stateSlots.length = 0
  mutations.length = 0
  queryResults.clear()
  queryResults.set('factoryWorkers', {
    data: { workers: [BUILTIN_REVIEWER, CUSTOM_WORKER] } satisfies FactoryWorkersData,
  })
  vi.restoreAllMocks()
})

describe('WorkersPanel & WorkerEditorPanel', () => {
  it('enforces reviewer isolation and eve_factory cloud-only invariants in draft reducer and payload builder', () => {
    const base = initialWorkerDraft(null)
    expect(base.conversationMode).toBe('persistent')

    const asReviewer = applyWorkerDraftPatch(base, { capabilityRole: 'reviewer' })
    expect(asReviewer.conversationMode).toBe('isolated')
    expect(applyWorkerDraftPatch(asReviewer, { conversationMode: 'persistent' }).conversationMode).toBe(
      'isolated',
    )

    const forgedReviewerPayload = buildWorkerPayload({
      ...base,
      name: 'Auditor',
      capabilityRole: 'reviewer',
      conversationMode: 'persistent',
    })
    expect(forgedReviewerPayload.conversationMode).toBe('isolated')

    const onDevice = applyWorkerDraftPatch(base, { place: 'device' })
    expect(onDevice.place).toBe('device')
    const asEve = applyWorkerDraftPatch(onDevice, { harness: 'eve_factory' })
    expect(asEve.place).toBe('cloud')
    expect(applyWorkerDraftPatch(asEve, { place: 'device' }).place).toBe('cloud')

    const forgedEvePayload = buildWorkerPayload({
      ...base,
      name: 'Cloud Eve',
      harness: 'eve_factory',
      place: 'device',
      provider: 'anthropic',
    })
    expect(forgedEvePayload.routing.place).toBe('cloud')
    expect(forgedEvePayload.routing.provider).toBe('anthropic')

    const switchedToCodex = applyWorkerDraftPatch(
      { ...base, harness: 'eve_factory', provider: 'anthropic' },
      { harness: 'codex' },
    )
    expect(switchedToCodex.provider).toBe('')
    expect(
      buildWorkerPayload({ ...base, name: 'Codex Impl', harness: 'claude_code', provider: 'anthropic' })
        .routing.provider,
    ).toBeNull()
  })

  it('renders Core Stage Workers and Custom Workers cleanly in English (0 CJK) and zh-CN', async () => {
    const enTree = WorkersPanel({ scope: 's1', workspaceId: WORKSPACE_ID })
    const enText = collectText(enTree)
    expect(enText).toContain('Core stage workers')
    expect(enText).toContain('Custom workers')
    expect(enText).toContain('Reviewer')
    expect(enText).toContain('Frontend Specialist')
    expect(enText).toContain('New worker')
    expect(enText).not.toMatch(/[\u4e00-\u9fff]/)

    await i18n.changeLanguage('zh-CN')
    const zhTree = WorkersPanel({ scope: 's1', workspaceId: WORKSPACE_ID })
    const zhText = collectText(zhTree)
    expect(zhText).toContain('核心阶段 Worker')
    expect(zhText).toContain('自定义 Worker')
    expect(zhText).toContain('新建 Worker')
  })

  it('renders builtin workers read-only without Save/Archive buttons', () => {
    const tree = WorkerEditorPanel({
      scope: 's1',
      workspaceId: WORKSPACE_ID,
      worker: BUILTIN_REVIEWER,
      onDone: vi.fn(),
    })
    const text = collectText(tree)
    expect(text).toContain('Builtin · Read-only')
    expect(text).toContain('Isolated for independent review')
    expect(text).not.toContain('Save')
    expect(text).not.toContain('Archive worker')
  })

  it('reuses retry-stable Idempotency-Key across retries and rotates on edit for custom workers', async () => {
    const updateSpy = vi
      .spyOn(api, 'updateFactoryWorker')
      .mockResolvedValue({ worker: { ...CUSTOM_WORKER, version: 6 } })
    stateOverrides.push(initialWorkerDraft(CUSTOM_WORKER), 'intent-fixed-1', false)

    const tree = WorkerEditorPanel({
      scope: 's1',
      workspaceId: WORKSPACE_ID,
      worker: CUSTOM_WORKER,
      onDone: vi.fn(),
    })

    // Retrying submit twice without editing sends the exact same Idempotency-Key and version
    let formEl: El | undefined
    let nameInput: El | undefined
    walk(tree, (el) => {
      if (el.type === 'form') formEl = el
      if (el.type === Input && el.props?.name === 'workerName') nameInput = el
    })
    expect(formEl).toBeDefined()
    const submit = formEl!.props!.onSubmit as (e: { preventDefault: () => void }) => void
    submit({ preventDefault: vi.fn() })
    submit({ preventDefault: vi.fn() })
    expect(updateSpy).toHaveBeenCalledTimes(2)
    expect(updateSpy.mock.calls[0][3]).toBe('intent-fixed-1')
    expect(updateSpy.mock.calls[1][3]).toBe('intent-fixed-1')
    expect(updateSpy.mock.calls[0][2].version).toBe(5)

    // Editing any input rotates the Idempotency-Key
    expect(nameInput).toBeDefined()
    ;(nameInput!.props!.onChange as (e: { currentTarget: { value: string } }) => void)({
      currentTarget: { value: 'Frontend Specialist v2' },
    })
    expect(stateSlots[1].setter).toHaveBeenCalledTimes(1)
    expect(stateSlots[1].setter.mock.calls[0][0]).not.toBe('intent-fixed-1')
  })

  it('locks conversationMode picker on reviewer and disables device option on eve_factory', () => {
    const draft = applyWorkerDraftPatch(initialWorkerDraft(null), {
      name: 'Cloud Reviewer',
      capabilityRole: 'reviewer',
      harness: 'eve_factory',
      place: 'device',
    })
    stateOverrides.push(draft, 'intent-2', false)

    const tree = WorkerEditorPanel({
      scope: 's1',
      workspaceId: WORKSPACE_ID,
      worker: null,
      onDone: vi.fn(),
    })

    const pickers: El[] = []
    walk(tree, (el) => {
      if (el.type === Picker) pickers.push(el)
    })
    const modePicker = pickers.find((p) => p.props?.label === 'Conversation mode')
    expect(modePicker?.props?.disabled).toBe(true)
    expect(modePicker?.props?.value).toBe('isolated')

    const placePicker = pickers.find((p) => p.props?.label === 'Execution place')
    const placeItems = placePicker?.props?.items as { id: string; disabled?: boolean }[]
    expect(placeItems.find((i) => i.id === 'device')?.disabled).toBe(true)
    expect(placePicker?.props?.value).toBe('cloud')
  })

  it('renders Notice with retry on API error instead of fake empty worker list', () => {
    const err = new ApiError(503, 'service_unavailable', 'req-w-1')
    const refetch = vi.fn()
    queryResults.set('factoryWorkers', { isError: true, error: err, refetch })

    const tree = WorkersPanel({ scope: 's1', workspaceId: WORKSPACE_ID })
    let notice: El | undefined
    walk(tree, (el) => {
      if (el.type === Notice) notice = el
    })
    expect(notice?.props?.error).toBe(err)
    expect(notice?.props?.retry).toBe(refetch)
  })
})
