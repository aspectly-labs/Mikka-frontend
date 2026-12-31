import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Modal } from '@mikka/ui'
import { useMutationState, useQuery } from '@tanstack/react-query'
import { api } from '@mikka/client'
import { Monitor } from 'lucide-react'
import { Notice } from '../controls'
import { HarnessLabel } from '../ProviderMark'
import { CardList, CopyButton, Row } from './shared'

const STEP_KEYS = [
  'Install Mikka',
  'Sign in, open the link, and verify code before approving',
  'Start daemon and keep terminal open',
] as const

export function ComputersPanel({ scope }: { scope: string }) {
  const { t } = useTranslation('settings')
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
          {t('Add device')}
        </Button>
      </div>
      {adding && (
        <Modal
          title={t('Add device')}
          description={t('Install Node.js 22+ and Git, then run:')}
          closeLabel={t('Close', { ns: 'shell' })}
          close={() => setAdding(false)}
        >
          <Notice error={commands.error} retry={commands.refetch} />
          {commands.isPending && <p role="status">{t('Loading setup commands…')}</p>}
          {commands.isSuccess &&
            commands.data.map((command, index) => (
              <div key={command} className="grid gap-2">
                {STEP_KEYS[index] && <p>{t(STEP_KEYS[index])}</p>}
                <code className="break-all">{command}</code>
                <CopyButton text={command} label={t('Copy command')} />
              </div>
            ))}
          <Button variant="primary" onClick={() => setAdding(false)}>
            {t('Done')}
          </Button>
        </Modal>
      )}
      {setup?.status === 'error' && <p role="alert">{t('Cannot connect. Check the local daemon.')}</p>}
      <Notice error={devices.error ?? deviceAgents.error} retry={devices.refetch} />
      {devices.isPending && <p role="status">{t('Loading devices…')}</p>}
      {devices.data && !devices.data.length && (
        <p className="text-muted-foreground">{t('No local devices')}</p>
      )}
      {devices.data && devices.data.length > 0 && (
        <CardList>
          {devices.data.map((d) => {
            const agents = (deviceAgents.data ?? []).filter((a) => a.deviceId === d.id)
            const installed = d.harnesses.filter((h) => h.installed)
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
                  <span className="flex flex-wrap items-center gap-1.5">
                    {installed.length ? t('Installed') : t('Installed: {{list}}', { list: t('None') })}
                    {installed.map(({ harness }) => (
                      <HarnessLabel key={harness} harness={harness} />
                    ))}
                    {!!agents.length &&
                      ' · ' + t('Agents: {{list}}', { list: agents.map((a) => a.name).join(t(', ')) })}
                  </span>
                }
              >
                <span
                  data-slot="device-status"
                  className="inline-flex items-center gap-1.5 rounded-md bg-muted px-2 py-1 text-xs text-foreground"
                >
                  {d.enabled && d.online === true && (
                    <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-status-success" />
                  )}
                  {(!d.enabled || d.online === false) && (
                    <span
                      aria-hidden="true"
                      className="size-1.5 shrink-0 rounded-full bg-muted-foreground/50"
                    />
                  )}
                  {!d.enabled
                    ? t('Disabled', { ns: 'personal' })
                    : d.online === true
                      ? t('Online', { ns: 'inspector' })
                      : d.online === false
                        ? t('Offline', { ns: 'inspector' })
                        : t('Enabled')}
                </span>
              </Row>
            )
          })}
        </CardList>
      )}
    </section>
  )
}
