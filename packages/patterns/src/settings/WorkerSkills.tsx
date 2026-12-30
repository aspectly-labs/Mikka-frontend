import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { ChevronDown, X } from 'lucide-react'
import { api } from '@mikka/client'
import { Button, Picker } from '@mikka/ui'
import { Notice } from '../controls'

const sources = {
  official: 'Official skill',
  personal: 'Personal skill',
  workspace: 'Workspace skill',
  repository: 'Repository skill',
} as const

// The server accepts both forms for older official references. Keep saved IDs
// verbatim when editing a name or mark, and never offer the same skill twice.
const identity = (id: string) => id.replace(/^official:/, '')
const limit = 12

export function WorkerSkills({
  scope,
  workspaceId,
  selected,
  change,
}: {
  scope: string
  workspaceId: string
  selected: readonly string[]
  change: (skills: string[]) => void
}) {
  const { t } = useTranslation('factory')
  const query = useQuery({
    queryKey: [scope, 'agentProfiles'],
    queryFn: ({ signal }) => api.agentProfiles(workspaceId, signal),
    retry: false,
  })
  const catalog = query.isSuccess ? query.data?.catalog?.skills : undefined
  const used = new Set(selected.map(identity))
  const candidates = catalog?.filter((s) => s.available && !used.has(identity(s.id))) ?? []
  if (!selected.length && !catalog?.length && !query.error) return null
  return (
    <section data-slot="worker-skills" className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-sm font-medium">
          {t('Worker skills')}{' '}
          <span className="text-xs tabular-nums text-muted-foreground">
            {selected.length}/{limit}
          </span>
        </h4>
        <Picker
          label={t('Add skill')}
          value=""
          disabled={!candidates.length || selected.length >= limit || query.isFetching}
          items={candidates.map((s) => ({ id: s.id, label: s.name + ' · ' + t(sources[s.source]) }))}
          change={(id) => {
            if (selected.length < limit && candidates.some((s) => s.id === id)) change([...selected, id])
          }}
        >
          {t('Add skill')} <ChevronDown aria-hidden="true" />
        </Picker>
      </div>
      {selected.map((id) => {
        const item = catalog?.find((s) => identity(s.id) === identity(id))
        const name = item?.name || id
        return (
          <div key={id} className="flex items-center justify-between gap-2 border-t pt-2">
            <div className="min-w-0">
              <span className="text-sm wrap-anywhere">{name}</span>
              {item && <span className="ml-2 text-xs text-muted-foreground">{t(sources[item.source])}</span>}
              {(item?.available === false || (catalog && !item && !id.startsWith('repository:'))) && (
                <span className="ml-2 text-xs text-status-attention">
                  {t('Unavailable', { ns: 'settings' })}
                </span>
              )}
              {item?.description && (
                <p className="text-xs leading-5 text-muted-foreground wrap-anywhere">{item.description}</p>
              )}
            </div>
            <Button
              variant="icon"
              aria-label={t('Remove skill {{name}}', { name })}
              onClick={() => change(selected.filter((value) => value !== id))}
            >
              <X aria-hidden="true" />
            </Button>
          </div>
        )
      })}
      <Notice error={query.error} retry={query.refetch} />
    </section>
  )
}
