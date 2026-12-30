import { useTranslation } from 'react-i18next'
import { useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { workspaceRoute } from './workspaceRoutes'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { api, type Bot, type Environment } from '@mikka/client'
import { Button, Input, Modal, Textarea } from '@mikka/ui'
import { Notice, localZone } from './controls'
import { Field, PickerField } from './settings/shared'

// Keep the selected Bot and its environment together, including across a live list refresh.
export function automationTarget(
  bots: Bot[],
  environments: Environment[],
  selected?: Bot,
  override?: string,
) {
  const bot =
    selected &&
    bots.find((b) => b.id === selected.id && (b.environmentId ?? null) === (selected.environmentId ?? null))
  const environmentId = bot?.environmentId ?? override
  const available = !environmentId || environments.some((e) => e.id === environmentId)
  return { bot, environmentId, available }
}

type Props = {
  scope: string
  workspace: string
  factory?: Bot
  bots: Bot[]
  environments: Environment[]
  close: () => void
}

function initialDraft(factory?: Bot) {
  return {
    requestId: crypto.randomUUID(),
    selected: factory,
    env: 'default',
    title: '',
    prompt: '',
    time: '',
  }
}

export function CreateAutomationModal(props: Props) {
  const { scope, workspace, factory, bots, environments, close } = props
  const { t } = useTranslation('planning')
  const client = useQueryClient()
  const navigate = useNavigate()
  const [draft, setDraft] = useState(() => initialDraft(factory))
  const { title, prompt, selected, env, time } = draft
  const { bot, environmentId, available } = automationTarget(
    bots,
    environments,
    selected,
    env === 'default' ? undefined : env,
  )
  const timezone = localZone()
  const create = useMutation({
    networkMode: 'always',
    mutationFn: (botId: string) =>
      api.createSchedule(workspace, draft.requestId, {
        title: title.trim(),
        prompt: prompt.trim(),
        botId,
        environmentId,
        time,
        timezone,
      }),
    onSuccess: () => client.invalidateQueries({ queryKey: [scope, 'schedules'] }),
  })
  const edit = (patch: Partial<typeof draft>) => {
    setDraft({ ...draft, ...patch, requestId: crypto.randomUUID() })
    create.reset()
  }
  const busy = create.isPending
  const ready = !!bot && available && !busy && !!title.trim() && !!prompt.trim()
  return (
    <Modal
      title={t('New automation', { ns: 'threads' })}
      closeLabel={t('Close', { ns: 'shell' })}
      close={close}
    >
      <form
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault()
          if (ready)
            create.mutate(bot.id, {
              onSuccess: () => {
                close()
                if (factory && factory.id !== bot.id)
                  void navigate({ to: '/', search: workspaceRoute('automations', bot.id) })
              },
            })
        }}
      >
        <Field label={t('Title', { ns: 'threads' })}>
          <Input
            value={title}
            disabled={busy}
            required
            maxLength={200}
            onChange={(e) => edit({ title: e.currentTarget.value })}
          />
        </Field>
        <Field label={t('Instructions')}>
          <Textarea
            rows={3}
            value={prompt}
            disabled={busy}
            required
            maxLength={8000}
            onChange={(e) => edit({ prompt: e.currentTarget.value })}
          />
        </Field>
        <PickerField
          label={t('Assign to bot', { ns: 'threads' })}
          disabled={busy || !bots.length}
          value={bot?.id ?? ''}
          placeholder={t('Choose factory', { ns: 'threads' })}
          items={bots.map((b) => ({ id: b.id, label: b.name }))}
          change={(id) => edit({ selected: bots.find((b) => b.id === id), env: 'default' })}
        />
        {selected && !bot && (
          <p role="alert">
            {t('This draft’s factory changed. Choose a factory to continue.', { ns: 'threads' })}
          </p>
        )}
        <PickerField
          label={t('Environment', { ns: 'shell' })}
          value={environmentId ?? 'default'}
          disabled={busy || !bot || !!bot.environmentId}
          placeholder={t('Environment unavailable', { ns: 'threads' })}
          items={[
            { id: 'default', label: t('Default environment', { ns: 'threads' }) },
            ...environments.map((e) => ({ id: e.id, label: e.name })),
          ]}
          change={(env) => edit({ env })}
        />
        <Field label={t('Daily schedule time · {{zone}}', { zone: timezone })}>
          <Input
            type="time"
            value={time}
            disabled={busy}
            onChange={(e) => edit({ time: e.currentTarget.value })}
          />
        </Field>
        <p className="text-xs text-muted-foreground">
          {time ? t('Starts a new thread daily') : t('Manual, starts a new thread each time')}
        </p>
        <Notice error={create.error} />
        <Button variant="primary" type="submit" disabled={!ready}>
          {busy ? t('Creating…', { ns: 'threads' }) : t('Create', { ns: 'threads' })}
        </Button>
      </form>
    </Modal>
  )
}
