import { useTranslation } from 'react-i18next'
import { useState } from 'react'
import { Button, Input, Modal } from '@mikka/ui'
import { Notice } from './Notice'
import type { WorkspaceController } from './useWorkspaceController'

export function CreateWorkspaceModal({
  session,
  close,
}: {
  session: WorkspaceController['session']
  close: () => void
}) {
  const { t } = useTranslation('shell')
  const [intentKey, setIntentKey] = useState(() => crypto.randomUUID())
  return (
    <Modal closeLabel={t('Close')} title={t('Create workspace')} close={close}>
      <form
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault()
          const name = String(new FormData(event.currentTarget).get('name')).trim()
          if (name && !session.isPending) session.mutate({ name, key: intentKey })
        }}
      >
        <label className="grid gap-2">
          {t('Workspace name')}
          <Input
            name="name"
            required
            maxLength={120}
            disabled={session.isPending}
            onChange={() => {
              setIntentKey(crypto.randomUUID())
              session.reset()
            }}
          />
        </label>
        <Notice error={session.error} />
        <Button variant="primary" type="submit" disabled={session.isPending}>
          {t('Create')}
        </Button>
      </form>
    </Modal>
  )
}

export default CreateWorkspaceModal
