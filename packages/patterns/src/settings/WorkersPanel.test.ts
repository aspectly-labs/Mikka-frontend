import { i18n } from '@mikka/i18n'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { api, ApiError, type FactoryWorker, type FactoryWorkersData } from '@mikka/client'
import { Button, Input, Picker, Textarea } from '@mikka/ui'

type StateSlot = { value: unknown; setter: ReturnType<typeof vi.fn> }
const stateOverrides: unknown[] = []
const stateSlots: StateSlot[] = []
const queryResults = new Map<string, Record<string, unknown>>()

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
  useMutation: (opts: { mutationFn: (arg: unknown) => Promise<unknown> }) => ({
    mutate: vi.fn((arg: unknown) => void opts.mutationFn(arg)),
    reset: vi.fn(),
    isPending: false,
    error: null,
  }),
}))

import { Notice } from '../controls'
import { WorkersPanel } from './WorkersPanel'
import { buildWorkerPayload, initialWorkerDraft, WorkerEditorPanel } from './WorkerEditorPanel'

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
  stageIds: [],
  conversationMode: 'isolated',
  routing: { harness: 'inherit', place: 'inherit', provider: null, model: null, effort: null },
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
  queryResults.clear()
  queryResults.set('factoryWorkers', {
    data: { workers: [BUILTIN_REVIEWER, CUSTOM_WORKER] } satisfies FactoryWorkersData,
  })
  vi.restoreAllMocks()
})

describe('WorkersPanel & WorkerEditorPanel', () => {
  it('builds strictly content-only payloads omitting unpersisted routing, stageIds, role, and mode (#44)', () => {
    const empty = initialWorkerDraft(null)
    expect(empty).toEqual({ name: '', description: '', instructions: '', enabled: true })

    const payload = buildWorkerPayload({
      name: '  Security Auditor  ',
      description: '  Checks boundaries  ',
      instructions: '  Verify tenant scope  ',
      enabled: true,
    })
    expect(payload).toEqual({
      name: 'Security Auditor',
      description: 'Checks boundaries',
      instructions: 'Verify tenant scope',
      enabled: true,
    })
    expect('routing' in payload).toBe(false)
    expect('capabilityRole' in payload).toBe(false)
    expect('conversationMode' in payload).toBe(false)
    expect('stageIds' in payload).toBe(false)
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

  it('renders builtin workers read-only with reviewer isolation notice and without Save/Archive buttons', () => {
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

  it('displays Inherited / Content-only routing read-only, reuses retry-stable Idempotency-Key, and rotates on edit', () => {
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

    let formEl: El | undefined
    let nameInput: El | undefined
    let readonlyNote = ''
    walk(tree, (el) => {
      if (el.type === 'form') formEl = el
      if (el.type === Input && el.props?.name === 'workerName') nameInput = el
      if (el.type === 'div' && el.props?.['data-slot'] === 'worker-routing-readonly')
        readonlyNote = collectText(el)
    })
    expect(readonlyNote).toContain('Inherited · Content-only')
    expect(formEl).toBeDefined()
    const submit = formEl!.props!.onSubmit as (e: { preventDefault: () => void }) => void
    submit({ preventDefault: vi.fn() })
    submit({ preventDefault: vi.fn() })
    expect(updateSpy).toHaveBeenCalledTimes(2)
    expect(updateSpy.mock.calls[0][3]).toBe('intent-fixed-1')
    expect(updateSpy.mock.calls[1][3]).toBe('intent-fixed-1')
    expect(updateSpy.mock.calls[0][2]).toEqual({
      name: 'Frontend Specialist',
      description: 'UI & accessibility worker',
      instructions: 'Follow design tokens',
      enabled: true,
      version: 5,
    })

    // Editing any input rotates the Idempotency-Key
    expect(nameInput).toBeDefined()
    ;(nameInput!.props!.onChange as (e: { currentTarget: { value: string } }) => void)({
      currentTarget: { value: 'Frontend Specialist v2' },
    })
    expect(stateSlots[1].setter).toHaveBeenCalledTimes(1)
    expect(stateSlots[1].setter.mock.calls[0][0]).not.toBe('intent-fixed-1')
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
