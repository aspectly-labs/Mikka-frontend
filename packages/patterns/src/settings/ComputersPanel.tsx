import { useMutationState, useQuery } from '@tanstack/react-query'
import { api } from '@mikka/client'
import { Monitor } from 'lucide-react'
import { Notice } from '../controls'
import { agentLabel, CardList, Row } from './shared'

export function ComputersPanel({ scope }: { scope: string }) {
  const setup = useMutationState({ filters: { mutationKey: ['localDeviceSetup'] } }).at(-1)
  const devices = useQuery({ queryKey: [scope, 'devices'], queryFn: ({ signal }) => api.devices(signal) })
  const deviceAgents = useQuery({
    queryKey: [scope, 'devices', 'agents'],
    queryFn: ({ signal }) => api.deviceAgents(signal),
  })
  return (
    <section className="flex flex-col gap-4">
      {setup?.status === 'error' && <p role="alert">无法连接这台电脑，请检查本地服务。</p>}
      <Notice error={devices.error ?? deviceAgents.error} retry={devices.refetch} />
      {devices.isPending && <p role="status">正在加载设备…</p>}
      {devices.data && !devices.data.length && <p className="text-muted-foreground">暂无本地设备</p>}
      {devices.data && devices.data.length > 0 && (
        <CardList>
          {devices.data.map((d) => {
            const agents = (deviceAgents.data ?? []).filter((a) => a.deviceId === d.id)
            const installed = d.harnesses.filter((h) => h.installed).map((h) => agentLabel(h.harness))
            return (
              <Row
                key={d.id}
                title={
                  <span className="inline-flex items-center gap-2">
                    <Monitor aria-hidden="true" />
                    <span>{d.name}</span>
                  </span>
                }
                meta={
                  '已安装：' +
                  (installed.length ? installed.join(' · ') : '无') +
                  (agents.length ? ' · Agent：' + agents.map((a) => a.name).join('、') : '')
                }
              >
                <span className="rounded-md bg-muted px-2 py-1 text-xs text-foreground">
                  {d.enabled ? '已启用' : '已禁用'}
                </span>
              </Row>
            )
          })}
        </CardList>
      )}
    </section>
  )
}
