import type { ReactNode } from 'react'
import {
  Progress as Primitive,
  ProgressIndicator,
  ProgressLabel,
  ProgressTrack,
  ProgressValue,
  type GaugeLabelDetails,
} from '@ui-sdk/react/progress'

type SemanticBarTone = 'default' | 'working' | 'attention' | 'success' | 'destructive'

export function ProgressBar({
  value = null,
  min = 0,
  max = 100,
  label,
  hideLabel = false,
  valueText,
  showValue = false,
  tone = 'working',
  size = 'md',
  format,
  locale,
  getValueLabel,
}: {
  value?: number | null
  min?: number
  max?: number
  label: string
  hideLabel?: boolean
  valueText?: ReactNode
  showValue?: boolean
  tone?: SemanticBarTone
  size?: 'sm' | 'md'
  format?: Intl.NumberFormatOptions | ((value: number) => string)
  locale?: string
  getValueLabel?: (value: number | null, details: GaugeLabelDetails<number | null>) => string
}) {
  const showHeader = !hideLabel || showValue || valueText !== undefined
  return (
    <Primitive
      data-slot="progress"
      data-tone={tone}
      data-size={size}
      value={value}
      min={min}
      max={max}
      format={format}
      locale={locale}
      getValueLabel={getValueLabel}
      aria-label={hideLabel ? label : undefined}
      className="flex w-full min-w-0 flex-col gap-1.5"
    >
      {showHeader && (
        <div data-slot="progress-header" className="flex items-center justify-between gap-2 text-xs">
          {!hideLabel && (
            <ProgressLabel data-slot="progress-label" className="truncate font-medium text-foreground">
              {label}
            </ProgressLabel>
          )}
          {(showValue || valueText !== undefined) && (
            <ProgressValue
              data-slot="progress-value"
              className="ml-auto shrink-0 tabular-nums text-muted-foreground"
            >
              {valueText}
            </ProgressValue>
          )}
        </div>
      )}
      <ProgressTrack
        data-slot="progress-track"
        className="relative w-full overflow-hidden rounded-full bg-muted"
      >
        <ProgressIndicator data-slot="progress-indicator" className="h-full rounded-full" />
      </ProgressTrack>
    </Primitive>
  )
}
