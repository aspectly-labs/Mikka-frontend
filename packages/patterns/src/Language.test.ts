import { QueryClient } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const harness = vi.hoisted(() => {
  let resolveZhLoad: (() => void) | null = null
  let zhGate: Promise<void> = Promise.resolve()
  let backendReads = 0
  const resetZhGate = () => {
    backendReads = 0
    zhGate = new Promise<void>((resolve) => {
      resolveZhLoad = resolve
    })
  }
  return {
    get resolveZhLoad() {
      return resolveZhLoad
    },
    get zhGate() {
      return zhGate
    },
    get backendReads() {
      return backendReads
    },
    bumpReads() {
      backendReads += 1
    },
    resetZhGate,
    loadI18nNamespaceMock: vi.fn(async () => {}),
  }
})

vi.mock('@mikka/i18n', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@mikka/i18n')>()
  const testI18n = actual.i18n.createInstance()
  testI18n.use({
    type: 'backend',
    init() {},
    read(language: string, _namespace: string, callback: (err: Error | null, res: unknown) => void) {
      if (language !== 'zh-CN') {
        callback(null, {})
        return
      }
      harness.bumpReads()
      harness.zhGate.then(
        () => callback(null, { Hello: '你好' }),
        (error: unknown) => callback(error as Error, null),
      )
    },
  })
  return {
    ...actual,
    i18n: testI18n,
    loadI18nNamespace: harness.loadI18nNamespaceMock,
  }
})

import { i18n as testI18n } from '@mikka/i18n'

type StateSlot = { value: unknown; setter: (next: unknown) => void }
const stateSlots: StateSlot[] = []
let stateCursor = 0
let lastLayoutEffect: { fn: () => void | (() => void); deps: unknown[] } | null = null
let activeCleanup: (() => void) | null = null

vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react')>()
  return {
    ...actual,
    useState: <T>(initial: T | (() => T)) => {
      const idx = stateCursor++
      if (!stateSlots[idx]) {
        const value = typeof initial === 'function' ? (initial as () => T)() : initial
        stateSlots[idx] = {
          value,
          setter: (next: unknown) => {
            stateSlots[idx].value =
              typeof next === 'function' ? (next as (prev: unknown) => unknown)(stateSlots[idx].value) : next
          },
        }
      }
      return [stateSlots[idx].value as T, stateSlots[idx].setter]
    },
    useSyncExternalStore: <T>(_sub: () => () => void, snap: () => T) => snap(),
    useLayoutEffect: (fn: () => void | (() => void), deps?: unknown[]) => {
      lastLayoutEffect = { fn, deps: deps ?? [] }
    },
  }
})

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
vi.mock('@tanstack/react-query', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-query')>()
  return {
    ...actual,
    useQueryClient: () => queryClient,
  }
})

const listeners = new Map<string, Set<() => void>>()
const docEl = { lang: 'en' }
let navLanguage = 'en-US'
const storage = new Map<string, string>()

function stubBrowser() {
  listeners.clear()
  storage.clear()
  docEl.lang = 'en'
  navLanguage = 'en-US'
  vi.stubGlobal('document', { documentElement: docEl })
  vi.stubGlobal('location', { origin: 'https://app.mikka.test' })
  vi.stubGlobal('navigator', {
    get language() {
      return navLanguage
    },
    onLine: true,
  })
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => {
      storage.set(k, v)
    },
  })
  vi.stubGlobal('window', {
    addEventListener: (type: string, fn: () => void) => {
      let set = listeners.get(type)
      if (!set) {
        set = new Set()
        listeners.set(type, set)
      }
      set.add(fn)
    },
    removeEventListener: (type: string, fn: () => void) => {
      listeners.get(type)?.delete(fn)
    },
  })
}

import { LanguageProvider } from './Language'

function renderProvider(prevDeps?: unknown[]) {
  stateCursor = 0
  lastLayoutEffect = null
  const tree = LanguageProvider({ children: 'content' }) as {
    props: { children: { props: { value: [string, (mode: 'system' | 'en' | 'zh-CN') => void] } } }
  }
  const effect = lastLayoutEffect as { fn: () => void | (() => void); deps: unknown[] } | null
  const depsChanged =
    !prevDeps ||
    !effect ||
    prevDeps.length !== effect.deps.length ||
    effect.deps.some((d, i) => d !== prevDeps[i])
  if (depsChanged && effect) {
    activeCleanup?.()
    activeCleanup = effect.fn() ?? null
  }
  return {
    change: tree.props.children.props.value[1],
    deps: effect?.deps ?? [],
  }
}

async function flushMicrotasks() {
  for (let i = 0; i < 6; i++) await Promise.resolve()
}

describe('LanguageProvider race safety', () => {
  beforeEach(async () => {
    stateSlots.length = 0
    stateCursor = 0
    activeCleanup = null
    harness.loadI18nNamespaceMock.mockClear()
    stubBrowser()
    harness.resetZhGate()
    await testI18n.init({
      lng: 'en',
      fallbackLng: 'en',
      supportedLngs: ['en', 'zh-CN'],
      load: 'currentOnly',
      partialBundledLanguages: true,
      ns: ['common', 'settings', 'threads'],
      defaultNS: 'common',
      resources: {
        en: { common: {}, settings: { Hello: 'Hello' }, threads: {} },
        'zh-CN': { threads: { Message: '消息' } },
      },
    })
  })

  afterEach(() => {
    activeCleanup?.()
    activeCleanup = null
    vi.unstubAllGlobals()
  })

  it('settles on en during rapid en -> zh-CN -> en preference switches even when zh-CN resolves later', async () => {
    const first = renderProvider()
    expect(testI18n.resolvedLanguage).toBe('en')

    first.change('zh-CN')
    const second = renderProvider(first.deps)
    expect(docEl.lang).toBe('zh-CN')
    // While zh-CN lazy resources are pending, resolvedLanguage is still en.
    expect(harness.backendReads).toBeGreaterThan(0)
    expect(testI18n.resolvedLanguage).toBe('en')

    second.change('en')
    renderProvider(second.deps)
    expect(docEl.lang).toBe('en')

    harness.resolveZhLoad?.()
    await flushMicrotasks()

    expect(testI18n.resolvedLanguage).toBe('en')
    expect(docEl.lang).toBe('en')
    expect(harness.loadI18nNamespaceMock).not.toHaveBeenCalled()
  })

  it('settles on en during rapid system languagechange en -> zh-CN -> en without remounting the effect', async () => {
    renderProvider()
    expect(testI18n.resolvedLanguage).toBe('en')

    navLanguage = 'zh-CN'
    for (const fn of listeners.get('languagechange') ?? []) fn()
    expect(docEl.lang).toBe('zh-CN')
    expect(harness.backendReads).toBeGreaterThan(0)
    expect(testI18n.resolvedLanguage).toBe('en')

    navLanguage = 'en-US'
    for (const fn of listeners.get('languagechange') ?? []) fn()
    expect(docEl.lang).toBe('en')

    harness.resolveZhLoad?.()
    await flushMicrotasks()

    expect(testI18n.resolvedLanguage).toBe('en')
    expect(docEl.lang).toBe('en')
    expect(harness.loadI18nNamespaceMock).not.toHaveBeenCalled()
  })
})
