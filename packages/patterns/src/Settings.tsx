import { useEffect, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, type Account, type Environment } from '@mikka/client'
import { Button, Picker } from '@mikka/ui'
import { ChevronDown, Plus, Globe, LogOut } from 'lucide-react'
import { Notice } from './controls'

const localZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone
export function useReportZone(scope: string, authenticated: boolean) {
  const client = useQueryClient()
  useEffect(() => {
    if (!authenticated) return
    let last = ''
    const controller = new AbortController()
    const report = async () => {
      const current = localZone()
      if (current === last || document.hidden) return
      last = current
      try {
        await api.reportZone(current, controller.signal)
        if (!controller.signal.aborted) await client.invalidateQueries({ queryKey: [scope, 'zone'] })
      } catch {
        last = ''
      }
    }
    void report()
    window.addEventListener('focus', report)
    window.addEventListener('online', report)
    document.addEventListener('visibilitychange', report)
    return () => {
      controller.abort()
      window.removeEventListener('focus', report)
      window.removeEventListener('online', report)
      document.removeEventListener('visibilitychange', report)
    }
  }, [client, scope, authenticated])
}
export function Settings({
  account,
  scope,
  appearance,
  environments,
  create,
  signOut,
}: {
  account: Account | null
  scope: string
  appearance: ReactNode
  environments: Environment[]
  create: () => void
  signOut: () => void
}) {
  const key = [scope, 'zone']
  const client = useQueryClient()
  const zone = useQuery({ queryKey: key, queryFn: ({ signal }) => api.timeZone(signal), enabled: !!account })
  const save = useMutation({
    mutationFn: api.setZone,
    onSuccess: async (data) => {
      await client.cancelQueries({ queryKey: key })
      client.setQueryData(key, data)
    },
  })
  const value = zone.data?.source === 'manual' ? (zone.data.timeZone ?? 'auto') : 'auto'
  const items = [
    { id: 'auto', label: '自动 · ' + localZone() },
    ...Array.from(new Set(['UTC', ...Intl.supportedValuesOf('timeZone')])).map((id) => ({ id, label: id })),
  ]
  return (
    <div className="overflow-y-auto h-full">
      <div className="mx-auto max-w-3xl px-6 py-10 sm:px-12">
        <h1 className="text-2xl font-semibold tracking-tight mb-9">通用设置</h1>
        <section className="divide-y">
          <div className="flex items-center justify-between flex-wrap gap-3 py-5">
            <h2 className="font-medium">外观</h2>
            {appearance}
          </div>
          {account && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 py-5">
                <h2 className="font-medium">时区</h2>
                {zone.data && (
                  <Picker
                    label="时区"
                    value={value}
                    items={items}
                    disabled={save.isPending}
                    change={save.mutate}
                  >
                    <Globe />
                    <span className="truncate">{value === 'auto' ? items[0].label : value}</span>
                    <ChevronDown />
                  </Picker>
                )}
                {zone.isPending && (
                  <div role="status" className="h-9 w-40 rounded-lg bg-muted motion-safe:animate-pulse">
                    <span className="sr-only">正在加载时区</span>
                  </div>
                )}
                <Notice error={zone.error} retry={zone.refetch} />
                <Notice error={save.error} />
              </div>
              <div className="space-y-4 py-5">
                <div className="flex justify-between items-center">
                  <h2 className="font-medium">工作区环境</h2>
                  <Button variant="outline" onClick={create}>
                    <Plus />
                    新建环境
                  </Button>
                </div>
                {environments.map((e) => (
                  <div key={e.id} className="wrap-anywhere">
                    <p>{e.name}</p>
                    <p className="text-xs text-muted-foreground">{e.repositoryKeys.join(' · ')}</p>
                  </div>
                ))}
              </div>
              <div className="py-5 flex justify-between gap-2 items-center flex-wrap">
                <p className="truncate">{account.accounts[0].email}</p>
                <Button onClick={signOut}>
                  <LogOut />
                  退出登录
                </Button>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  )
}
export function Suggestions({ scope }: { scope: string }) {
  const key = [scope, 'suggestions']
  const client = useQueryClient()
  const list = useQuery({ queryKey: key, queryFn: ({ signal }) => api.suggestions(signal) })
  const refresh = useMutation({
    mutationFn: () => api.refreshSuggestions(localZone(), 'zh-CN'),
    onSuccess: async (data) => {
      await client.cancelQueries({ queryKey: key })
      client.setQueryData(key, data)
    },
  })
  return (
    <div className="overflow-y-auto h-full">
      <div className="mx-auto max-w-3xl p-6 space-y-5">
        <div className="flex justify-between items-center">
          <h1 className="text-xl font-semibold">今日建议</h1>
          <Button variant="outline" disabled={refresh.isPending} onClick={() => refresh.mutate()}>
            {refresh.isPending ? '正在刷新…' : '刷新建议'}
          </Button>
        </div>
        <Notice error={list.error ?? refresh.error} retry={list.refetch} />
        {list.isPending && <p role="status">加载中…</p>}
        {list.data?.groups.length === 0 && <p className="text-muted-foreground">今天暂无建议</p>}
        {!list.error &&
          list.data?.groups.map((g) => (
            <section key={g.source}>
              <h2 className="text-muted-foreground mb-2">{g.source}</h2>
              {g.items.map((i) => (
                <p key={i.id} className="py-3 border-t wrap-anywhere">
                  {i.url && i.url.startsWith('https://') ? (
                    <a href={i.url} rel="noreferrer" target="_blank" className="hover:underline">
                      {i.title}
                    </a>
                  ) : (
                    i.title
                  )}
                </p>
              ))}
            </section>
          ))}
      </div>
    </div>
  )
}
