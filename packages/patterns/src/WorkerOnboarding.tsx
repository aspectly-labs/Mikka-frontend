import { useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { ArrowLeft, Check, ChevronDown, LogOut } from 'lucide-react'
import { type Account, type Connection, type FactoryWorker } from '@mikka/client'
import { Button, DropdownMenu } from '@mikka/ui'
import { Logo, Notice } from './controls'
import { workspaceChoices } from './FactoryIconRail'
import { useWorkspaceLiveSync } from './liveInvalidation'
import { useWorkspaceSession } from './useWorkspaceController'
import { LogoutForm } from './WorkspaceHeader'
import { roles, workerSetupFailure, type workerSetupStatus } from './WorkerSetup'
import { WorkerMark } from './WorkerMark'
import { workerRoleLabel } from './workerMeta'
import { ComputersPanel } from './settings/ComputersPanel'
import { ModelsPanel } from './settings/ModelsPanel'
import { StageWorkerSettings } from './settings/StageWorkerSettings'
import type { OpenSettings } from './settings/WorkerRoutingFields'

type Props = {
  scope: string
  account: Account
  workers: FactoryWorker[]
  status: ReturnType<typeof workerSetupStatus>
  error: unknown
  incomplete: boolean
  retry: () => void
}

function SetupHeader({ account }: Pick<Props, 'account'>) {
  const { t } = useTranslation('shell')
  const logoutForm = useRef<HTMLFormElement>(null)
  const session = useWorkspaceSession(useQueryClient(), { logoutForm })
  return (
    <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 p-4">
      <span className="flex items-center gap-2 font-semibold">
        <Logo />
        Mikka
      </span>
      <DropdownMenu
        label={t('Switch workspace')}
        variant="outline"
        align="end"
        disabled={session.isPending}
        items={[
          ...workspaceChoices(account, session),
          { kind: 'separator', id: 'sep' },
          {
            id: 'logout',
            icon: <LogOut />,
            label: t('Sign out', { ns: 'personal' }),
            action: () => session.mutate(undefined),
          },
        ]}
      >
        <span className="max-w-44 truncate">{account.workspace.name}</span>
        <ChevronDown aria-hidden="true" />
      </DropdownMenu>
      <LogoutForm form={logoutForm} />
      <Notice error={session.error} />
    </header>
  )
}

function ConnectMachine({ openSettings }: { openSettings: OpenSettings }) {
  const { t } = useTranslation('factory')
  return (
    <div className="flex flex-col gap-4 border-t pt-4">
      <p role="status" className="text-sm">
        {t('Connect a device with Codex, Claude Code or Cursor.')}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" onClick={() => openSettings('computers')}>
          {t('Connect device')}
        </Button>
        <Button variant="outline" onClick={() => openSettings('models')}>
          {t('Open model settings', { ns: 'threads' })}
        </Button>
      </div>
    </div>
  )
}

function RoleSetup({
  scope,
  account,
  status,
  workers,
  openSettings,
}: Pick<Props, 'scope' | 'account' | 'workers' | 'status'> & { openSettings: OpenSettings }) {
  const { t } = useTranslation('factory')
  const [editing, setEditing] = useState<string>()
  const { pending, reviewConflict } = status
  const next = pending[0] ?? reviewConflict
  const implementer = workers.find((w) => w.kind === 'builtin' && w.id === 'implementer')
  const current = editing ?? next?.id
  const previous = roles[roles.findIndex(({ id }) => id === current) - 1]?.id
  const worker = workers.find((w) => w.kind === 'builtin' && w.id === current)
  const workspaceId = account.workspace.id
  const title = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    title.current?.focus()
  }, [worker?.id])
  const left = pending.length + Number(Boolean(reviewConflict))
  return (
    <section data-slot="worker-setup" className="flex flex-col gap-5">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">{t('Set up workers')}</h1>
        <span role="status" className="text-sm tabular-nums text-muted-foreground">
          {roles.length - left}/{roles.length}
        </span>
      </div>
      <ol className="flex gap-3">
        {roles.map(({ id, role }) => {
          const done = !pending.some((w) => w.id === id) && id !== reviewConflict?.id
          return (
            <li
              key={id}
              data-current={worker?.id === id || undefined}
              aria-current={worker?.id === id ? 'step' : undefined}
              className="flex flex-1 items-center gap-1 border-t-2 border-border pt-2 text-xs font-medium text-muted-foreground data-current:border-foreground data-current:text-foreground"
            >
              {done ? <Check aria-hidden="true" /> : <WorkerMark role={role} />}
              {workerRoleLabel(role, t)}
            </li>
          )
        })}
      </ol>
      {worker && (
        <div data-slot="worker-builtin-detail" className="flex flex-col gap-3">
          <h2 ref={title} tabIndex={-1} className="sr-only">
            {worker.name}
          </h2>
          {reviewConflict && (
            <p role="alert" className="text-sm text-status-attention">
              {workerSetupFailure('executionReviewDeviceMismatch')}
            </p>
          )}
          <p className="text-sm text-muted-foreground">
            {t(
              worker.id === 'planner'
                ? 'Plan the work before implementation.'
                : worker.id === 'implementer'
                  ? 'Make and verify changes.'
                  : 'Isolated for independent review',
            )}
          </p>
          <StageWorkerSettings
            key={worker.id}
            scope={scope}
            workspaceId={workspaceId}
            worker={worker}
            onSaved={() => setEditing(undefined)}
            openSettings={openSettings}
            setup={{
              saveLabel: left === 1 && !editing ? t('Save and enter workspace') : t('Save and continue'),
              noMachine: <ConnectMachine openSettings={openSettings} />,
              previous: (
                <>
                  {previous && (
                    <Button onClick={() => setEditing(previous)}>
                      <ArrowLeft />
                      {t(previous === 'planner' ? 'Change planner' : 'Change implementer')}
                    </Button>
                  )}
                  {editing && (
                    <Button onClick={() => setEditing(undefined)}>
                      {t(next?.id === 'implementer' ? 'Back to implementer' : 'Back to reviewer')}
                    </Button>
                  )}
                </>
              ),
              reviewAfter: worker.id === 'reviewer' ? implementer?.routing : undefined,
            }}
          />
        </div>
      )}
    </section>
  )
}

export default function WorkerOnboarding(props: Props) {
  const { t } = useTranslation('factory')
  const { account, scope, error, incomplete, retry } = props
  const [panel, setPanel] = useState<Parameters<OpenSettings>[0]>()
  const [connection, connect] = useState<Connection>('connecting')
  const client = useQueryClient()
  useWorkspaceLiveSync(scope, account, client, connect)
  function back() {
    void client.invalidateQueries({ queryKey: [scope, 'devices'] })
    void client.invalidateQueries({ queryKey: [scope, 'modelOrder'] })
    setPanel(undefined)
  }
  return (
    <div className="flex h-dvh flex-col overflow-y-auto bg-background text-foreground">
      <SetupHeader account={account} />
      <main className="m-auto w-full max-w-3xl px-5 py-8">
        {error ? (
          <Notice error={error} retry={retry} />
        ) : incomplete ? (
          <div role="alert" className="flex items-center justify-between gap-3">
            {t('Required workers are missing.')}
            <Button onClick={retry}>{t('Retry', { ns: 'common' })}</Button>
          </div>
        ) : (
          <>
            <div hidden={!!panel} className="mx-auto max-w-lg">
              <RoleSetup
                scope={scope}
                account={account}
                workers={props.workers}
                status={props.status}
                openSettings={setPanel}
              />
            </div>
            {panel && (
              <div className="flex flex-col gap-5">
                <div>
                  <Button variant="outline" onClick={back}>
                    <ArrowLeft />
                    {t('Back to worker setup')}
                  </Button>
                </div>
                {panel === 'computers' ? (
                  <ComputersPanel scope={scope} />
                ) : (
                  <>
                    <h1 className="text-2xl font-semibold">
                      {t('Models and subscriptions', { ns: 'personal' })}
                    </h1>
                    <ModelsPanel scope={scope} workspaceId={account.workspace.id} />
                  </>
                )}
              </div>
            )}
            {connection === 'offline' && (
              <p role="status" className="text-sm text-muted-foreground">
                {t('Connection lost. Reconnecting…', { ns: 'shell' })}
              </p>
            )}
          </>
        )}
      </main>
    </div>
  )
}
