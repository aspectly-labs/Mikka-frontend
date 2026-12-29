import { useTranslation } from 'react-i18next'
import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { api, type Bot, type Environment } from '@mikka/client'
import { Button, Input, Modal, Picker, Textarea } from '@mikka/ui'
import { ChevronDown } from 'lucide-react'
import { Notice } from './controls'
import { executionAgents } from './ProviderMark'

function CreateAutomationFields(props: {
  agent: string
  env: string
  time: string
  timezone: string
  environments: Environment[]
  disabled: boolean
  onAgent: (next: string) => void
  onEnv: (next: string) => void
  onTime: (next: string) => void
}) {
  const { t } = useTranslation('planning')
  const defaultEnv = t('Default environment', { ns: 'threads' })
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Picker
          label={t('Execution agent', { ns: 'threads' })}
          disabled={props.disabled}
          value={props.agent}
          items={executionAgents}
          change={props.onAgent}
        >
          {executionAgents.find((a) => a.id === props.agent)?.label}
          <ChevronDown aria-hidden="true" />
        </Picker>
        <Picker
          label={t('Environment', { ns: 'shell' })}
          value={props.env}
          disabled={props.disabled}
          items={[
            { id: 'default', label: defaultEnv },
            ...props.environments.map((e) => ({ id: e.id, label: e.name })),
          ]}
          change={props.onEnv}
        >
          <span className="truncate">
            {props.environments.find((e) => e.id === props.env)?.name ?? defaultEnv}
          </span>
          <ChevronDown aria-hidden="true" />
        </Picker>
      </div>
      <label className="grid gap-1.5">
        {t('Daily schedule time · {{zone}}', { zone: props.timezone })}
        <Input
          type="time"
          value={props.time}
          disabled={props.disabled}
          onChange={(e) => props.onTime(e.currentTarget.value)}
        />
      </label>
      <p className="text-xs text-muted-foreground">
        {props.time ? t('Starts a new thread daily') : t('Manual, starts a new thread each time')}
      </p>
    </>
  )
}

export function CreateAutomationModal({
  scope,
  workspace,
  bots,
  environments,
  close,
}: {
  scope: string
  workspace: string
  bots: Bot[]
  environments: Environment[]
  close: () => void
}) {
  const { t } = useTranslation('planning')
  const client = useQueryClient()
  const [title, setTitle] = useState('')
  const [prompt, setPrompt] = useState('')
  const [bot, setBot] = useState('none')
  const [env, setEnv] = useState('default')
  const [agent, setAgent] = useState('codex')
  const [time, setTime] = useState('')
  const [requestId, reset] = useState(() => crypto.randomUUID())
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const create = useMutation({
    mutationFn: () =>
      api.createSchedule(workspace, requestId, {
        title: title.trim(),
        prompt: prompt.trim(),
        botId: bot === 'none' ? null : bot,
        agent: agent === 'codex' ? 'codex' : 'claude_code',
        environmentId: env === 'default' ? undefined : env,
        time,
        timezone,
      }),
    onSuccess: () => client.invalidateQueries({ queryKey: [scope, 'schedules'] }),
  })
  const edit = (value: string, set: (v: string) => void) => {
    set(value)
    reset(crypto.randomUUID())
    create.reset()
  }
  const defaultBot = t('Default bot')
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
          if (!create.isPending && title.trim() && prompt.trim())
            create.mutate(undefined, { onSuccess: close })
        }}
      >
        <label className="grid gap-1.5">
          {t('Title', { ns: 'threads' })}
          <Input
            value={title}
            disabled={create.isPending}
            required
            maxLength={200}
            onChange={(e) => edit(e.currentTarget.value, setTitle)}
          />
        </label>
        <label className="grid gap-1.5">
          {t('Instructions')}
          <Textarea
            rows={3}
            value={prompt}
            disabled={create.isPending}
            required
            maxLength={8000}
            onChange={(e) => edit(e.currentTarget.value, setPrompt)}
          />
        </label>
        <div className="flex items-center justify-between gap-3">
          {t('Assign to bot', { ns: 'threads' })}
          <Picker
            label={t('Assign to bot', { ns: 'threads' })}
            disabled={create.isPending}
            value={bot}
            items={[{ id: 'none', label: defaultBot }, ...bots.map((b) => ({ id: b.id, label: b.name }))]}
            change={(id) => edit(id, setBot)}
          >
            <span className="truncate">{bots.find((b) => b.id === bot)?.name ?? defaultBot}</span>
            <ChevronDown aria-hidden="true" />
          </Picker>
        </div>
        <CreateAutomationFields
          agent={agent}
          env={env}
          time={time}
          timezone={timezone}
          environments={environments}
          disabled={create.isPending}
          onAgent={(v) => edit(v, setAgent)}
          onEnv={(v) => edit(v, setEnv)}
          onTime={(v) => edit(v, setTime)}
        />
        <Notice error={create.error} />
        <Button
          variant="primary"
          type="submit"
          disabled={create.isPending || !title.trim() || !prompt.trim()}
        >
          {create.isPending ? t('Creating…', { ns: 'threads' }) : t('Create', { ns: 'threads' })}
        </Button>
      </form>
    </Modal>
  )
}
