import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'

type EffectRecord = { fn: () => void | (() => void); deps: unknown[] | undefined }

const recordedEffects: EffectRecord[] = []
const recordedSetters: ReturnType<typeof vi.fn>[] = []
let nextStateOverride: unknown
let hasStateOverride = false

vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react')>()
  return {
    ...actual,
    useState: <T>(initial: T) => {
      const value = hasStateOverride ? (nextStateOverride as T) : initial
      hasStateOverride = false
      const setter = vi.fn()
      recordedSetters.push(setter)
      return [value, setter] as const
    },
    useEffect: (fn: () => void | (() => void), deps?: unknown[]) => {
      recordedEffects.push({ fn, deps })
    },
  }
})

import {
  DelayedLoading,
  EmptyState,
  ProgressRing,
  Skeleton,
  Spinner,
  computeProgressFraction,
} from './FeedbackPatterns'

type ElementNode = {
  type: unknown
  props?: Record<string, unknown>
}

function walkTree(node: unknown, visit: (el: ElementNode) => void) {
  if (!node || typeof node !== 'object') return
  if (Array.isArray(node)) {
    for (const child of node) walkTree(child, visit)
    return
  }
  const el = node as ElementNode
  if (typeof el.type === 'string') {
    visit(el)
    if (el.props?.children !== undefined) walkTree(el.props.children, visit)
    return
  }
  if (el.props?.children !== undefined) walkTree(el.props.children, visit)
}

function findBySlot(node: unknown, slot: string): ElementNode | undefined {
  let match: ElementNode | undefined
  walkTree(node, (el) => {
    if (!match && el.props?.['data-slot'] === slot) match = el
  })
  return match
}

function collectText(node: unknown): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (!node || typeof node !== 'object') return ''
  if (Array.isArray(node)) return node.map(collectText).join('')
  const el = node as ElementNode
  return el.props?.children !== undefined ? collectText(el.props.children) : ''
}

beforeEach(() => {
  recordedEffects.length = 0
  recordedSetters.length = 0
  hasStateOverride = false
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('EmptyState', () => {
  it('renders centered title without optional icon, description, action, or frame by default', () => {
    const tree = EmptyState({ title: '暂无线程' })
    const root = findBySlot(tree, 'empty-state')
    expect(root?.props?.['data-framed']).toBeUndefined()
    expect(root?.props?.['data-bare']).toBeUndefined()
    expect(findBySlot(tree, 'empty-state-title')).toBeDefined()
    expect(collectText(findBySlot(tree, 'empty-state-title'))).toBe('暂无线程')
    expect(findBySlot(tree, 'empty-state-icon')).toBeUndefined()
    expect(findBySlot(tree, 'empty-state-description')).toBeUndefined()
    expect(findBySlot(tree, 'empty-state-action')).toBeUndefined()
  })

  it('renders icon tile, 1-line description, action slot, and framed/bare markers when provided', () => {
    const tree = EmptyState({
      icon: { type: 'span', props: { children: 'I' } } as never,
      title: '暂无任务',
      description: '创建一个任务开始协作',
      action: { type: 'span', props: { children: '新建任务' } } as never,
      framed: true,
    })
    expect(findBySlot(tree, 'empty-state')?.props?.['data-framed']).toBe('true')
    expect(findBySlot(tree, 'empty-state-icon')?.props?.['aria-hidden']).toBe('true')
    expect(collectText(findBySlot(tree, 'empty-state-description'))).toBe('创建一个任务开始协作')
    expect(collectText(findBySlot(tree, 'empty-state-action'))).toBe('新建任务')

    const bare = EmptyState({ title: '空白面板', bare: true })
    expect(findBySlot(bare, 'empty-state')?.props?.['data-bare']).toBe('true')
  })
})

describe('Skeleton', () => {
  it('exposes static semantic data attributes with zero inline styles and optional line-box wrapper', () => {
    const line = Skeleton({})
    const node = findBySlot(line, 'skeleton')
    expect(node?.props?.['aria-hidden']).toBe('true')
    expect(node?.props?.['data-variant']).toBe('line')
    expect(node?.props?.['data-width']).toBe('full')
    expect(node?.props?.style).toBeUndefined()
    expect(findBySlot(line, 'skeleton-line')).toBeUndefined()

    const aligned = Skeleton({ width: 'md', line: true })
    const lineBox = findBySlot(aligned, 'skeleton-line')
    expect(lineBox?.props?.['aria-hidden']).toBe('true')
    expect(lineBox?.props?.style).toBeUndefined()
    const innerBar = findBySlot(aligned, 'skeleton')
    expect(innerBar?.props?.['data-width']).toBe('md')

    const title = findBySlot(Skeleton({ variant: 'title', width: 'md' }), 'skeleton')
    expect(title?.props?.['data-variant']).toBe('title')
    expect(title?.props?.['data-width']).toBe('md')

    const card = findBySlot(Skeleton({ variant: 'card', width: 'lg' }), 'skeleton')
    expect(card?.props?.['data-variant']).toBe('card')
    expect(card?.props?.['data-width']).toBe('lg')

    const circle = findBySlot(Skeleton({ variant: 'circle', width: 'sm' }), 'skeleton')
    expect(circle?.props?.['data-variant']).toBe('circle')
    expect(circle?.props?.['data-width']).toBeUndefined()
  })
})

describe('Spinner', () => {
  it('renders a silent currentColor SVG arc-on-faint-ring by default', () => {
    const tree = Spinner({})
    const root = findBySlot(tree, 'spinner')
    expect(root?.props?.['aria-hidden']).toBe('true')
    expect(root?.props?.role).toBeUndefined()
    expect(root?.props?.['data-size']).toBe('sm')
    expect(root?.props?.['data-tone']).toBeUndefined()

    const shapes: ElementNode[] = []
    walkTree(tree, (el) => {
      if (el.type === 'circle' || el.type === 'path') shapes.push(el)
    })
    expect(shapes).toHaveLength(2)
    expect(shapes[0].type).toBe('circle')
    expect(shapes[0].props?.stroke).toBe('currentColor')
    expect(shapes[1].type).toBe('path')
    expect(shapes[1].props?.stroke).toBe('currentColor')
    expect(shapes[1].props?.strokeLinecap).toBe('round')
  })

  it('announces status role with aria-label and supports semantic size and tone', () => {
    const tree = Spinner({ size: 'lg', label: '正在连接', tone: 'working' })
    const root = findBySlot(tree, 'spinner')
    expect(root?.props?.role).toBe('status')
    expect(root?.props?.['aria-label']).toBe('正在连接')
    expect(root?.props?.['aria-hidden']).toBeUndefined()
    expect(root?.props?.['data-size']).toBe('lg')
    expect(root?.props?.['data-tone']).toBe('working')
  })
})

describe('DelayedLoading', () => {
  it('renders children immediately when loading is false', () => {
    const content = { type: 'p', props: { children: '已加载' } } as never
    const fallback = { type: 'span', props: { children: '加载中' } } as never
    const tree = DelayedLoading({ loading: false, fallback, children: content })
    expect(collectText(tree)).toBe('已加载')
    expect(findBySlot(tree, 'delayed-loading')).toBeUndefined()
  })

  it('suppresses fallback before delayMs and reveals it after timer elapses', () => {
    const fallback = { type: 'span', props: { children: '骨架屏' } } as never
    const initial = DelayedLoading({ loading: true, delayMs: 150, fallback })
    expect(initial).toBeNull()
    expect(recordedEffects).toHaveLength(1)
    expect(recordedSetters).toHaveLength(1)

    const cleanup = recordedEffects[0].fn()
    vi.advanceTimersByTime(149)
    expect(recordedSetters[0]).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(recordedSetters[0]).toHaveBeenCalledWith(true)

    if (typeof cleanup === 'function') cleanup()
    expect(recordedSetters[0]).toHaveBeenCalledWith(false)

    hasStateOverride = true
    nextStateOverride = true
    const revealed = DelayedLoading({ loading: true, delayMs: 150, label: '加载列表', fallback })
    const wrapper = findBySlot(revealed, 'delayed-loading')
    expect(wrapper?.props?.role).toBe('status')
    expect(wrapper?.props?.['aria-busy']).toBe('true')
    expect(wrapper?.props?.['aria-live']).toBe('polite')
    expect(wrapper?.props?.['aria-label']).toBe('加载列表')
    expect(collectText(wrapper)).toBe('骨架屏')
  })

  it('cancels pending timer without flashing when unmounted or resolved before delayMs', () => {
    const fallback = { type: 'span', props: { children: '骨架屏' } } as never
    DelayedLoading({ loading: true, delayMs: 150, fallback })
    const cleanup = recordedEffects[0].fn()
    vi.advanceTimersByTime(80)
    if (typeof cleanup === 'function') cleanup()
    vi.advanceTimersByTime(200)
    expect(recordedSetters[0]).not.toHaveBeenCalledWith(true)
  })

  it('renders fallback immediately when delayMs is 0', () => {
    const fallback = { type: 'span', props: { children: '立即加载' } } as never
    const tree = DelayedLoading({ loading: true, delayMs: 0, fallback })
    expect(findBySlot(tree, 'delayed-loading')).toBeDefined()
    expect(collectText(tree)).toBe('立即加载')
  })
})

describe('ProgressRing & computeProgressFraction', () => {
  it('clamps invalid, negative, zero-total, and over-100% progress inputs safely', () => {
    expect(computeProgressFraction(0, 4)).toBe(0)
    expect(computeProgressFraction(2, 4)).toBe(0.5)
    expect(computeProgressFraction(5, 4)).toBe(1)
    expect(computeProgressFraction(-2, 4)).toBe(0)
    expect(computeProgressFraction(2, 0)).toBe(0)
    expect(computeProgressFraction(2, -3)).toBe(0)
    expect(computeProgressFraction(Number.NaN, 4)).toBe(0)
  })

  it('renders decorative ring without progressbar role when label is omitted', () => {
    const tree = ProgressRing({ step: 0, total: 4 })
    const ring = findBySlot(tree, 'progress-ring')
    expect(ring?.props?.['aria-hidden']).toBe('true')
    expect(ring?.props?.role).toBeUndefined()
    expect(ring?.props?.['data-tone']).toBe('working')
    expect(ring?.props?.['data-complete']).toBeUndefined()
    const circles: ElementNode[] = []
    walkTree(tree, (el) => {
      if (el.type === 'circle') circles.push(el)
    })
    expect(circles).toHaveLength(1)
  })

  it('renders accessible progressbar arc with auto success tone upon completion and explicit tone overrides', () => {
    const partial = ProgressRing({ step: 2, total: 5, label: '步骤进度' })
    const partialRoot = findBySlot(partial, 'progress-ring')
    expect(partialRoot?.props?.role).toBe('progressbar')
    expect(partialRoot?.props?.['aria-label']).toBe('步骤进度')
    expect(partialRoot?.props?.['aria-valuenow']).toBe(2)
    expect(partialRoot?.props?.['aria-valuemax']).toBe(5)
    expect(partialRoot?.props?.['data-tone']).toBe('working')

    const partialCircles: ElementNode[] = []
    walkTree(partial, (el) => {
      if (el.type === 'circle') partialCircles.push(el)
    })
    expect(partialCircles).toHaveLength(2)
    expect(Number(partialCircles[1].props?.strokeDashoffset)).toBeGreaterThan(0)

    const done = ProgressRing({ step: 5, total: 5, label: '步骤进度', size: 'md' })
    const doneRoot = findBySlot(done, 'progress-ring')
    expect(doneRoot?.props?.['data-tone']).toBe('success')
    expect(doneRoot?.props?.['data-complete']).toBe('true')
    expect(doneRoot?.props?.['data-size']).toBe('md')

    const doneCircles: ElementNode[] = []
    walkTree(done, (el) => {
      if (el.type === 'circle') doneCircles.push(el)
    })
    expect(Number(doneCircles[1].props?.strokeDashoffset)).toBe(0)

    const customTone = findBySlot(ProgressRing({ step: 3, total: 3, tone: 'attention' }), 'progress-ring')
    expect(customTone?.props?.['data-tone']).toBe('attention')
  })
})
