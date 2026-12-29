import type { FactoryWorker, WorkerColor, WorkerIcon, WorkerMarkInput } from '@mikka/client'

// Seven rows of pixels per glyph. Shape carries identity even without motion or color.
const glyphs: Record<WorkerIcon, string[]> = {
  square: ['1111111', '1000001', '1000001', '1001001', '1000001', '1000001', '1111111'],
  chevrons: ['1001000', '1101100', '0110110', '0011011', '0110110', '1101100', '1001000'],
  lens: ['0111000', '1000100', '1000100', '1000100', '0111100', '0000010', '0000001'],
  lines: ['0000000', '1011111', '0000000', '1011110', '0000000', '1011100', '0000000'],
  check: ['0000000', '0000001', '0000011', '1000110', '1101100', '0111000', '0010000'],
  stairs: ['0000011', '0000011', '0001111', '0001111', '0111111', '0111111', '1111111'],
  diamond: ['0001000', '0011100', '0110110', '1100011', '0110110', '0011100', '0001000'],
  arrow: ['0111111', '0000111', '0001101', '0011001', '0110001', '1100001', '1000000'],
}

function pixelBands(rows: string[]) {
  const bands = Array<string>(7).fill('')
  rows.forEach((row, y) =>
    Array.from(row).forEach((cell, x) => {
      if (cell === '1') bands[Math.floor((x + y) / 2)] += 'M' + x * 4 + ' ' + y * 4 + 'h3v3h-3Z'
    }),
  )
  return bands.filter(Boolean)
}

const bands = new Map(Object.entries(glyphs).map(([id, rows]) => [id, pixelBands(rows)]))
const colors: Record<WorkerColor, string> = {
  blue: 'text-worker-blue',
  teal: 'text-worker-teal',
  emerald: 'text-worker-emerald',
  violet: 'text-worker-violet',
  pink: 'text-worker-pink',
}

export function workerMarkForRole(role?: string | null): { icon: WorkerIcon; color: WorkerColor } {
  switch (role) {
    case 'triager':
    case 'classifier':
    case 'clarify':
    case 'triage':
      return { icon: 'stairs', color: 'teal' }
    case 'plan':
    case 'planner':
    case 'analyst':
    case 'spec':
      return { icon: 'lines', color: 'violet' }
    case 'implementer':
    case 'execute':
    case 'implement':
      return { icon: 'chevrons', color: 'emerald' }
    case 'review':
    case 'reviewer':
    case 'verify':
      return { icon: 'check', color: 'pink' }
    case 'fixer':
    case 'repair':
    case 'fix':
      return { icon: 'diamond', color: 'blue' }
    default:
      return { icon: 'square', color: 'blue' }
  }
}

export function WorkerMark({
  role,
  worker,
  mark,
  working,
  size = 'sm',
  preview,
}: {
  role?: string | null
  worker?: FactoryWorker
  mark?: WorkerMarkInput
  working?: boolean
  preview?: boolean
  size?: 'sm' | 'md' | 'lg'
}) {
  const identity = workerMarkForRole(worker?.capabilityRole ?? role)
  const icon = mark?.icon ?? worker?.icon ?? identity.icon
  const color = mark?.color ?? worker?.color ?? identity.color
  const width = size === 'lg' ? 'size-6' : size === 'md' ? 'size-5' : 'size-4'
  return (
    <svg
      data-slot="worker-mark"
      data-icon={icon}
      data-color={color}
      data-motion={working ? 'working' : preview ? 'preview' : undefined}
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 27 27"
      fill="currentColor"
      className={width + ' shrink-0 ' + colors[color]}
    >
      {bands.get(icon)!.map((path) => (
        <path key={path} d={path} />
      ))}
    </svg>
  )
}
