import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  api,
  type FactoryWorker,
  type FactoryWorkerCreateInput,
  type WorkerCapabilityRole,
  type WorkerConversationMode,
  type WorkerEffort,
  type WorkerHarness,
  type WorkerPlace,
} from '@mikka/client'
import { Button, Input, Textarea } from '@mikka/ui'
import { Archive } from 'lucide-react'
import { Notice } from '../controls'
import { WORKER_EFFORT_ENTRIES, WORKER_ROLE_ENTRIES, workerHarnessLabel } from '../workerMeta'
import { Field, PickerField, renderConfirmModal, useAction } from './shared'

export type WorkerDraft = {
  name: string
  description: string
  capabilityRole: WorkerCapabilityRole
  conversationMode: WorkerConversationMode
  harness: WorkerHarness
  place: WorkerPlace
  provider: string
  model: string
  effort: 'none' | WorkerEffort
  instructions: string
  enabled: boolean
}

export function applyWorkerDraftPatch(prev: WorkerDraft, patch: Partial<WorkerDraft>): WorkerDraft {
  const next: WorkerDraft = { ...prev, ...patch }
  if (next.capabilityRole === 'reviewer') next.conversationMode = 'isolated'
  if (next.harness === 'eve_factory' && next.place === 'device') next.place = 'cloud'
  if (next.harness === 'claude_code' || next.harness === 'codex') next.provider = ''
  return next
}

export function initialWorkerDraft(worker: FactoryWorker | null): WorkerDraft {
  if (!worker) {
    return {
      name: '',
      description: '',
      capabilityRole: 'implementer',
      conversationMode: 'persistent',
      harness: 'inherit',
      place: 'inherit',
      provider: '',
      model: '',
      effort: 'none',
      instructions: '',
      enabled: true,
    }
  }
  return applyWorkerDraftPatch(
    {
      name: worker.name,
      description: worker.description ?? '',
      capabilityRole: worker.capabilityRole,
      conversationMode: worker.conversationMode,
      harness: worker.routing.harness,
      place: worker.routing.place ?? 'inherit',
      provider: worker.routing.provider ?? '',
      model: worker.routing.model ?? '',
      effort: worker.routing.effort ?? 'none',
      instructions: worker.instructions ?? '',
      enabled: worker.enabled,
    },
    {},
  )
}

export function buildWorkerPayload(draft: WorkerDraft): FactoryWorkerCreateInput {
  const conversationMode: WorkerConversationMode =
    draft.capabilityRole === 'reviewer' ? 'isolated' : draft.conversationMode
  const place: WorkerPlace =
    draft.harness === 'eve_factory' && draft.place === 'device' ? 'cloud' : draft.place
  const nativeCli = draft.harness === 'claude_code' || draft.harness === 'codex'
  const description = draft.description.trim()
  const instructions = draft.instructions.trim()
  return {
    name: draft.name.trim(),
    ...(description ? { description } : {}),
    capabilityRole: draft.capabilityRole,
    conversationMode,
    routing: {
      harness: draft.harness,
      place,
      provider: nativeCli ? null : draft.provider.trim() || null,
      model: draft.model.trim() || null,
      effort: draft.effort === 'none' ? null : draft.effort,
    },
    ...(instructions ? { instructions } : {}),
    enabled: draft.enabled,
  }
}

const HARNESS_IDS: readonly WorkerHarness[] = ['inherit', 'claude_code', 'codex', 'eve_factory']

function WorkerRoutingFields({
  draft,
  onUpdate,
}: {
  draft: WorkerDraft
  onUpdate: (patch: Partial<WorkerDraft>) => void
}) {
  const { t } = useTranslation('factory')
  const isReviewer = draft.capabilityRole === 'reviewer'
  const isEveFactory = draft.harness === 'eve_factory'
  const modeItems: { id: string; label: string; disabled?: boolean }[] = [
    { id: 'isolated', label: t('Isolated') },
    { id: 'persistent', label: t('Persistent'), disabled: isReviewer },
  ]
  const placeItems: { id: string; label: string; disabled?: boolean }[] = [
    { id: 'inherit', label: t('Workspace default') },
    { id: 'cloud', label: t('Cloud') },
    { id: 'device', label: t('Local device'), disabled: isEveFactory },
  ]
  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <PickerField
          label={t('Capability role')}
          value={draft.capabilityRole}
          items={WORKER_ROLE_ENTRIES.map(([id, key]) => ({ id, label: t(key) }))}
          change={(v) => onUpdate({ capabilityRole: v as WorkerCapabilityRole })}
        />
        <PickerField
          label={t('Conversation mode')}
          value={isReviewer ? 'isolated' : draft.conversationMode}
          disabled={isReviewer}
          items={modeItems}
          change={(v) => onUpdate({ conversationMode: v as WorkerConversationMode })}
        />
        <PickerField
          label={t('Harness')}
          value={draft.harness}
          items={HARNESS_IDS.map((id) => ({ id, label: workerHarnessLabel(id, t) }))}
          change={(v) => onUpdate({ harness: v as WorkerHarness })}
        />
        <PickerField
          label={t('Execution place')}
          value={isEveFactory && draft.place === 'device' ? 'cloud' : draft.place}
          items={placeItems}
          change={(v) => onUpdate({ place: v as WorkerPlace })}
        />
        <PickerField
          label={t('Effort')}
          value={draft.effort}
          items={WORKER_EFFORT_ENTRIES.map(([id, key]) => ({ id, label: t(key) }))}
          change={(v) => onUpdate({ effort: v as 'none' | WorkerEffort })}
        />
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
      {isReviewer && (
        <p data-slot="reviewer-isolation-note" className="text-xs text-muted-foreground">
          {t('Isolated for independent review')}
        </p>
      )}
      {isEveFactory && (
        <p data-slot="eve-cloud-only-note" className="text-xs text-muted-foreground">
          {t('Eve Factory') + ' · ' + t('Cloud only')}
        </p>
      )}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {isEveFactory && (
          <Field label={t('Provider')}>
            <Input
              name="workerProvider"
              maxLength={128}
              value={draft.provider}
              onChange={(e) => onUpdate({ provider: e.currentTarget.value })}
            />
          </Field>
        )}
        <Field label={t('Model')}>
          <Input
            name="workerModel"
            maxLength={200}
            value={draft.model}
            onChange={(e) => onUpdate({ model: e.currentTarget.value })}
          />
        </Field>
      </div>
    </div>
  )
}

function BuiltinWorkerSummary({ worker, onDone }: { worker: FactoryWorker; onDone: () => void }) {
  const { t } = useTranslation('factory')
  return (
    <div data-slot="worker-builtin-detail" className="flex flex-col gap-3 rounded-xl border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-4">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-semibold">{worker.name}</h3>
          <span className="rounded-md bg-muted px-2 py-0.5 text-xs text-muted-foreground">
            {t('Builtin') + ' · ' + t('Read-only')}
          </span>
        </div>
        <Button onClick={onDone}>{t('Collapse')}</Button>
      </div>
      {worker.description && <p className="text-sm text-muted-foreground">{worker.description}</p>}
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        {worker.stageIds.map((id) => (
          <span key={id} className="rounded-md bg-muted px-2 py-0.5 font-mono">
            {id}
          </span>
        ))}
      </div>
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

function WorkerIdentityFields({
  draft,
  onUpdate,
}: {
  draft: WorkerDraft
  onUpdate: (patch: Partial<WorkerDraft>) => void
}) {
  const { t } = useTranslation('factory')
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      <Field label={t('Name', { ns: 'shell' })}>
        <Input
          name="workerName"
          required
          maxLength={60}
          value={draft.name}
          onChange={(e) => onUpdate({ name: e.currentTarget.value })}
        />
      </Field>
      <Field label={t('Description')}>
        <Input
          name="workerDescription"
          maxLength={200}
          value={draft.description}
          onChange={(e) => onUpdate({ description: e.currentTarget.value })}
        />
      </Field>
    </div>
  )
}

function CustomWorkerEditor({
  scope,
  workspaceId,
  worker,
  onDone,
}: {
  scope: string
  workspaceId: string
  worker: FactoryWorker | null
  onDone: () => void
}) {
  const { t } = useTranslation('factory')
  const client = useQueryClient()
  const [draft, setDraft] = useState<WorkerDraft>(() => initialWorkerDraft(worker))
  const [intentId, setIntentId] = useState(() => crypto.randomUUID())
  const [confirmArchive, setConfirmArchive] = useState(false)
  const invalidateKeys = [
    [scope, 'factoryWorkers', workspaceId],
    [scope, 'factoryBlueprints', workspaceId],
  ] as const

  const save = useMutation({
    mutationFn: (payload: FactoryWorkerCreateInput) =>
      worker
        ? api.updateFactoryWorker(workspaceId, worker.id, { ...payload, version: worker.version }, intentId)
        : api.createFactoryWorker(workspaceId, payload, intentId),
    onSuccess: async () => {
      await Promise.all(invalidateKeys.map((queryKey) => client.invalidateQueries({ queryKey })))
      setIntentId(crypto.randomUUID())
      onDone()
    },
  })

  const archive = useAction(
    () => 'worker:archive:' + (worker?.id ?? ''),
    (_, key) => api.archiveFactoryWorker(workspaceId, worker!.id, key, worker?.version),
    invalidateKeys,
    () => {
      setConfirmArchive(false)
      onDone()
    },
  )

  const update = (patch: Partial<WorkerDraft>) => {
    setDraft((prev) => applyWorkerDraftPatch(prev, patch))
    setIntentId(crypto.randomUUID())
    save.reset()
  }

  return (
    <form
      data-slot="worker-editor"
      className="flex flex-col gap-4 rounded-xl border bg-card p-4"
      onSubmit={(event) => {
        event.preventDefault()
        if (!draft.name.trim() || save.isPending) return
        save.mutate(buildWorkerPayload(draft))
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-4">
        <h3 className="font-semibold">{worker ? t('Configure') + ' · ' + worker.name : t('New worker')}</h3>
        <Button onClick={onDone}>{t('Collapse')}</Button>
      </div>
      <WorkerIdentityFields draft={draft} onUpdate={update} />
      <WorkerRoutingFields draft={draft} onUpdate={update} />
      <Field label={t('Instructions')}>
        <Textarea
          name="workerInstructions"
          rows={4}
          maxLength={4000}
          value={draft.instructions}
          onChange={(e) => update({ instructions: e.currentTarget.value })}
        />
      </Field>
      <Notice error={save.error ?? archive.error} />
      <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
        <div>
          {worker && (
            <Button variant="outline" disabled={archive.isPending} onClick={() => setConfirmArchive(true)}>
              <Archive aria-hidden="true" />
              {t('Archive worker')}
            </Button>
          )}
        </div>
        <Button type="submit" variant="primary" disabled={save.isPending}>
          {save.isPending ? t('Saving…') : t('Save')}
        </Button>
      </div>
      {confirmArchive &&
        worker &&
        renderConfirmModal(
          t('Archive worker') + ' · ' + worker.name,
          t('Archived workers no longer accept new stages.'),
          t('Archive', { ns: 'shell' }),
          archive.error,
          archive.isPending,
          () => setConfirmArchive(false),
          () => archive.mutate(undefined),
        )}
    </form>
  )
}

export function WorkerEditorPanel(props: {
  scope: string
  workspaceId: string
  worker: FactoryWorker | null
  onDone: () => void
}) {
  if (props.worker?.kind === 'builtin')
    return <BuiltinWorkerSummary worker={props.worker} onDone={props.onDone} />
  return (
    <CustomWorkerEditor
      scope={props.scope}
      workspaceId={props.workspaceId}
      worker={props.worker}
      onDone={props.onDone}
    />
  )
}
