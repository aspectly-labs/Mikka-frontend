import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { ChevronDown, LoaderCircle } from 'lucide-react'
import { Button, Picker } from '@mikka/ui'
import { api, type Bot } from '@mikka/client'
import { Notice } from './controls'
export function ModelPicker({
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
  const client = useQueryClient()
  const queryKey = [scope, 'models', bot.id]
  const models = useQuery({ queryKey, queryFn: ({ signal }) => api.models(bot.id, workspace, signal) })
  const pick = useMutation({
    mutationFn: (value: string) => api.chooseModel(bot.id, value),
    onSuccess: (menu) => {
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
        重新加载模型
      </Button>
    )
  const data = models.data
  if (!data) return <LoaderCircle aria-label="正在加载模型" />
  const items = data.groups.flatMap((group) =>
    group.options.map((option) => ({
      id: option.entryId ?? option.id,
      label: [option.name, option.route?.label].filter(Boolean).join(' · '),
      disabled: !!option.unavailable || option.available === false,
    })),
  )
  return (
    <div className="min-w-0 max-w-full">
      <Picker
        label="选择模型"
        value={data.current.entryId ?? data.current.id}
        items={items}
        disabled={disabled || !items.length || pick.isPending}
        change={pick.mutate}
      >
        <span className="truncate">{data.current.name}</span>
        <ChevronDown />
      </Picker>
      <Notice error={pick.error} />
    </div>
  )
}
