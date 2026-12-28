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

const FONT_OPTIONS: readonly [ChatFont, string][] = [
  ['default', '默认'],
  ['sans', '无衬线'],
  ['system', '系统字体'],
  ['readable', '易读字体'],
]

const DIFF_OPTIONS: readonly [DiffView, string][] = [
  ['unified', '统一视图'],
  ['split', '分栏对比'],
]

const builtinShortcuts = (sendKey: keyof typeof messageKeys) =>
  [
    [messageKeys[sendKey], '发送消息 / 换行', ' / '],
    [['/', '@'], '命令菜单 · 提及 Bot', ' · '],
    [['ArrowLeft', 'ArrowRight'], '切换标签页或子菜单', ' / '],
    [['Shift+ArrowLeft', 'Shift+ArrowRight'], '调整标签页顺序', ' / '],
    [['Delete', 'Shift+F10'], '关闭标签页 · 上下文菜单', ' · '],
    [['Escape'], '逐级关闭子菜单或弹窗'],
  ] as const

const fontLabel = (id: ChatFont) => FONT_OPTIONS.find(([key]) => key === id)?.[1] ?? '默认'

export function PreferencesPanel({
  scope,
  preferences,
  openAppearance,
}: {
  scope: string
  preferences: PersonalPreferencesController
  openAppearance: () => void
}) {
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
    { id: 'auto', label: '自动 · ' + localZone() },
    ...Array.from(new Set(['UTC', ...Intl.supportedValuesOf('timeZone')])).map((id) => ({ id, label: id })),
  ]
  return (
    <section className="flex flex-col divide-y">
      <div className="flex flex-wrap items-center justify-between gap-3 py-5">
        <h2 className="font-medium">外观</h2>
        <AppearanceSwitch theme={preferences.theme} setTheme={preferences.setTheme} />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 py-5">
        <h2 className="font-medium">时区</h2>
        {zone.data && (
          <Picker
            label="时区"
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
            <span className="sr-only">正在加载时区</span>
          </div>
        )}
        <Notice error={zone.error} retry={zone.refetch} />
        <Notice error={save.error ?? preferences.error} />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 py-5">
        <div className="flex flex-col gap-1">
          <h2 className="font-medium">消息字体与 Diff</h2>
          <p className="text-xs text-muted-foreground">
            {fontLabel(preferences.chatFont)} · {preferences.diffView === 'split' ? '分栏对比' : '统一视图'}
          </p>
        </div>
        <Button variant="outline" onClick={openAppearance}>
          外观设置
        </Button>
      </div>
    </section>
  )
}

export function AppearancePanel({ preferences }: { preferences: PersonalPreferencesController }) {
  return (
    <section className="flex flex-col gap-6">
      <Notice error={preferences.error} retry={preferences.refetch} />
      <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-4">
        <h2 className="font-medium">色彩模式</h2>
        <AppearanceSwitch theme={preferences.theme} setTheme={preferences.setTheme} />
      </div>
      <div className="flex flex-col gap-3 border-b pb-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-medium">聊天消息字体</h2>
          <div
            role="group"
            aria-label="聊天消息字体"
            className="segmented inline-flex flex-wrap items-center gap-1 rounded-lg bg-muted p-1 text-foreground"
          >
            {FONT_OPTIONS.map(([id, label]) => (
              <Button
                key={id}
                aria-pressed={preferences.chatFont === id}
                onClick={() => preferences.setChatFont(id)}
              >
                {label}
              </Button>
            ))}
          </div>
        </div>
        <div className="message rounded-xl border bg-card p-3 text-sm">
          预览：所有工作线程与 Bot 消息正文实时应用所选字体
        </div>
      </div>
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-medium">Diff 视图</h2>
          <div
            role="group"
            aria-label="Diff 视图"
            className="segmented inline-flex flex-wrap items-center gap-1 rounded-lg bg-muted p-1 text-foreground"
          >
            {DIFF_OPTIONS.map(([id, label]) => (
              <Button
                key={id}
                aria-pressed={preferences.diffView === id}
                onClick={() => preferences.setDiffView(id)}
              >
                {label}
              </Button>
            ))}
          </div>
        </div>
        {preferences.diffView === 'split' ? (
          <div data-diff-preview="split" className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div className="rounded-lg border bg-card p-3 text-xs">
              <p className="text-muted-foreground">变更前</p>
              <code className="block pt-1">- const timeout = 5000</code>
            </div>
            <div className="rounded-lg border bg-card p-3 text-xs">
              <p className="text-muted-foreground">变更后</p>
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
          恢复默认外观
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
  const servers = serverControls()
  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-col gap-1 rounded-xl border bg-card p-4">
        <p className="font-medium wrap-anywhere">{account.accounts[0].email}</p>
        <p className="text-xs text-muted-foreground wrap-anywhere">
          {account.currentAccountId} · 已关联 {account.accounts.length} 个账号
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" onClick={addAccount}>
          <UserPlus />
          添加账号
        </Button>
        <Button onClick={signOut}>
          <LogOut />
          退出登录
        </Button>
      </div>
      {servers && <Servers servers={servers} manage addAccount={isDesktop() ? addAccount : undefined} />}
    </section>
  )
}

export function ShortcutsPanel({ preferences }: { preferences: PersonalPreferencesController }) {
  const [recording, setRecording] = useState<ShortcutAction | null>(null)
  const [hint, setHint] = useState('')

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
        setHint('')
        return
      }
      const next = eventToShortcut(event)
      if (!next) {
        setHint('不支持该按键，请按字母、数字或组合键')
        return
      }
      preferences.setShortcut(recording, next)
      setRecording(null)
      setHint('')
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
          <h2 className="text-sm font-medium">自定义全局快捷键</h2>
          <Button
            variant="outline"
            disabled={preferences.isPending}
            onClick={() => {
              setRecording(null)
              preferences.resetGroup('keyboard_shortcuts')
            }}
          >
            恢复默认快捷键
          </Button>
        </div>
        {hint && (
          <p role="status" className="text-xs text-destructive">
            {hint}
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
                <span className="font-medium">{label}</span>
                <div className="flex flex-wrap items-center gap-2">
                  {active ? (
                    <span role="status">请按下按键…</span>
                  ) : binding ? (
                    <KbdGroup keys={shortcutHint(binding).labels} />
                  ) : (
                    <span>已禁用</span>
                  )}
                  <Button
                    variant="outline"
                    aria-label={'修改' + label}
                    onClick={() => {
                      setHint('')
                      setRecording(active ? null : action)
                    }}
                  >
                    {active ? '取消' : '修改'}
                  </Button>
                  {binding && (
                    <Button
                      aria-label={'禁用' + label}
                      disabled={preferences.isPending}
                      onClick={() => preferences.setShortcut(action, '')}
                    >
                      禁用
                    </Button>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      </div>
      <div className="flex flex-col gap-2">
        <h2 className="text-sm font-medium">内置导航键</h2>
        <div className="flex flex-col divide-y rounded-xl border bg-card">
          {builtinShortcuts(preferences.sendKey).map(([[first, second], desc, separator]) => (
            <div key={desc} className="flex flex-wrap items-center justify-between gap-4 px-4 py-3 text-sm">
              <span>{desc}</span>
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
