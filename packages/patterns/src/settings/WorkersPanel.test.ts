import { i18n } from '@mikka/i18n'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { api, ApiError, type FactoryWorker, type FactoryWorkersData } from '@mikka/client'
import { Button, DropdownMenu, Input, Picker, Textarea } from '@mikka/ui'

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

import { ConfirmActionModal, Notice } from '../controls'
import { useWorkerRouting } from './WorkerRoutingFields'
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
  stageIds: ['implement'],
  conversationMode: 'isolated',
  routing: { harness: 'inherit', place: 'inherit', provider: null, model: null, effort: null },
  instructions: 'Follow design tokens',
  skills: ['official:security-review'],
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
      el.type === DropdownMenu ||
      el.type === Input ||
      el.type === Picker ||
      el.type === Textarea ||
      el.type === Notice ||
      el.type === ConfirmActionModal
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
    if (el.type === Button || el.type === DropdownMenu || el.type === Picker)
      return collectText(el.props?.children)
    if (el.type === Input || el.type === Textarea || el.type === Notice || el.type === ConfirmActionModal)
      return ''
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
  it('keeps identical Worker model names distinct by account and model ID after reordering', () => {
    const key = (digit: string) => ({
      kind: 'api_key' as const,
      keyId: '00000000-0000-4000-8000-000' + digit + '12345678',
    })
    const route = { harness: 'codex' as const, model: 'gpt-5', source: key('1') }
    const first = { ...route, name: 'GPT', provider: 'openai', accountLabel: 'Studio' }
    const second = { ...first, source: key('2') }
    const candidates = [first, second, { ...second, model: 'gpt-5-mini' }]
    const changed = vi.fn()
    const render = () => {
      queryResults.set('modelOrder', { isSuccess: true, data: { candidates } })
      const { fields, ready } = useWorkerRouting('s1', WORKSPACE_ID, route, null, changed)
      expect(ready).toBe(true)
      const pickers: El[] = []
      walk(fields, (el) => {
        if (el.type === Picker && el.props?.label === 'Worker model') pickers.push(el)
      })
      const picker = pickers[0].props as {
        value: string
        items: { id: string; label: string }[]
        change: (id: string) => void
      }
      expect(picker.items.find((item) => item.id === picker.value)?.label).toBe('GPT · Studio …112345678')
      return picker
    }
    const menu = render()
    expect(menu.items.map((item) => item.label)).toEqual([
      'GPT · Studio …112345678',
      'GPT · Studio …212345678 · gpt-5',
      'GPT · Studio …212345678 · gpt-5-mini',
    ])
    candidates.reverse()
    const reversed = render()
    expect(reversed.items).toEqual([...menu.items].reverse())
    expect(changed).not.toHaveBeenCalled()
    reversed.change(reversed.items[0].id)
    expect(changed).toHaveBeenCalledWith(
      expect.objectContaining({
        harness: 'codex',
        model: 'gpt-5-mini',
        source: second.source,
      }),
    )
  })

  it.each(['missing', 'withdrawn', 'unsupported effort'])(
    'blocks a custom worker submission with %s on the saved route',
    (reason) => {
      const source = { kind: 'api_key' as const, keyId: crypto.randomUUID() }
      const route = { harness: 'codex' as const, model: 'gpt-5', source, effort: 'high' as const }
      const candidate = {
        ...route,
        name: 'GPT-5',
        accountLabel: 'Personal',
        capabilities: { efforts: ['medium'] },
      }
      queryResults.set('modelOrder', { isSuccess: true, data: { candidates: [candidate] } })
      const worker = {
        ...CUSTOM_WORKER,
        routing: {
          ...route,
          source:
            reason === 'missing'
              ? undefined
              : reason === 'withdrawn'
                ? { ...source, keyId: crypto.randomUUID() }
                : source,
        },
      }
      const save = vi.spyOn(api, 'updateFactoryWorker')
      const tree = WorkerEditorPanel({ scope: 's1', workspaceId: WORKSPACE_ID, worker, onDone: vi.fn() })
      let submitted = false
      walk(tree, (el) => {
        if (el.type === 'form') {
          submitted = true
          ;(el.props!.onSubmit as (e: { preventDefault: () => void }) => void)({ preventDefault: vi.fn() })
        }
      })
      expect(submitted).toBe(true)
      expect(save).not.toHaveBeenCalled()
    },
  )

  it('builds content-only payloads preserving attached skills on update and omitting empty skills (B1/B4)', () => {
    const empty = initialWorkerDraft(null)
    expect(empty).toEqual({ name: '', description: '', instructions: '', enabled: true })

    const created = buildWorkerPayload({
      name: '  Security Auditor  ',
      description: '  Checks boundaries  ',
      instructions: '  Verify tenant scope  ',
      enabled: true,
    })
    expect(created).toEqual({
      name: 'Security Auditor',
      description: 'Checks boundaries',
      instructions: 'Verify tenant scope',
      enabled: true,
    })
    expect('skills' in created).toBe(false)

    const updated = buildWorkerPayload(initialWorkerDraft(CUSTOM_WORKER))
    expect(updated.skills).toEqual(['official:security-review'])
    expect(buildWorkerPayload({ ...initialWorkerDraft(CUSTOM_WORKER), skills: [] }).skills).toEqual([])
  })

  it('renders 3-column Worker cards grid with colored icon badges, search filter, and WCAG 2.5.3 Label in Name (B6)', async () => {
    const openWorker = vi.fn()
    const enTree = WorkersPanel({
      scope: 's1',
      workspaceId: WORKSPACE_ID,
      openWorker,
      initialWorker: CUSTOM_ID,
    })
    const buttons: El[] = []
    let gridClass = ''
    let badgeCount = 0
    walk(enTree, (el) => {
      if (el.type === Button) buttons.push(el)
      if (el.props?.['data-slot'] === 'workers-grid') gridClass = String(el.props.className ?? '')
      if (el.props?.['data-slot'] === 'worker-icon-badge') badgeCount += 1
    })
    expect(gridClass).toContain('lg:grid-cols-3')
    expect(badgeCount).toBe(2)
    const collapseBtn = buttons.find((b) => b.props?.['aria-label'] === 'Collapse Frontend Specialist')
    expect(collapseBtn).toBeDefined()
    expect(collapseBtn?.props?.['aria-pressed']).toBe(true)
    expect(collectText(collapseBtn)).toContain('Frontend Specialist')
    const collapse = collapseBtn?.props?.onClick as () => void
    collapse()
    expect(openWorker).toHaveBeenCalledWith(undefined)

    const cards = new Map<string, string>()
    walk(enTree, (el) => {
      if (el.props?.['data-slot'] === 'worker-card' && typeof el.props['data-worker-id'] === 'string') {
        cards.set(el.props['data-worker-id'], collectText(el))
      }
    })
    expect(cards.get('reviewer')).toContain('Builtin')
    expect(cards.get('reviewer')).not.toContain('Builtin · Reviewer')
    expect(cards.get(CUSTOM_ID)).toContain('Custom · Implementer')

    // Distinct builtin roles (e.g. Triager -> Classifier) and custom workers keep their role suffix
    stateOverrides.length = 0
    queryResults.set('factoryWorkers', {
      data: {
        workers: [
          { ...BUILTIN_REVIEWER, id: 'triager', name: 'Triager', capabilityRole: 'classifier' },
          { ...CUSTOM_WORKER, id: 'custom-imp', name: 'Implementer', capabilityRole: 'implementer' },
        ],
      } satisfies FactoryWorkersData,
    })
    const roleTree = WorkersPanel({ scope: 's1', workspaceId: WORKSPACE_ID, openWorker: vi.fn() })
    const roleCards = new Map<string, string>()
    walk(roleTree, (el) => {
      if (el.props?.['data-slot'] === 'worker-card' && typeof el.props['data-worker-id'] === 'string') {
        roleCards.set(el.props['data-worker-id'], collectText(el))
      }
    })
    expect(roleCards.get('triager')).toContain('Builtin · Classifier')
    expect(roleCards.get('custom-imp')).toContain('Custom · Implementer')
    queryResults.set('factoryWorkers', {
      data: { workers: [BUILTIN_REVIEWER, CUSTOM_WORKER] } satisfies FactoryWorkersData,
    })

    // Search filters matching cards and renders empty state when nothing matches
    stateOverrides.length = 0
    stateOverrides.push('frontend')
    const filteredTree = WorkersPanel({ scope: 's1', workspaceId: WORKSPACE_ID, openWorker: vi.fn() })
    expect(collectText(filteredTree)).toContain('Frontend Specialist')
    expect(collectText(filteredTree)).not.toContain('Independent code reviewer')

    stateOverrides.length = 0
    stateOverrides.push('nonexistent-worker')
    const emptySearchTree = WorkersPanel({ scope: 's1', workspaceId: WORKSPACE_ID, openWorker: vi.fn() })
    expect(collectText(emptySearchTree)).toContain('No matching workers')
    expect(collectText(emptySearchTree)).toContain('Clear search')

    stateOverrides.length = 0
    const zhTree =
      (await i18n.changeLanguage('zh-CN'),
      WorkersPanel({ scope: 's1', workspaceId: WORKSPACE_ID, openWorker: vi.fn() }))
    const zhText = collectText(zhTree)
    expect(zhText).toContain('内置')
    expect(zhText).toContain('自定义')
    expect(zhText).toContain('新建 Worker')
  })

  it('allows the Reviewer to choose a harness without editing isolation or archiving the role', () => {
    const tree = WorkerEditorPanel({
      scope: 's1',
      workspaceId: WORKSPACE_ID,
      worker: BUILTIN_REVIEWER,
      onDone: vi.fn(),
    })
    const text = collectText(tree)
    expect(text).toContain('Builtin')
    expect(text).toContain('Harness')
    expect(text).toContain('Isolated for independent review')
    expect(text).toContain('Save')
    expect(text).not.toContain('Archive worker')
  })

  it('preserves skills on PATCH, uses Context mode & non-whitespace pattern, reuses retry-stable Idempotency-Key, and uses ConfirmActionModal', () => {
    const updateSpy = vi
      .spyOn(api, 'updateFactoryWorker')
      .mockResolvedValue({ worker: { ...CUSTOM_WORKER, version: 6 } })
    stateOverrides.push(initialWorkerDraft(CUSTOM_WORKER), 'intent-fixed-1', true)

    const tree = WorkerEditorPanel({
      scope: 's1',
      workspaceId: WORKSPACE_ID,
      worker: CUSTOM_WORKER,
      onDone: vi.fn(),
    })

    let formEl: El | undefined
    let nameInput: El | undefined
    let route = ''
    let confirmModal: El | undefined
    walk(tree, (el) => {
      if (el.type === 'form') formEl = el
      if (el.type === Input && el.props?.name === 'workerName') nameInput = el
      if (el.type === 'div' && el.props?.['data-slot'] === 'worker-routing') route = collectText(el)
      if (el.type === ConfirmActionModal) confirmModal = el
    })
    expect(route).toContain('Harness')
    expect(route).toContain('Inherit task settings')
    expect(nameInput?.props?.pattern).toBe('.*\\S.*')
    expect(confirmModal?.props?.slot).toBe('worker-archive-confirm')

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
      skills: ['official:security-review'],
      enabled: true,
      version: 5,
    })
    ;(nameInput!.props!.onChange as (e: { currentTarget: { value: string } }) => void)({
      currentTarget: { value: 'Frontend Specialist v2' },
    })
    expect(stateSlots[1].setter).toHaveBeenCalledTimes(1)
    expect(stateSlots[1].setter.mock.calls[0][0]).not.toBe('intent-fixed-1')
  })

  it('clears edited text and saves the selected worker mark without changing skills', () => {
    const update = vi.spyOn(api, 'updateFactoryWorker').mockResolvedValue({ worker: CUSTOM_WORKER })
    const mark = { icon: 'stairs', color: 'teal' } as const
    stateOverrides.push(
      { ...initialWorkerDraft(CUSTOM_WORKER), description: '  ', instructions: '', mark },
      'edit-mark',
      false,
    )
    const tree = WorkerEditorPanel({
      scope: 's1',
      workspaceId: WORKSPACE_ID,
      worker: CUSTOM_WORKER,
      onDone: vi.fn(),
    })
    walk(tree, (el) => {
      if (el.type === 'form')
        (el.props!.onSubmit as (event: { preventDefault: () => void }) => void)({ preventDefault: vi.fn() })
    })
    expect(update).toHaveBeenCalledWith(
      WORKSPACE_ID,
      CUSTOM_ID,
      {
        name: CUSTOM_WORKER.name,
        mark,
        description: '',
        instructions: '',
        enabled: true,
        skills: CUSTOM_WORKER.skills,
        version: 5,
      },
      'edit-mark',
    )
  })

  it('renders Notice with retry on API error instead of fake empty worker list', () => {
    const err = new ApiError(503, 'service_unavailable', 'req-w-1')
    const refetch = vi.fn()
    queryResults.set('factoryWorkers', { isError: true, error: err, refetch })

    const tree = WorkersPanel({ scope: 's1', workspaceId: WORKSPACE_ID, openWorker: vi.fn() })
    let notice: El | undefined
    walk(tree, (el) => {
      if (el.type === Notice) notice = el
    })
    expect(notice?.props?.error).toBe(err)
    expect(notice?.props?.retry).toBe(refetch)
  })
})
