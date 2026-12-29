import { Link } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { ChevronDown, LoaderCircle } from 'lucide-react'
import { Button, Picker } from '@mikka/ui'
import { api, type Bot } from '@mikka/client'
import { Notice, useIntentKey } from './controls'
import { AgentBrandMark, modelBrand, type ProviderBrand } from './ProviderMark'

export function ModelSettingsLink() {
  const { t } = useTranslation('threads')
  return (
    <Link to="/" search={{ view: 'settings', section: 'models' }}>
      <span className="font-medium underline underline-offset-4">{t('Open model settings')}</span>
    </Link>
  )
}

export function ModelPicker({
  value,
  label,
  brand,
  items,
  disabled,
  change,
}: {
  value: string
  label: string
  brand?: ProviderBrand
  items: { id: string; label: string; brand?: ProviderBrand; disabled?: boolean }[]
  disabled: boolean
  change: (id: string) => void
}) {
  const { t } = useTranslation('threads')
  return (
    <Picker
      label={t('Choose model')}
      value={value}
      selectedIcon={brand && <AgentBrandMark brand={brand} />}
      items={items.map(({ brand, ...item }) => ({
        ...item,
        icon: brand && <AgentBrandMark brand={brand} />,
      }))}
      disabled={disabled}
      change={change}
    >
      <span className="truncate">{label}</span>
      <ChevronDown />
    </Picker>
  )
}

export function BotModelPicker({
  bot,
  workspace,
  scope,
  disabled,
}: {
  bot: Bot
  workspace: string
  scope: string
  disabled: boolean
}) {
  const { t } = useTranslation('threads')
  const client = useQueryClient()
  const intents = useIntentKey()
  const queryKey = [scope, 'models', bot.id]
  const models = useQuery({ queryKey, queryFn: ({ signal }) => api.models(bot.id, workspace, signal) })
  const pick = useMutation({
    mutationFn: (value: string) =>
      api.chooseModel(bot.id, value, intents.keyFor('model:' + bot.id + ':' + value)),
    onSuccess: async (menu, value) => {
      await client.cancelQueries({ queryKey })
      intents.clear('model:' + bot.id + ':' + value)
      client.setQueryData(queryKey, menu)
    },
  })
  if (models.isError)
    return (
      <Button
        onClick={() => {
          void models.refetch()
        }}
      >
        {t('Reload models')}
      </Button>
    )
  const data = models.data
  if (!data) return <LoaderCircle aria-label={t('Loading models…')} />
  const selected = 'name' in data.current ? data.current : null
  const items = data.groups.flatMap((group) =>
    group.options.map((option) => ({
      id: option.entryId ?? option.id,
      label: [option.name, option.route?.label].filter(Boolean).join(' · '),
      brand: modelBrand(option),
      disabled: !!option.unavailable || option.available === false,
    })),
  )
  return (
    <div className="min-w-0 max-w-full">
      <ModelPicker
        label={selected?.name ?? t('No model selected')}
        brand={selected ? modelBrand(selected) : undefined}
        value={selected?.entryId ?? data.current.id}
        items={items}
        disabled={disabled || !items.length || pick.isPending}
        change={pick.mutate}
      />
      <Notice error={pick.error} />
    </div>
  )
}
