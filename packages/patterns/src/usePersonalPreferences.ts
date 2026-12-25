import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { api, type PersonalSettingsPatch } from '@mikka/client'

export function useIntentKey() {
  const keys = useRef<Map<string, string>>(new Map())
  return {
    keyFor(intent: string) {
      let existing = keys.current.get(intent)
      if (!existing) {
        existing = crypto.randomUUID()
        keys.current.set(intent, existing)
      }
      return existing
    },
    clear(intent: string) {
      keys.current.delete(intent)
    },
  }
}

export function useMedia(query: string) {
  const [matches, setMatches] = useState(() => matchMedia(query).matches)
  useEffect(() => {
    const media = matchMedia(query)
    const update = () => setMatches(media.matches)
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [query])
  return matches
}

export type ThemeMode = 'system' | 'light' | 'dark'
export type ChatFont = 'default' | 'sans' | 'system' | 'readable'
export type DiffView = 'unified' | 'split'

export const SHORTCUT_ACTIONS = [
  { action: 'search.open', label: '搜索线程与工作区', defaultBinding: 'Mod+KeyK', editable: true },
  { action: 'settings.open', label: '打开设置', defaultBinding: 'Mod+Comma', editable: false },
  { action: 'sidebar.toggle', label: '切换左侧导航栏', defaultBinding: 'Mod+KeyB', editable: true },
  { action: 'task.create', label: '新建线程', defaultBinding: 'KeyC', editable: false },
  { action: 'theme.toggle', label: '切换浅色与深色模式', defaultBinding: 'KeyD', editable: false },
] as const

export type ShortcutAction = (typeof SHORTCUT_ACTIONS)[number]['action']

const CODE_LABELS: Record<string, string> = {
  Comma: ',',
  Period: '.',
  Slash: '/',
  Backslash: '\\',
  Semicolon: ';',
  Quote: "'",
  BracketLeft: '[',
  BracketRight: ']',
  Minus: '-',
  Equal: '=',
  Backquote: '`',
}

export function formatShortcut(binding: string) {
  if (!binding) return '已禁用'
  return binding
    .split('+')
    .map((part) => {
      if (part === 'Mod') return 'Cmd/Ctrl'
      if (part.startsWith('Key')) return part.slice(3)
      if (part.startsWith('Digit')) return part.slice(5)
      return CODE_LABELS[part] ?? part
    })
    .join(' + ')
}

const RESERVED_CODES = new Set([
  'ShiftLeft',
  'ShiftRight',
  'ControlLeft',
  'ControlRight',
  'MetaLeft',
  'MetaRight',
  'AltLeft',
  'AltRight',
  'Escape',
  'Tab',
  'Enter',
  'Space',
  'Backspace',
  'Delete',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Home',
  'End',
  'PageUp',
  'PageDown',
  'F5',
])

export function eventToShortcut(event: {
  code: string
  metaKey: boolean
  ctrlKey: boolean
  altKey: boolean
  shiftKey: boolean
}): string | null {
  if (!event.code || RESERVED_CODES.has(event.code)) return null
  const mod = event.metaKey || event.ctrlKey
  if (mod && event.code === 'KeyR') return null
  const validCode =
    /^Key[A-Z]$/.test(event.code) ||
    /^Digit\d$/.test(event.code) ||
    /^F(?:[1-9]|1[0-2])$/.test(event.code) ||
    Object.hasOwn(CODE_LABELS, event.code)
  if (!validCode) return null
  const parts: string[] = []
  if (mod) parts.push('Mod')
  if (event.altKey) parts.push('Alt')
  if (event.shiftKey) parts.push('Shift')
  parts.push(event.code)
  return parts.join('+')
}

export function matchesShortcut(
  event: { code: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey: boolean },
  binding: string,
) {
  if (!binding) return false
  const parts = binding.split('+')
  const code = parts.pop()
  if (!code || event.code !== code) return false
  const wantMod = parts.includes('Mod')
  const wantAlt = parts.includes('Alt')
  const wantShift = parts.includes('Shift')
  return (
    (event.metaKey || event.ctrlKey) === wantMod && event.altKey === wantAlt && event.shiftKey === wantShift
  )
}

function readStored<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  try {
    const value = localStorage.getItem(key) as T | null
    if (value && allowed.includes(value)) return value
  } catch {
    // boundary-fallback: browser localStorage can throw when storage is disabled or blocked
  }
  return fallback
}

function writeStored(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    // boundary-fallback: browser localStorage can throw on quota exceeded or blocked storage
  }
}

const THEMES: readonly ThemeMode[] = ['system', 'light', 'dark']
const FONTS: readonly ChatFont[] = ['default', 'sans', 'system', 'readable']
const DIFFS: readonly DiffView[] = ['unified', 'split']

type OptimisticPreferences = {
  theme?: ThemeMode
  chatFont?: ChatFont
  diffView?: DiffView
  shortcuts?: Partial<Record<ShortcutAction, string>>
}

type ServerValues = Record<string, { value?: unknown } | undefined> | undefined

function pickAllowed<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return typeof value === 'string' && allowed.includes(value as T) ? (value as T) : fallback
}

function resolvePreferences(
  values: ServerValues,
  localTheme: ThemeMode,
  localFont: ChatFont,
  localDiff: DiffView,
  localShortcuts: Partial<Record<ShortcutAction, string>>,
  optimistic: OptimisticPreferences,
) {
  const confirmedTheme = pickAllowed(values?.appearanceColorScheme?.value, THEMES, localTheme)
  const confirmedFont = pickAllowed(values?.chatFont?.value, FONTS, localFont)
  const confirmedDiff = pickAllowed(values?.diffView?.value, DIFFS, localDiff)
  const shortcuts = Object.fromEntries(
    SHORTCUT_ACTIONS.map(({ action, defaultBinding }) => {
      const opt = optimistic.shortcuts?.[action]
      if (opt !== undefined) return [action, opt]
      const srv = values?.['keyboardShortcuts.' + action]?.value
      if (typeof srv === 'string') return [action, srv]
      return [action, localShortcuts[action] ?? defaultBinding]
    }),
  ) as Record<ShortcutAction, string>
  return [
    confirmedTheme,
    confirmedFont,
    confirmedDiff,
    optimistic.theme ?? confirmedTheme,
    optimistic.chatFont ?? confirmedFont,
    optimistic.diffView ?? confirmedDiff,
    shortcuts,
  ] as const
}

function useSyncPreferenceDom(
  dark: boolean,
  theme: ThemeMode,
  chatFont: ChatFont,
  diffView: DiffView,
  confirmedTheme: ThemeMode,
  confirmedFont: ChatFont,
  confirmedDiff: DiffView,
) {
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark' || (theme === 'system' && dark))
  }, [dark, theme])
  useEffect(() => {
    document.documentElement.dataset.chatFont = chatFont
  }, [chatFont])
  useEffect(() => {
    document.documentElement.dataset.diffView = diffView
  }, [diffView])
  useEffect(() => {
    writeStored('mikka:appearance', confirmedTheme)
  }, [confirmedTheme])
  useEffect(() => {
    writeStored('mikka:chat-font', confirmedFont)
  }, [confirmedFont])
  useEffect(() => {
    writeStored('mikka:diff-view', confirmedDiff)
  }, [confirmedDiff])
}

function usePreferenceMutations(
  workspaceId: string | undefined,
  queryKey: string[],
  client: QueryClient,
  intents: ReturnType<typeof useIntentKey>,
  setLocalTheme: (next: ThemeMode) => void,
  setLocalFont: (next: ChatFont) => void,
  setLocalDiff: (next: DiffView) => void,
  setLocalShortcuts: (next: Partial<Record<ShortcutAction, string>>) => void,
  setOptimistic: (next: OptimisticPreferences) => void,
) {
  const patch = useMutation({
    mutationFn: ({ body, intent }: { body: PersonalSettingsPatch; intent: string }) =>
      api.patchPersonalSettings(workspaceId!, body, intents.keyFor(intent)),
    onSuccess: (data, { intent }) => {
      intents.clear(intent)
      client.setQueryData(queryKey, data)
      const nextTheme = data.values.appearanceColorScheme?.value
      const nextFont = data.values.chatFont?.value
      const nextDiff = data.values.diffView?.value
      if (typeof nextTheme === 'string' && THEMES.includes(nextTheme as ThemeMode))
        setLocalTheme(nextTheme as ThemeMode)
      if (typeof nextFont === 'string' && FONTS.includes(nextFont as ChatFont))
        setLocalFont(nextFont as ChatFont)
      if (typeof nextDiff === 'string' && DIFFS.includes(nextDiff as DiffView))
        setLocalDiff(nextDiff as DiffView)
      setOptimistic({})
    },
    onError: () => setOptimistic({}),
  })
  const reset = useMutation({
    mutationFn: (group: 'appearance' | 'keyboard_shortcuts') =>
      api.resetPersonalSettings(workspaceId!, group, intents.keyFor('reset:' + group)),
    onSuccess: (data, group) => {
      intents.clear('reset:' + group)
      client.setQueryData(queryKey, data)
      setOptimistic({})
      if (group === 'appearance') {
        setLocalTheme('system')
        setLocalFont('default')
        setLocalDiff('unified')
      } else {
        setLocalShortcuts({})
      }
    },
  })
  return [patch, reset] as const
}

export function usePersonalPreferences(scope?: string, workspaceId?: string) {
  const client = useQueryClient()
  const intents = useIntentKey()
  const dark = useMedia('(prefers-color-scheme:dark)')
  const [localTheme, setLocalTheme] = useState<ThemeMode>(() =>
    readStored('mikka:appearance', THEMES, 'system'),
  )
  const [localFont, setLocalFont] = useState<ChatFont>(() => readStored('mikka:chat-font', FONTS, 'default'))
  const [localDiff, setLocalDiff] = useState<DiffView>(() => readStored('mikka:diff-view', DIFFS, 'unified'))
  const [localShortcuts, setLocalShortcuts] = useState<Partial<Record<ShortcutAction, string>>>({})
  const [optimistic, setOptimistic] = useState<OptimisticPreferences>({})

  const queryKey = [scope ?? 'anon', 'personalSettings']
  const query = useQuery({
    queryKey,
    queryFn: ({ signal }) => api.personalSettings(workspaceId!, signal),
    enabled: Boolean(scope && workspaceId),
    retry: false,
  })
  const [confirmedTheme, confirmedFont, confirmedDiff, theme, chatFont, diffView, shortcuts] =
    resolvePreferences(query.data?.values, localTheme, localFont, localDiff, localShortcuts, optimistic)
  useSyncPreferenceDom(dark, theme, chatFont, diffView, confirmedTheme, confirmedFont, confirmedDiff)
  const [patch, reset] = usePreferenceMutations(
    workspaceId,
    queryKey,
    client,
    intents,
    setLocalTheme,
    setLocalFont,
    setLocalDiff,
    setLocalShortcuts,
    setOptimistic,
  )

  function setTheme(next: ThemeMode) {
    if (!workspaceId) return setLocalTheme(next)
    setOptimistic((prev) => ({ ...prev, theme: next }))
    patch.mutate({ body: { appearanceColorScheme: next }, intent: 'pref:theme:' + next })
  }
  function setChatFont(next: ChatFont) {
    if (!workspaceId) return setLocalFont(next)
    setOptimistic((prev) => ({ ...prev, chatFont: next }))
    patch.mutate({ body: { chatFont: next }, intent: 'pref:font:' + next })
  }
  function setDiffView(next: DiffView) {
    if (!workspaceId) return setLocalDiff(next)
    setOptimistic((prev) => ({ ...prev, diffView: next }))
    patch.mutate({ body: { diffView: next }, intent: 'pref:diff:' + next })
  }
  function setShortcut(action: ShortcutAction, binding: string) {
    if (!workspaceId) return setLocalShortcuts((prev) => ({ ...prev, [action]: binding }))
    setOptimistic((prev) => ({ ...prev, shortcuts: { ...prev.shortcuts, [action]: binding } }))
    patch.mutate({
      body: { ['keyboardShortcuts.' + action]: binding },
      intent: 'pref:key:' + action + ':' + binding,
    })
  }
  function resetGroup(group: 'appearance' | 'keyboard_shortcuts') {
    if (workspaceId) return reset.mutate(group)
    if (group === 'appearance') {
      setLocalTheme('system')
      setLocalFont('default')
      setLocalDiff('unified')
    } else setLocalShortcuts({})
  }

  return {
    theme,
    dark,
    chatFont,
    diffView,
    shortcuts,
    setTheme,
    setChatFont,
    setDiffView,
    setShortcut,
    resetGroup,
    isPending: patch.isPending || reset.isPending,
    error: patch.error ?? reset.error ?? (query.error && scope && workspaceId ? query.error : null),
    refetch: query.refetch,
  }
}

export type PersonalPreferencesController = ReturnType<typeof usePersonalPreferences>
