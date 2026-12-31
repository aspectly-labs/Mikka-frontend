import { createContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, ApiError, serverLink, type Account, type PersonalSettingsPatch } from '@mikka/client'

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

export const messageKeys = {
  enter: ['Enter', 'Shift+Enter'],
  modEnter: ['Mod+Enter', 'Enter'],
} as const
export const SendKeyContext = createContext<keyof typeof messageKeys>('enter')

export type ThemeMode = 'system' | 'light' | 'dark'
export type ChatFont = 'default' | 'sans' | 'system' | 'readable'
export type DiffView = 'unified' | 'split'

export const SHORTCUT_ACTIONS = [
  {
    action: 'search.open',
    label: 'Search threads and workspaces',
    defaultBinding: 'Mod+KeyK',
    editable: true,
    local: false,
  },
  {
    action: 'settings.open',
    label: 'Open settings',
    defaultBinding: 'Mod+Comma',
    editable: false,
    local: false,
  },
  {
    action: 'sidebar.toggle',
    label: 'Toggle sidebar',
    defaultBinding: 'Mod+KeyB',
    editable: true,
    local: false,
  },
  { action: 'task.create', label: 'New chat', defaultBinding: 'KeyC', editable: false, local: false },
  {
    action: 'theme.toggle',
    label: 'Switch between light and dark mode',
    defaultBinding: 'KeyD',
    editable: false,
    local: false,
  },
  {
    action: 'inspector.toggle',
    label: 'Toggle inspector',
    defaultBinding: 'Mod+Shift+KeyB',
    editable: true,
    local: true,
  },
  {
    action: 'thread.stop',
    label: 'Stop active thread',
    defaultBinding: 'Mod+Period',
    editable: true,
    local: true,
  },
] as const

export type ShortcutAction = (typeof SHORTCUT_ACTIONS)[number]['action']
const LOCAL_SHORTCUT_SET = new Set<string>(SHORTCUT_ACTIONS.filter((a) => a.local).map((a) => a.action))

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

const KEY_CAPS: Record<string, string> = {
  Control: 'Ctrl',
  Meta: '⌘',
  ArrowLeft: '←',
  ArrowRight: '→',
}

export function shortcutHint(binding: string, platform = navigator.platform) {
  const keys = binding.split('+').map((code) => {
    if (code === 'Mod') return /Mac|iPhone|iPad|iPod/.test(platform) ? 'Meta' : 'Control'
    if (code.startsWith('Key')) return code.slice(3)
    if (code.startsWith('Digit')) return code.slice(5)
    return CODE_LABELS[code] ?? code
  })
  return { labels: keys.map((key) => KEY_CAPS[key] ?? key), aria: keys.join('+') }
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

export function readStored<T extends string>(key: string | undefined, allowed: readonly T[], fallback: T): T {
  if (!key) return fallback
  try {
    const value = localStorage.getItem(key) as T | null
    if (value && allowed.includes(value)) return value
  } catch {
    // boundary-fallback: browser localStorage can throw when storage is disabled or blocked
  }
  return fallback
}

export function writeStored(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch {
    // boundary-fallback: browser localStorage can throw on quota exceeded or blocked storage
  }
}

export function clearLocalShortcuts(ownerId?: string) {
  if (ownerId) writeStored('mikka:local-shortcuts:' + preferenceOwner(ownerId), null)
}

export function findShortcutConflict(
  shortcuts: Record<ShortcutAction, string>,
  action: ShortcutAction,
  binding: string,
) {
  if (!binding) return null
  const isLocal = LOCAL_SHORTCUT_SET.has(action)
  return (
    SHORTCUT_ACTIONS.find(
      (item) =>
        item.action !== action && (isLocal || Boolean(item.local)) && shortcuts[item.action] === binding,
    )?.action ?? null
  )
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
  local: ReturnType<typeof readLocal>,
  synced: boolean,
  optimistic: OptimisticPreferences,
) {
  const confirmedTheme = synced
    ? pickAllowed(values?.appearanceColorScheme?.value, THEMES, local.theme)
    : local.theme
  const confirmedFont = pickAllowed(values?.chatFont?.value, FONTS, local.chatFont)
  const confirmedDiff = pickAllowed(values?.diffView?.value, DIFFS, local.diffView)
  const shortcuts = Object.fromEntries(
    SHORTCUT_ACTIONS.map(({ action, defaultBinding, local: isLocal }) => {
      if (isLocal) return [action, local.shortcuts[action] ?? defaultBinding]
      const opt = optimistic.shortcuts?.[action]
      if (opt !== undefined) return [action, opt]
      const srv = values?.['keyboardShortcuts.' + action]?.value
      if (typeof srv === 'string') return [action, srv]
      return [action, defaultBinding]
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

function useSyncPreferenceDom(dark: boolean, theme: ThemeMode, chatFont: ChatFont, diffView: DiffView) {
  useLayoutEffect(() => {
    const root = document.documentElement
    root.classList.toggle('dark', theme === 'dark' || (theme === 'system' && dark))
    root.dataset.chatFont = chatFont
    root.dataset.diffView = diffView
    return () => {
      root.classList.toggle('dark', dark)
      delete root.dataset.chatFont
      delete root.dataset.diffView
    }
  }, [dark, theme, chatFont, diffView])
}

export function preferenceOwner(ownerId?: string) {
  return JSON.stringify([serverLink('/mikka'), ownerId ?? null])
}

function readLocalShortcuts(owner?: string): Partial<Record<ShortcutAction, string>> {
  if (!owner) return {}
  try {
    const raw = localStorage.getItem('mikka:local-shortcuts:' + owner)
    const parsed = raw ? (JSON.parse(raw) as Record<string, unknown>) : null
    if (!parsed || typeof parsed !== 'object') return {}
    const out: Partial<Record<ShortcutAction, string>> = {}
    for (const key of LOCAL_SHORTCUT_SET) {
      if (typeof parsed[key] === 'string') out[key as ShortcutAction] = parsed[key]
    }
    return out
  } catch {
    // boundary-fallback: browser localStorage can throw or contain malformed JSON
    return {}
  }
}

function readLocal(owner?: string) {
  return {
    owner,
    theme: readStored(owner && 'mikka:appearance:' + owner, THEMES, 'system'),
    chatFont: readStored(owner && 'mikka:chat-font:' + owner, FONTS, 'default'),
    diffView: readStored(owner && 'mikka:diff-view:' + owner, DIFFS, 'unified'),
    shortcuts: readLocalShortcuts(owner),
  }
}

export function usePersonalPreferences(scope?: string, account?: Account) {
  const workspaceId = account?.workspace.id
  const owner = account && preferenceOwner(account.currentAccountId)
  const client = useQueryClient()
  const intents = useIntentKey()
  const dark = useMedia('(prefers-color-scheme:dark)')
  const [local, setLocal] = useState(() => readLocal(owner))
  const [optimistic, setOptimistic] = useState<OptimisticPreferences>({})
  const [localError, setLocalError] = useState<ApiError | null>(null)
  if (local.owner !== owner) {
    setLocal(readLocal(owner))
    setOptimistic({})
    setLocalError(null)
  }

  const queryKey = [scope ?? 'anon', 'personalSettings', owner]
  const query = useQuery({
    queryKey,
    queryFn: ({ signal }) => api.personalSettings(workspaceId!, signal),
    enabled: Boolean(scope && workspaceId),
    retry: false,
  })
  const values = query.data?.values
  // A missing preference on older servers means Enter. Never guess Enter while loading or on failure.
  const sendKey: keyof typeof messageKeys =
    values && !query.error && (!values.sendKey || values.sendKey.value === 'enter') ? 'enter' : 'modEnter'
  const synced = values?.appearanceSync?.value === true
  const [confirmedTheme, confirmedFont, confirmedDiff, theme, chatFont, diffView, shortcuts] =
    resolvePreferences(values, local, synced, optimistic)
  useSyncPreferenceDom(dark, theme, chatFont, diffView)
  useEffect(() => {
    if (!owner || !values) return
    writeStored('mikka:appearance:' + owner, confirmedTheme)
    writeStored('mikka:chat-font:' + owner, confirmedFont)
    writeStored('mikka:diff-view:' + owner, confirmedDiff)
  }, [owner, values, confirmedTheme, confirmedFont, confirmedDiff])

  const patch = useMutation({
    mutationKey: queryKey,
    mutationFn: ({
      body,
      intent,
    }: {
      body: PersonalSettingsPatch | 'keyboard_shortcuts'
      intent: string
    }) => {
      const key = intents.keyFor(owner + ':' + intent)
      return body === 'keyboard_shortcuts'
        ? api.resetPersonalSettings(workspaceId!, body, key)
        : api.patchPersonalSettings(workspaceId!, body, key)
    },
    onSuccess: (data, { intent }) => {
      if (!client.getQueryState(queryKey)) return
      intents.clear(owner + ':' + intent)
      client.setQueryData(queryKey, data)
      if (intent === 'reset:appearance:local')
        setLocal((prev) => (prev.owner === owner ? { ...prev, theme: 'system' } : prev))
      if (intent === 'reset:keyboard_shortcuts') {
        if (owner) writeStored('mikka:local-shortcuts:' + owner, null)
        setLocal((prev) => (prev.owner === owner ? { ...prev, shortcuts: {} } : prev))
      }
    },
    onSettled: () => setOptimistic({}),
  })

  const mutateField = (patchOpt: OptimisticPreferences, body: PersonalSettingsPatch, intent: string) => {
    setOptimistic((prev) => ({ ...prev, ...patchOpt }))
    patch.mutate({ body, intent })
  }
  const setTheme = (next: ThemeMode) =>
    synced
      ? mutateField({ theme: next }, { appearanceColorScheme: next }, 'pref:theme:' + next)
      : setLocal((prev) => ({ ...prev, theme: next }))
  const setChatFont = (next: ChatFont) =>
    mutateField({ chatFont: next }, { chatFont: next }, 'pref:font:' + next)
  const setDiffView = (next: DiffView) =>
    mutateField({ diffView: next }, { diffView: next }, 'pref:diff:' + next)
  function setShortcut(action: ShortcutAction, binding: string) {
    setLocalError(null)
    patch.reset()
    if (findShortcutConflict(shortcuts, action, binding))
      return setLocalError(new ApiError(409, 'keyboardShortcutConflict'))
    if (LOCAL_SHORTCUT_SET.has(action)) {
      return setLocal((prev) => {
        const nextShortcuts = { ...prev.shortcuts, [action]: binding }
        if (owner) writeStored('mikka:local-shortcuts:' + owner, JSON.stringify(nextShortcuts))
        return { ...prev, shortcuts: nextShortcuts }
      })
    }
    setOptimistic((prev) => ({ ...prev, shortcuts: { ...prev.shortcuts, [action]: binding } }))
    patch.mutate({
      body: { ['keyboardShortcuts.' + action]: binding },
      intent: 'pref:key:' + action + ':' + binding,
    })
  }
  function resetGroup(group: 'appearance' | 'keyboard_shortcuts') {
    setLocalError(null)
    if (group === 'keyboard_shortcuts') return patch.mutate({ body: group, intent: 'reset:' + group })
    const body: PersonalSettingsPatch = { chatFont: null, diffView: null }
    if (synced) body.appearanceColorScheme = null
    patch.mutate({ body, intent: synced ? 'reset:appearance' : 'reset:appearance:local' })
  }

  return {
    theme,
    dark,
    chatFont,
    diffView,
    shortcuts,
    sendKey,
    setTheme,
    setChatFont,
    setDiffView,
    setShortcut,
    resetGroup,
    isPending: patch.isPending || !values,
    error: localError ?? patch.error ?? (query.error && scope && workspaceId ? query.error : null),
    refetch: query.refetch,
  }
}

export type PersonalPreferencesController = ReturnType<typeof usePersonalPreferences>
