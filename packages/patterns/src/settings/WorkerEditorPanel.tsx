import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  api,
  ApiError,
  type FactoryWorker,
  type FactoryWorkerCreateInput,
  type WorkerMarkInput,
} from '@mikka/client'
import { Button, Input, Textarea } from '@mikka/ui'
import { Archive } from 'lucide-react'
import { ConfirmActionModal, Notice } from '../controls'
import { WorkerMark } from '../WorkerMark'
import { workerRoleLabel } from '../workerMeta'
import { dispatchRoles } from '../WorkerSetup'
import { StageWorkerSettings } from './StageWorkerSettings'
import { WorkerSkills } from './WorkerSkills'
import { WorkerMarkFields } from './WorkerMarkFields'
import { editableRoute, useWorkerRouting, type OpenSettings, type RoutingDraft } from './WorkerRoutingFields'
import { Field, PickerField, useAction } from './shared'

export type WorkerDraft = {
  role?: FactoryWorkerCreateInput['capabilityRole']
  name: string
  description: string
  instructions: string
  enabled: boolean
  conversationMode?: FactoryWorker['conversationMode']
  mark?: WorkerMarkInput
  routing?: RoutingDraft
  skills?: string[]
}

export function initialWorkerDraft(worker: FactoryWorker | null): WorkerDraft {
  return {
    name: worker?.name ?? '',
    description: worker?.description ?? '',
    instructions: worker?.instructions ?? '',
    enabled: worker?.enabled ?? true,
    ...(worker?.conversationMode === 'persistent' ? { conversationMode: 'persistent' as const } : {}),
    ...(worker?.skills?.length ? { skills: [...worker.skills] } : {}),
    ...(worker?.icon || worker?.color ? { mark: { icon: worker.icon, color: worker.color } } : {}),
  }
}

export function buildWorkerPayload(draft: WorkerDraft) {
  const description = draft.description.trim()
  const instructions = draft.instructions.trim()
  return {
    name: draft.name.trim(),
    ...(description ? { description } : {}),
    ...(instructions ? { instructions } : {}),
    ...(draft.skills !== undefined ? { skills: draft.skills } : {}),
    enabled: draft.enabled,
    ...(draft.conversationMode ? { conversationMode: draft.conversationMode } : {}),
    ...(draft.mark ? { mark: draft.mark } : {}),
  }
}

function BuiltinWorkerSummary({
  worker,
  onDone,
  onSaved,
  openSettings,
  workspaceId,
  scope,
}: {
  worker: FactoryWorker
  onDone: () => void
  onSaved: () => void
  openSettings: OpenSettings
  workspaceId: string
  scope: string
}) {
  const { t } = useTranslation('factory')
  return (
    <div data-slot="worker-builtin-detail" className="flex flex-col gap-3 rounded-xl border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-4">
        <div className="flex flex-wrap items-center gap-2">
          <WorkerMark worker={worker} size="md" />
          <h3 className="font-semibold">{worker.name}</h3>
          <span className="rounded-md bg-muted px-2 py-0.5 text-xs text-muted-foreground">
            {worker.capabilityRole === 'classifier' ? t('Builtin') + ' · ' + t('Read-only') : t('Builtin')}
          </span>
        </div>
        <Button onClick={onDone}>{t('Collapse')}</Button>
      </div>
      {worker.description && <p className="text-sm text-muted-foreground">{worker.description}</p>}
      {worker.capabilityRole === 'classifier' ? (
        <p className="text-xs text-muted-foreground">
          {t('Mikka answers and clarifies requests before assigning work.')}
        </p>
      ) : (
        <StageWorkerSettings
          scope={scope}
          workspaceId={workspaceId}
          worker={worker}
          onSaved={onSaved}
          openSettings={openSettings}
        />
      )}
      {worker.capabilityRole === 'reviewer' && (
        <p data-slot="reviewer-isolation-note" className="text-xs text-muted-foreground">
          {t('Isolated for independent review')}
        </p>
      )}
      {worker.instructions && (
        <pre className="overflow-x-auto whitespace-pre-wrap rounded-lg bg-muted p-3 text-xs text-foreground">
          {worker.instructions}
        </pre>
      )}
    </div>
  )
}

function WorkerFormFields({
  worker,
  draft,
  onUpdate,
}: {
  worker: FactoryWorker | null
  draft: WorkerDraft
  onUpdate: (patch: Partial<WorkerDraft>) => void
}) {
  const { t } = useTranslation('factory')
  return (
    <>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label={t('Name', { ns: 'shell' })}>
          <Input
            name="workerName"
            required
            pattern=".*\S.*"
            maxLength={80}
            value={draft.name}
            onChange={(e) => onUpdate({ name: e.currentTarget.value })}
          />
        </Field>
        <Field label={t('Description')}>
          <Input
            name="workerDescription"
            maxLength={600}
            value={draft.description}
            onChange={(e) => onUpdate({ description: e.currentTarget.value })}
          />
        </Field>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {worker ? (
          <div className="flex items-center justify-between gap-2 text-xs font-medium">
            {t('Role')}
            <span className="text-muted-foreground">{workerRoleLabel(worker.capabilityRole, t)}</span>
          </div>
        ) : (
          <PickerField
            label={t('Role')}
            value={draft.role ?? 'implementer'}
            items={dispatchRoles.map(({ role }) => ({
              id: role,
              label: workerRoleLabel(role, t),
              icon: <WorkerMark role={role} />,
            }))}
            change={(value) => onUpdate({ role: value as WorkerDraft['role'] })}
          />
        )}
        <PickerField
          label={t('Status')}
          value={draft.enabled ? 'enabled' : 'disabled'}
          items={[
            { id: 'enabled', label: t('Enabled') },
            { id: 'disabled', label: t('Disabled', { ns: 'personal' }) },
          ]}
          change={(v) => onUpdate({ enabled: v === 'enabled' })}
        />
      </div>
      <PickerField
        label={t('Context')}
        value={draft.conversationMode ?? 'isolated'}
        items={[
          { id: 'isolated', label: t('Isolated') },
          { id: 'persistent', label: t('Persistent') },
        ]}
        change={(value) => onUpdate({ conversationMode: value as WorkerDraft['conversationMode'] })}
      />
      <WorkerMarkFields mark={draft.mark} onChange={(mark) => onUpdate({ mark })} />
      <Field label={t('Instructions')}>
        <Textarea
          name="workerInstructions"
          rows={4}
          maxLength={24000}
          value={draft.instructions}
          onChange={(e) => onUpdate({ instructions: e.currentTarget.value })}
        />
      </Field>
    </>
  )
}

type WorkerEditorProps = {
  stale?: boolean
  scope: string
  workspaceId: string
  worker: FactoryWorker | null
  onDone: () => void
  onSaved?: () => void
  openSettings: OpenSettings
}

function saveCustomWorker(
  workspaceId: string,
  worker: FactoryWorker | null,
  draft: WorkerDraft,
  routing: FactoryWorkerCreateInput['routing'],
  intentId: string,
) {
  const payload = buildWorkerPayload(draft)
  if (!worker) {
    return api.createFactoryWorker(
      workspaceId,
      { ...payload, capabilityRole: draft.role ?? 'implementer', routing },
      intentId,
    )
  }
  const patch = {
    description: '',
    instructions: '',
    ...payload,
    ...(draft.routing ? { routing } : {}),
    version: worker.version,
  }
  return api.updateFactoryWorker(workspaceId, worker.id, patch, intentId)
}

function CustomWorkerEditor({
  scope,
  workspaceId,
  worker: currentWorker,
  onDone,
  stale,
  openSettings,
}: WorkerEditorProps) {
  const { t } = useTranslation('factory')
  const client = useQueryClient()
  // Never adopt a newer version under an unsaved draft; let 409 conflict protection guard concurrent edits.
  const worker = useRef(currentWorker).current
  const [draft, setDraft] = useState<WorkerDraft>(() => initialWorkerDraft(worker))
  const [intentId, setIntentId] = useState(() => crypto.randomUUID())
  const [confirmArchive, setConfirmArchive] = useState(false)
  if (stale && confirmArchive) setConfirmArchive(false)
  const invalidateKeys = [
    [scope, 'factoryWorkers', workspaceId],
    [scope, 'agentProfiles'],
    [scope, 'factoryBlueprints', workspaceId],
  ] as const

  const save = useMutation({
    mutationFn: (routing: FactoryWorkerCreateInput['routing']) =>
      saveCustomWorker(workspaceId, worker, draft, routing, intentId),
    onSuccess: () => Promise.all(invalidateKeys.map((queryKey) => client.invalidateQueries({ queryKey }))),
    onError: (error) => {
      if (error instanceof ApiError && error.status === 409) {
        void client.invalidateQueries({ queryKey: [scope, 'factoryWorkers', workspaceId] })
      }
    },
  })

  const archive = useAction(
    () => 'worker:archive:' + (worker?.id ?? ''),
    (_, key) => api.archiveFactoryWorker(workspaceId, worker!.id, key, worker?.version),
    invalidateKeys,
  )

  const update = (patch: Partial<WorkerDraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }))
    setIntentId(crypto.randomUUID())
    save.reset()
  }
  const routing = useWorkerRouting(
    scope,
    workspaceId,
    draft.routing ?? editableRoute(worker?.routing),
    save.error,
    (next) => update({ routing: next }),
    openSettings,
  )
  const busy = save.isPending || archive.isPending

  return (
    <>
      <form
        data-slot="worker-editor"
        className="flex flex-col gap-4 rounded-xl border bg-card p-4"
        onSubmit={(event) => {
          event.preventDefault()
          if (!routing.assignment || !draft.name.trim() || busy) return
          save.mutate(routing.assignment, { onSuccess: onDone })
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-4">
          <h3 className="font-semibold">{worker ? t('Configure') + ' · ' + worker.name : t('New worker')}</h3>
          <Button onClick={onDone}>{t('Collapse')}</Button>
        </div>
        <div inert={busy} className="flex min-w-0 flex-col gap-4">
          <WorkerFormFields worker={worker} draft={draft} onUpdate={update} />
          {routing.fields}
          <WorkerSkills
            scope={scope}
            workspaceId={workspaceId}
            selected={draft.skills ?? []}
            change={(skills) => update({ skills })}
          />
        </div>
        <Notice error={save.error} />
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
          <div>
            {worker && (
              <Button variant="outline" disabled={busy} onClick={() => setConfirmArchive(true)}>
                <Archive aria-hidden="true" />
                {t('Archive worker')}
              </Button>
            )}
          </div>
          <Button type="submit" variant="primary" disabled={!routing.assignment || busy}>
            {save.isPending ? t('Saving…') : t('Save')}
          </Button>
        </div>
      </form>
      {confirmArchive && worker && (
        <ConfirmActionModal
          slot="worker-archive-confirm"
          title={t('Archive worker') + ' · ' + worker.name}
          description={t('Archived workers no longer accept new stages.')}
          confirmLabel={t('Archive', { ns: 'shell' })}
          pendingLabel={t('Saving…')}
          isPending={archive.isPending}
          banner={<Notice error={archive.error} />}
          onCancel={() => {
            archive.reset()
            setConfirmArchive(false)
          }}
          onConfirm={() => archive.mutate(undefined, { onSuccess: onDone })}
        />
      )}
    </>
  )
}

export function WorkerEditorPanel(props: WorkerEditorProps) {
  if (props.worker?.kind === 'builtin')
    return (
      <BuiltinWorkerSummary
        scope={props.scope}
        workspaceId={props.workspaceId}
        onDone={props.onDone}
        onSaved={props.onSaved ?? props.onDone}
        openSettings={props.openSettings}
        worker={props.worker}
      />
    )
  return (
    <CustomWorkerEditor
      stale={props.stale}
      scope={props.scope}
      workspaceId={props.workspaceId}
      worker={props.worker}
      onDone={props.onDone}
      openSettings={props.openSettings}
    />
  )
}
