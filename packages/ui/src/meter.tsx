import type { ReactNode } from 'react'
import {
  Meter as Primitive,
  MeterIndicator,
  MeterLabel,
  MeterTrack,
  MeterValue,
  type MeterLabelDetails,
} from '@ui-sdk/react/meter'

type SemanticBarTone = 'default' | 'working' | 'attention' | 'success' | 'destructive'

export function Meter({
  value,
  min = 0,
  max = 100,
  label,
  hideLabel = false,
  valueText,
  showValue = false,
  tone = 'default',
  size = 'md',
  format,
  locale,
  getValueLabel,
}: {
  value: number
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
  getValueLabel?: (value: number, details: MeterLabelDetails) => string
}) {
  const showHeader = !hideLabel || showValue || valueText !== undefined
  return (
    <Primitive
      data-slot="meter"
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
        <div data-slot="meter-header" className="flex items-center justify-between gap-2 text-xs">
          {!hideLabel && (
            <MeterLabel data-slot="meter-label" className="truncate font-medium text-foreground">
              {label}
            </MeterLabel>
          )}
          {(showValue || valueText !== undefined) && (
            <MeterValue
              data-slot="meter-value"
              className="ml-auto shrink-0 tabular-nums text-muted-foreground"
            >
              {valueText}
            </MeterValue>
          )}
        </div>
      )}
      <MeterTrack data-slot="meter-track" className="relative w-full overflow-hidden rounded-full bg-muted">
        <MeterIndicator data-slot="meter-indicator" className="h-full rounded-full" />
      </MeterTrack>
    </Primitive>
  )
}
