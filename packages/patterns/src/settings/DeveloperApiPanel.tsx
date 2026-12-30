import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { SectionTabs } from '@mikka/ui'
import { AccessTokensPanel } from './AccessTokensPanel'
import { ApiReferenceTab } from './ApiReferenceTab'
import { ServiceIdentitiesTab } from './ServiceIdentitiesTab'

export function DeveloperApiPanel({
  scope,
  workspaceId,
  workspaceKind,
}: {
  scope: string
  workspaceId: string
  workspaceKind: 'personal' | 'team'
}) {
  const { t } = useTranslation('settings')
  const [tab, setTab] = useState('tokens')

  return (
    <section data-slot="developer-api-panel" className="flex flex-col gap-4">
      <SectionTabs
        label={t('API', { ns: 'personal' })}
        value={tab}
        onValueChange={setTab}
        items={[
          {
            value: 'tokens',
            label: t('Personal tokens'),
            content: <AccessTokensPanel scope={scope} workspaceId={workspaceId} />,
          },
          {
            value: 'service-keys',
            label: t('Service keys'),
            content: (
              <ServiceIdentitiesTab scope={scope} workspaceId={workspaceId} workspaceKind={workspaceKind} />
            ),
          },
          {
            value: 'docs',
            label: t('API & MCP docs'),
            content: <ApiReferenceTab scope={scope} />,
          },
        ]}
      />
    </section>
  )
}
