import { useTranslation } from 'react-i18next'
import { LanguagePicker } from '../Language'
import { lazy, useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, isDesktop, serverControls, type Account } from '@mikka/client'
import { Button, KbdGroup, Picker } from '@mikka/ui'
import { ChevronDown, Globe, LogOut, UserPlus } from 'lucide-react'
import {
  AppearanceSwitch,
  eventToShortcut,
  localZone,
  Notice,
  SHORTCUT_ACTIONS,
  useIntentKey,
  type ChatFont,
  type DiffView,
  type PersonalPreferencesController,
  type ShortcutAction,
} from '../controls'
import { messageKeys, shortcutHint } from '../usePersonalPreferences'

const Servers = lazy(() => import('../Servers'))

const FONT_OPTIONS = [
  ['default', 'Default'],
  ['sans', 'Sans serif'],
  ['system', 'System font'],
  ['readable', 'Readable'],
] as const satisfies readonly [ChatFont, string][]

const DIFF_OPTIONS = [
  ['unified', 'Unified'],
  ['split', 'Side by side'],
] as const satisfies readonly [DiffView, string][]

const builtinShortcuts = (sendKey: keyof typeof messageKeys) =>
  [
    [messageKeys[sendKey], 'Send message / New line', ' / '],
    [['/', '@'], 'Commands · Mention a Bot', ' · '],
    [['ArrowLeft', 'ArrowRight'], 'Switch tabs or submenus', ' / '],
    [['Shift+ArrowLeft', 'Shift+ArrowRight'], 'Reorder tabs', ' / '],
    [['Delete', 'Shift+F10'], 'Close tab · Context menu', ' · '],
    [['Escape'], 'Close a submenu or dialog'],
  ] as const

const fontLabel = (id: ChatFont) => FONT_OPTIONS.find(([key]) => key === id)?.[1] ?? 'Default'

export function PreferencesPanel({
  scope,
  preferences,
  openAppearance,
}: {
  scope: string
  preferences: PersonalPreferencesController
  openAppearance: () => void
}) {
  const { t } = useTranslation('personal')
  const intents = useIntentKey()
  const key = [scope, 'zone']
  const client = useQueryClient()
  const zone = useQuery({ queryKey: key, queryFn: ({ signal }) => api.timeZone(signal) })
  const save = useMutation({
    mutationFn: (next: string) => api.setZone(next, intents.keyFor('zone:' + next)),
    onSuccess: async (data, next) => {
      intents.clear('zone:' + next)
      await client.cancelQueries({ queryKey: key })
      client.setQueryData(key, data)
    },
  })
  const value = zone.data?.source === 'manual' ? (zone.data.timeZone ?? 'auto') : 'auto'
  const zoneItems = [
    { id: 'auto', label: t('Automatic · {{zone}}', { zone: localZone() }) },
    ...Array.from(new Set(['UTC', ...Intl.supportedValuesOf('timeZone')])).map((id) => ({ id, label: id })),
  ]
  return (
    <section className="flex flex-col divide-y">
      <div className="flex flex-wrap items-center justify-between gap-3 py-5">
        <h2 className="font-medium">{t('Appearance')}</h2>
        <AppearanceSwitch theme={preferences.theme} setTheme={preferences.setTheme} />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 py-5">
        <h2 className="font-medium">{t('Language', { ns: 'common' })}</h2>
        <LanguagePicker />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 py-5">
        <h2 className="font-medium">{t('Time zone')}</h2>
        {zone.data && (
          <Picker
            label={t('Time zone')}
            value={value}
            items={zoneItems}
            disabled={save.isPending}
            change={(next) => save.mutate(next)}
          >
            <Globe />
            <span className="truncate">{value === 'auto' ? zoneItems[0].label : value}</span>
            <ChevronDown />
          </Picker>
        )}
        {zone.isPending && (
          <div role="status" className="h-9 w-40 rounded-lg bg-muted motion-safe:animate-pulse">
            <span className="sr-only">{t('Loading time zones')}</span>
          </div>
        )}
        <Notice error={zone.error} retry={zone.refetch} />
        <Notice error={save.error ?? preferences.error} />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 py-5">
        <div className="flex flex-col gap-1">
          <h2 className="font-medium">{t('Message font and diff view')}</h2>
          <p className="text-xs text-muted-foreground">
            {t(fontLabel(preferences.chatFont))} ·{' '}
            {t(preferences.diffView === 'split' ? 'Side by side' : 'Unified')}
          </p>
        </div>
        <Button variant="outline" onClick={openAppearance}>
          {t('Appearance settings')}
        </Button>
      </div>
    </section>
  )
}

export function AppearancePanel({ preferences }: { preferences: PersonalPreferencesController }) {
  const { t } = useTranslation('personal')
  return (
    <section className="flex flex-col gap-6">
      <Notice error={preferences.error} retry={preferences.refetch} />
      <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-4">
        <h2 className="font-medium">{t('Color mode')}</h2>
        <AppearanceSwitch theme={preferences.theme} setTheme={preferences.setTheme} />
      </div>
      <div className="flex flex-col gap-3 border-b pb-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-medium">{t('Chat font')}</h2>
          <div
            role="group"
            aria-label={t('Chat font')}
            className="segmented inline-flex flex-wrap items-center gap-1 rounded-lg bg-muted p-1 text-foreground"
          >
            {FONT_OPTIONS.map(([id, label]) => (
              <Button
                key={id}
                aria-pressed={preferences.chatFont === id}
                onClick={() => preferences.setChatFont(id)}
              >
                {t(label)}
              </Button>
            ))}
          </div>
        </div>
        <div className="message rounded-xl border bg-card p-3 text-sm">
          {t('This font applies to all thread and Bot messages.')}
        </div>
      </div>
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-medium">{t('Diff view')}</h2>
          <div
            role="group"
            aria-label={t('Diff view')}
            className="segmented inline-flex flex-wrap items-center gap-1 rounded-lg bg-muted p-1 text-foreground"
          >
            {DIFF_OPTIONS.map(([id, label]) => (
              <Button
                key={id}
                aria-pressed={preferences.diffView === id}
                onClick={() => preferences.setDiffView(id)}
              >
                {t(label)}
              </Button>
            ))}
          </div>
        </div>
        {preferences.diffView === 'split' ? (
          <div data-diff-preview="split" className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div className="rounded-lg border bg-card p-3 text-xs">
              <p className="text-muted-foreground">{t('Before')}</p>
              <code className="block pt-1">- const timeout = 5000</code>
            </div>
            <div className="rounded-lg border bg-card p-3 text-xs">
              <p className="text-muted-foreground">{t('After')}</p>
              <code className="block pt-1">+ const timeout = 30000</code>
            </div>
          </div>
        ) : (
          <div
            data-diff-preview="unified"
            className="flex flex-col gap-1 rounded-lg border bg-card p-3 text-xs"
          >
            <code className="text-muted-foreground">- const timeout = 5000</code>
            <code>+ const timeout = 30000</code>
          </div>
        )}
      </div>
      <div className="flex justify-end">
        <Button
          variant="outline"
          disabled={preferences.isPending}
          onClick={() => preferences.resetGroup('appearance')}
        >
          {t('Reset appearance')}
        </Button>
      </div>
    </section>
  )
}

export function AccountPanel({
  account,
  addAccount,
  signOut,
}: {
  account: Account
  addAccount: () => void
  signOut: () => void
}) {
  const { t } = useTranslation('personal')
  const servers = serverControls()
  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-col gap-1 rounded-xl border bg-card p-4">
        <p className="font-medium wrap-anywhere">{account.accounts[0].email}</p>
        <p className="text-xs text-muted-foreground wrap-anywhere">
          {account.currentAccountId} ·{' '}
          {t('{{count, number}} linked accounts', { count: account.accounts.length })}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" onClick={addAccount}>
          <UserPlus />
          {t('Add account', { ns: 'auth' })}
        </Button>
        <Button onClick={signOut}>
          <LogOut />
          {t('Sign out')}
        </Button>
      </div>
      {servers && <Servers servers={servers} manage addAccount={isDesktop() ? addAccount : undefined} />}
    </section>
  )
}

export function ShortcutsPanel({ preferences }: { preferences: PersonalPreferencesController }) {
  const { t } = useTranslation('personal')
  const [recording, setRecording] = useState<ShortcutAction | null>(null)
  const [unsupported, setUnsupported] = useState(false)

  useEffect(() => {
    if (!recording) {
      delete document.documentElement.dataset.recordingShortcut
      return
    }
    document.documentElement.dataset.recordingShortcut = 'true'
    const onKeyDown = (event: KeyboardEvent) => {
      event.preventDefault()
      event.stopPropagation()
      if (event.key === 'Escape') {
        setRecording(null)
        setUnsupported(false)
        return
      }
      const next = eventToShortcut(event)
      if (!next) {
        setUnsupported(true)
        return
      }
      preferences.setShortcut(recording, next)
      setRecording(null)
      setUnsupported(false)
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => {
      delete document.documentElement.dataset.recordingShortcut
      window.removeEventListener('keydown', onKeyDown, true)
    }
  }, [recording, preferences])

  return (
    <section className="flex flex-col gap-6">
      <Notice error={preferences.error} retry={preferences.refetch} />
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-medium">{t('Custom global shortcuts')}</h2>
          <Button
            variant="outline"
            disabled={preferences.isPending}
            onClick={() => {
              setRecording(null)
              preferences.resetGroup('keyboard_shortcuts')
            }}
          >
            {t('Reset shortcuts')}
          </Button>
        </div>
        {unsupported && (
          <p role="status" className="text-xs text-destructive">
            {t('Unsupported key. Press a letter, number or key combination.')}
          </p>
        )}
        <div className="flex flex-col divide-y rounded-xl border bg-card">
          {SHORTCUT_ACTIONS.map(({ action, label }) => {
            const binding = preferences.shortcuts[action]
            const active = recording === action
            return (
              <div
                key={action}
                className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm"
              >
                <span className="font-medium">{t(label)}</span>
                <div className="flex flex-wrap items-center gap-2">
                  {active ? (
                    <span role="status">{t('Press a key…')}</span>
                  ) : binding ? (
                    <KbdGroup keys={shortcutHint(binding).labels} />
                  ) : (
                    <span>{t('Disabled')}</span>
                  )}
                  <Button
                    variant="outline"
                    aria-label={t('Edit {{action}}', { action: t(label) })}
                    onClick={() => {
                      setUnsupported(false)
                      setRecording(active ? null : action)
                    }}
                  >
                    {active ? t('Cancel', { ns: 'common' }) : t('Edit')}
                  </Button>
                  {binding && (
                    <Button
                      aria-label={t('Disable {{action}}', { action: t(label) })}
                      disabled={preferences.isPending}
                      onClick={() => preferences.setShortcut(action, '')}
                    >
                      {t('Disable')}
                    </Button>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      </div>
      <div className="flex flex-col gap-2">
        <h2 className="text-sm font-medium">{t('Built-in navigation shortcuts')}</h2>
        <div className="flex flex-col divide-y rounded-xl border bg-card">
          {builtinShortcuts(preferences.sendKey).map(([[first, second], desc, separator]) => (
            <div key={desc} className="flex flex-wrap items-center justify-between gap-4 px-4 py-3 text-sm">
              <span>{t(desc)}</span>
              <span dir="ltr">
                <KbdGroup keys={shortcutHint(first).labels} />
                {separator}
                {second && <KbdGroup keys={shortcutHint(second).labels} />}
              </span>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}
