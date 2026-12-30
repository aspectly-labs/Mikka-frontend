import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { api, type Account, type Bot } from '@mikka/client'
import { Button, Input, Modal, Switch } from '@mikka/ui'
import { Notice, useIntentKey } from './controls'

export default function RenameFactory({
  scope,
  workspace,
  factory,
  close,
}: {
  scope: string
  workspace: Account['workspace']
  factory: Bot
  close: () => void
}) {
  const { t } = useTranslation('shell')
  const client = useQueryClient()
  const intent = useIntentKey()
  const [inherit, setInherit] = useState(factory.factoryName === null)
  const [name, setName] = useState(factory.name)
  const next = inherit ? null : name.trim()
  const save = useMutation({
    mutationFn: async (factoryName: string | null) => {
      const result = await api.updateBot(
        factory.id,
        workspace.id,
        { factoryName },
        intent.keyFor(JSON.stringify([factory.id, factoryName])),
      )
      if (result.id !== factory.id || result.factoryName !== factoryName)
        throw new Error('factoryNameMismatch')
      return result
    },
    onSuccess: (result) => {
      client.setQueryData<Bot[]>([scope, 'bots'], (bots) =>
        bots?.map((bot) => (bot.id === result.id ? { ...bot, factoryName: result.factoryName } : bot)),
      )
      void client.invalidateQueries({ queryKey: [scope, 'bots'] })
      void client.invalidateQueries({ queryKey: [scope, 'botDetail', result.id] })
    },
  })
  const canSave = next !== '' && next !== factory.factoryName && !save.isPending
  return (
    <Modal title={t('Rename factory')} closeLabel={t('Close')} close={close}>
      <form
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault()
          if (canSave) save.mutate(next, { onSuccess: close })
        }}
      >
        <label className="grid gap-2">
          {t('Factory name')}
          <Input
            required
            disabled={save.isPending || inherit}
            value={inherit ? workspace.name : name}
            maxLength={60}
            onChange={(event) => {
              setName(event.currentTarget.value)
              save.reset()
            }}
          />
        </label>
        <div className="flex items-center justify-between gap-3">
          <span>{t('Use workspace name')}</span>
          <Switch
            aria-label={t('Use workspace name')}
            checked={inherit}
            disabled={save.isPending}
            onCheckedChange={(checked) => {
              setInherit(checked)
              save.reset()
            }}
          />
        </div>
        <Notice error={save.error} />
        <div className="flex justify-end gap-2">
          <Button type="button" onClick={close}>
            {t('Cancel', { ns: 'common' })}
          </Button>
          <Button variant="primary" type="submit" disabled={!canSave}>
            {t('Save', { ns: 'factory' })}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
