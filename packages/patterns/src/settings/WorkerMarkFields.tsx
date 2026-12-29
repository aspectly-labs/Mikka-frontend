import type { WorkerIcon, WorkerColor, WorkerMarkInput } from '@mikka/client'
import { Picker } from '@mikka/ui'
import { ChevronDown } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { WorkerMark } from '../WorkerMark'

const shapes = [
  ['square', 'Square'],
  ['chevrons', 'Chevrons'],
  ['lens', 'Lens'],
  ['lines', 'Lines'],
  ['check', 'Check'],
  ['stairs', 'Stairs'],
  ['diamond', 'Diamond'],
  ['arrow', 'Arrow'],
] as const satisfies readonly [WorkerIcon, string][]
const colors = [
  ['blue', 'Blue'],
  ['teal', 'Teal'],
  ['emerald', 'Emerald'],
  ['violet', 'Violet'],
  ['pink', 'Pink'],
] as const satisfies readonly [WorkerColor, string][]

export function WorkerMarkFields({
  mark,
  onChange,
}: {
  mark?: WorkerMarkInput
  onChange: (mark: WorkerMarkInput) => void
}) {
  const { t } = useTranslation('factory')
  const automatic = { id: 'auto', label: t('Automatic') }
  const icons = [
    automatic,
    ...shapes.map(([id, name]) => ({
      id,
      label: t(name),
      icon: <WorkerMark mark={{ ...mark, icon: id }} preview />,
    })),
  ]
  const tones = [
    automatic,
    ...colors.map(([id, name]) => ({
      id,
      label: t(name),
      icon: <WorkerMark mark={{ ...mark, color: id }} preview />,
    })),
  ]
  return (
    <div data-slot="worker-mark-fields" className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium">{t('Icon')}</span>
        <Picker
          label={t('Icon')}
          items={icons}
          value={mark?.icon ?? automatic.id}
          change={(value) => onChange({ ...mark, icon: shapes.find(([id]) => id === value)?.[0] ?? null })}
        >
          {icons.find(({ id }) => id === mark?.icon)?.label ?? automatic.label}
          <ChevronDown aria-hidden="true" />
        </Picker>
      </div>
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium">{t('Color')}</span>
        <Picker
          label={t('Color')}
          items={tones}
          value={mark?.color ?? automatic.id}
          change={(value) => onChange({ ...mark, color: colors.find(([id]) => id === value)?.[0] ?? null })}
        >
          {tones.find(({ id }) => id === mark?.color)?.label ?? automatic.label}
          <ChevronDown aria-hidden="true" />
        </Picker>
      </div>
    </div>
  )
}
