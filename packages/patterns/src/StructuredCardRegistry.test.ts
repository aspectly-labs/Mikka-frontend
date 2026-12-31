import { i18n } from '@mikka/i18n'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { StructuredCard } from '@mikka/client'

type StateEntry = { value: unknown }
const hookState = {
  cursor: 0,
  states: [] as StateEntry[],
}

function resetHooks() {
  hookState.cursor = 0
  hookState.states = []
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
        hookState.states[idx] = {
          value: typeof initial === 'function' ? (initial as () => T)() : initial,
        }
      }
      const entry = hookState.states[idx]
      const setState = (next: T | ((prev: T) => T)) => {
        entry.value = typeof next === 'function' ? (next as (prev: T) => T)(entry.value as T) : next
      }
      return [entry.value as T, setState] as const
    },
    useRef: <T>(initial: T) => ({ current: initial }),
    useCallback: <T>(fn: T) => fn,
    useMemo: <T>(factory: () => T) => factory(),
    useEffect: () => {},
  }
})

import { ensureGenUiRuntime } from './genuiRuntime'
import { MessageRenderer } from './MessageRenderer'
import { StructuredCardEntry, StructuredCardView } from './StructuredCardRegistry'

type ElNode = { type: unknown; props?: Record<string, unknown> }

function renderDeep(node: unknown, out: ElNode[] = []): ElNode[] {
  if (!node || typeof node !== 'object') return out
  if (Array.isArray(node)) {
    for (const item of node) renderDeep(item, out)
    return out
  }
  const el = node as ElNode
  if (el.type !== undefined) {
    out.push(el)
    if (typeof el.type === 'function' && el.props) {
      const name = (el.type as { name?: string }).name ?? ''
      if (!['Disclosure', 'SectionTabs', 'Button', 'Meter', 'Modal'].includes(name)) {
        renderDeep((el.type as (p: Record<string, unknown>) => unknown)(el.props), out)
        return out
      }
    }
    if (el.props?.children !== undefined) renderDeep(el.props.children, out)
  }
  return out
}

beforeAll(async () => {
  await ensureGenUiRuntime()
})

beforeEach(async () => {
  await i18n.changeLanguage('en')
  resetHooks()
})

afterAll(async () => {
  await i18n.changeLanguage('en')
})

describe('StructuredCardRegistry streaming state preservation and clean Markdown copy', () => {
  it('preserves expanded section, active tab, and checked item across incoming stream patches', () => {
    const baseCard: StructuredCard = {
      version: 1,
      id: 'card-stream-1',
      kind: 'ui_spec',
      title: 'Deployment status',
      nodes: [
        {
          id: 'sec-logs',
          type: 'section',
          title: 'Verification',
          collapsible: true,
          defaultOpen: false,
          children: [
            {
              id: 'chk-1',
              type: 'checklist',
              items: [{ id: 'step-1', label: 'Unit tests', status: 'pending', checkable: true }],
            },
          ],
        },
        {
          id: 'tabs-1',
          type: 'tabs',
          defaultTab: 'overview',
          items: [
            {
              id: 'overview',
              label: 'Overview',
              badge: 1,
              children: [{ id: 'm1', type: 'metric', label: 'Passed', value: '10' }],
            },
            {
              id: 'checks',
              label: 'Checks',
              badge: 2,
              children: [{ id: 'm2', type: 'metric', label: 'Duration', value: '12s' }],
            },
          ],
        },
      ],
    }

    const renderCard = (card: StructuredCard) => {
      hookState.cursor = 0
      return renderDeep(StructuredCardView({ card }))
    }

    const first = renderCard(baseCard)
    const disclosure = first.find((n) => (n.type as { name?: string })?.name === 'Disclosure')
    expect(disclosure?.props?.open).toBe(false)
    ;(disclosure!.props!.onOpenChange as (open: boolean) => void)(true)

    const tabs = first.find((n) => (n.type as { name?: string })?.name === 'SectionTabs')
    expect(tabs?.props?.value).toBe('overview')
    ;(tabs!.props!.onValueChange as (next: string) => void)('checks')

    const checkBtn = first.find(
      (n) => (n.type as { name?: string })?.name === 'Button' && n.props?.variant === 'row',
    )
    expect(checkBtn?.props?.['aria-pressed']).toBe(false)
    ;(checkBtn!.props!.onClick as () => void)()

    // Incoming live stream patch mutates badge count, metric value, and appends a checklist item.
    const patchedCard: StructuredCard = {
      ...baseCard,
      nodes: [
        {
          id: 'sec-logs',
          type: 'section',
          title: 'Verification',
          collapsible: true,
          defaultOpen: false,
          children: [
            {
              id: 'chk-1',
              type: 'checklist',
              items: [
                { id: 'step-1', label: 'Unit tests', status: 'pending', checkable: true },
                { id: 'step-2', label: 'Budget check', status: 'done', checkable: true },
              ],
            },
          ],
        },
        {
          id: 'tabs-1',
          type: 'tabs',
          defaultTab: 'overview',
          items: [
            {
              id: 'overview',
              label: 'Overview',
              badge: 3,
              children: [{ id: 'm1', type: 'metric', label: 'Passed', value: '14' }],
            },
            {
              id: 'checks',
              label: 'Checks',
              badge: 4,
              children: [{ id: 'm2', type: 'metric', label: 'Duration', value: '14s' }],
            },
          ],
        },
      ],
    }

    const second = renderCard(patchedCard)
    const disclosureAfter = second.find((n) => (n.type as { name?: string })?.name === 'Disclosure')
    const tabsAfter = second.find((n) => (n.type as { name?: string })?.name === 'SectionTabs')
    const checkButtonsAfter = second.filter(
      (n) => (n.type as { name?: string })?.name === 'Button' && n.props?.variant === 'row',
    )

    expect(disclosureAfter?.props?.open).toBe(true)
    expect(tabsAfter?.props?.value).toBe('checks')
    expect(checkButtonsAfter).toHaveLength(2)
    expect(checkButtonsAfter[0].props?.['aria-pressed']).toBe(true)
  })

  it('ignores running tool outputs and malformed cards without crashing or leaking JSON', () => {
    expect(
      StructuredCardEntry({
        toolCall: {
          id: 'tc-run',
          name: 'metrics',
          status: 'running',
          output: {
            kind: 'mikka.ui.v1',
            card: { kind: 'ui_spec', nodes: [{ id: 'a', type: 'metric', label: 'X', value: '1' }] },
          },
        },
      }),
    ).toBeNull()

    expect(StructuredCardEntry({ card: { version: 1, id: 'bad', kind: 'ui_spec', nodes: [] } })).toBeNull()
  })

  it('keeps MessageActions copy clean, isolates data-card in Suspense, and localizes zh-CN statuses cleanly', async () => {
    const card: StructuredCard = {
      version: 1,
      id: 'card-copy-1',
      kind: 'pr_ci_status',
      title: 'Add GenUI',
      url: 'https://github.com/aspectly-labs/Mikka-frontend/pull/99',
      state: 'open',
      checks: { passed: 5, failed: 0, pending: 0, skipped: 0 },
    }
    const nodes = renderDeep(
      MessageRenderer({
        name: 'Coordinator',
        item: {
          id: 'msg-1',
          from: 'coordinator',
          text: 'All checks passed.',
          tools: [],
          parts: [
            { type: 'text', text: 'All checks passed.', state: 'done' },
            { type: 'data-card', id: card.id, data: { id: card.id, raw: card } },
          ],
        },
      }),
    )
    const actions = nodes.find((n) => (n.type as { name?: string })?.name === 'MessageActions')
    expect(actions?.props?.text).toBe('All checks passed.')
    expect(nodes.some((n) => n.props?.card === card)).toBe(true)

    await i18n.changeLanguage('zh-CN')
    const prNodes = renderDeep(StructuredCardView({ card }))
    expect(prNodes.some((n) => n.props?.label === '开放中')).toBe(true)
    expect(prNodes.some((n) => n.props?.label === '打开')).toBe(false)

    const diffNodes = renderDeep(
      StructuredCardView({
        card: {
          version: 1,
          id: 'card-diff-1',
          kind: 'diff_summary',
          turnRunId: 'run-1',
          fileCount: 2,
          files: ['a.ts', 'b.ts'],
          state: 'ready',
        },
      }),
    )
    expect(diffNodes.some((n) => n.props?.label === '已就绪')).toBe(true)

    const mcpNodes = renderDeep(
      StructuredCardView({
        card: {
          version: 1,
          id: 'card-mcp-1',
          kind: 'plugin_mcp_result',
          toolName: 'linear.get',
          summary: 'Loaded',
          status: 'completed',
        },
      }),
    )
    expect(mcpNodes.some((n) => n.props?.label === '已完成')).toBe(true)

    const checklistNodes = renderDeep(
      StructuredCardView({
        card: {
          version: 1,
          id: 'card-cl-1',
          kind: 'ui_spec',
          nodes: [
            {
              id: 'cl',
              type: 'checklist',
              items: [{ id: 'a', label: 'Wait', status: 'blocked', checkable: false }],
            },
          ],
        },
      }),
    )
    expect(
      checklistNodes.some((n) => n.props?.className === 'sr-only' && n.props?.children === '已阻塞'),
    ).toBe(true)
  })
})
