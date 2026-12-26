import { useState } from 'react'
import { Button, Modal } from '@mikka/ui'
import { useMutationState, useQuery } from '@tanstack/react-query'
import { api } from '@mikka/client'
import { Monitor } from 'lucide-react'
import { Notice } from '../controls'
import { agentLabel, CardList, CopyButton, Row } from './shared'

const steps = [
  '安装 Mikka',
  '登录并打开终端提供的链接，核对账号、设备和验证码后再允许连接',
  '启动服务并保持终端开启',
]

export function ComputersPanel({ scope }: { scope: string }) {
  const [adding, setAdding] = useState(false)
  const commands = useQuery({
    queryKey: [scope, 'daemonCommands'],
    queryFn: ({ signal }) => api.daemonCommands(signal),
    enabled: adding,
    gcTime: 0,
  })
  const setup = useMutationState({ filters: { mutationKey: ['localDeviceSetup'] } }).at(-1)
  const devices = useQuery({ queryKey: [scope, 'devices'], queryFn: ({ signal }) => api.devices(signal) })
  const deviceAgents = useQuery({
    queryKey: [scope, 'devices', 'agents'],
    queryFn: ({ signal }) => api.deviceAgents(signal),
  })
  return (
    <section className="flex flex-col gap-4">
      <div>
        <Button variant="outline" onClick={() => setAdding(true)}>
          添加设备
        </Button>
      </div>
      {adding && (
        <Modal
          title="添加设备"
          description="在要连接的电脑上安装 Node.js 22 或更高版本和 Git，然后在终端依次执行以下命令。"
          close={() => setAdding(false)}
        >
          <Notice error={commands.error} retry={commands.refetch} />
          {commands.isPending && <p role="status">正在读取安装配置…</p>}
          {commands.isSuccess &&
            commands.data.map((command, index) => (
              <div key={command} className="grid gap-2">
                <p>{steps[index]}</p>
                <code className="break-all">{command}</code>
                <CopyButton text={command} label="复制命令" />
              </div>
            ))}
          <Button variant="primary" onClick={() => setAdding(false)}>
            完成
          </Button>
        </Modal>
      )}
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
