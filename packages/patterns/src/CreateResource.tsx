import { useTranslation } from 'react-i18next'
import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { api, type Bot } from '@mikka/client'
import { Button, Input, Modal, Picker } from '@mikka/ui'
import { ChevronDown } from 'lucide-react'
import { Notice } from './Notice'
import { environmentsQuery } from './useWorkspaceData'

export type CreateResourceProps = {
  kind: 'bot' | 'environment'
  scope: string
  workspace: string
  close: () => void
  created: (bot?: Bot) => void
  done: (bot?: Bot) => void
}

export function CreateResource({ kind, scope, workspace, close, created, done }: CreateResourceProps) {
  const { t } = useTranslation('shell')
  const [factoryDraft, setFactoryDraft] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [environment, setEnvironment] = useState<string>()
  const [intentKey, setIntentKey] = useState(() => crypto.randomUUID())
  // Own a dedicated QueryObserver on the shared environments cache so tracked props
  // (isFetching / isPending) can never stall behind a parent that only reads data/error.
  const environments = useQuery({
    ...environmentsQuery(scope, workspace),
    enabled: kind === 'bot',
    refetchOnMount: false,
  })
  const { data, error, isError, isFetching, isPending, isSuccess, refetch } = environments
  const isBot = kind === 'bot' && factoryDraft === null
  const title = isBot ? t('New factory') : t('New workspace environment')
  const options = isSuccess ? data.environments : []
  const selected = options.find((e) => e.id === environment)
  const create = useMutation({
    mutationFn: async (environmentId: string | null): Promise<Bot | undefined> => {
      if (environmentId !== null) return api.createBot(workspace, name.trim(), environmentId, intentKey)
      await api.createEnvironment(workspace, name.trim(), intentKey)
    },
    onSuccess: created,
  })
  function resetIntent() {
    setIntentKey(crypto.randomUUID())
    create.reset()
  }
  function switchForm() {
    setFactoryDraft(isBot ? name : null)
    setName(factoryDraft ?? '')
    resetIntent()
  }
  const disabled = create.isPending || (isBot && (isFetching || !selected))
  return (
    <Modal closeLabel={t('Close')} title={title} close={close}>
      <form
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault()
          if (disabled || !name.trim()) return
          if (!isBot) create.mutate(null, { onSuccess: factoryDraft === null ? done : switchForm })
          else if (selected) create.mutate(selected.id, { onSuccess: done })
        }}
      >
        <label className="grid gap-2">
          {t('Name')}
          <Input
            key={title}
            name="name"
            required
            pattern=".*\S.*"
            value={name}
            maxLength={isBot ? 60 : 120}
            disabled={create.isPending}
            onChange={(event) => {
              setName(event.currentTarget.value)
              resetIntent()
            }}
          />
        </label>
        {isBot && (
          <div className="flex items-center justify-between">
            <span>{t('Environment')}</span>
            {isError ? (
              <Notice error={error} retry={refetch} />
            ) : options.length ? (
              <Picker
                label={t('Choose environment')}
                disabled={create.isPending}
                value={selected?.id ?? ''}
                items={options.map((e) => ({ id: e.id, label: e.name }))}
                change={(next) => {
                  setEnvironment(next)
                  resetIntent()
                }}
              >
                <span className="truncate">{selected?.name ?? t('Choose environment')}</span>
                <ChevronDown />
              </Picker>
            ) : isFetching || isPending ? (
              <span>{t('Loading…', { ns: 'common' })}</span>
            ) : (
              <Button variant="outline" disabled={create.isPending} onClick={switchForm}>
                {t('Create environment')}
              </Button>
            )}
          </div>
        )}
        <Notice error={create.error} />
        {factoryDraft !== null && (
          <Button disabled={create.isPending} onClick={switchForm}>
            {t('Cancel', { ns: 'common' })}
          </Button>
        )}
        <Button type="submit" disabled={disabled} variant="primary">
          {t('Create')}
        </Button>
      </form>
    </Modal>
  )
}

export default CreateResource
