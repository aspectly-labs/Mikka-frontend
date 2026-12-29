import { useId, type ReactNode } from 'react'
import { Switch as Primitive, SwitchThumb } from '@ui-sdk/react/switch'

export function Switch({
  checked,
  defaultChecked,
  onCheckedChange,
  disabled,
  readOnly,
  required,
  name,
  value,
  label,
  description,
  align = 'end',
  size = 'md',
  'aria-label': ariaLabel,
}: {
  checked?: boolean
  defaultChecked?: boolean
  onCheckedChange?: (checked: boolean) => void
  disabled?: boolean
  readOnly?: boolean
  required?: boolean
  name?: string
  value?: string
  label?: ReactNode
  description?: ReactNode
  align?: 'start' | 'end'
  size?: 'sm' | 'md'
  'aria-label'?: string
}) {
  const descriptionId = useId()
  const describedBy = description ? descriptionId : undefined
  const handleChange = onCheckedChange ? (next: boolean) => onCheckedChange(next) : undefined

  if (!label && !description) {
    return (
      <Primitive
        data-slot="switch"
        data-size={size}
        checked={checked}
        defaultChecked={defaultChecked}
        onCheckedChange={handleChange}
        disabled={disabled}
        readOnly={readOnly}
        required={required}
        name={name}
        value={value}
        aria-label={ariaLabel}
        className="group/switch relative inline-flex shrink-0 cursor-pointer items-center rounded-full bg-muted-foreground p-0.5 outline-none transition-colors duration-150 focus-visible:ring-3 focus-visible:ring-ring data-checked:bg-primary disabled:cursor-not-allowed disabled:opacity-50 data-disabled:cursor-not-allowed data-disabled:opacity-50"
      >
        <SwitchThumb
          data-slot="switch-thumb"
          className="pointer-events-none block rounded-full bg-background shadow-xs data-checked:bg-primary-foreground"
        />
      </Primitive>
    )
  }

  return (
    <label
      data-slot="switch-field"
      data-align={align}
      data-disabled={disabled ? '' : undefined}
      className="flex min-w-0 cursor-pointer items-center justify-between gap-3 select-none data-disabled:cursor-not-allowed data-disabled:opacity-60 pointer-coarse:min-h-11"
    >
      <span data-slot="switch-copy" className="flex min-w-0 flex-1 flex-col gap-0.5">
        {label && (
          <span data-slot="switch-label" className="text-sm font-medium text-foreground">
            {label}
          </span>
        )}
        {description && (
          <span id={descriptionId} data-slot="switch-description" className="text-xs text-muted-foreground">
            {description}
          </span>
        )}
      </span>
      <Primitive
        data-slot="switch"
        data-size={size}
        checked={checked}
        defaultChecked={defaultChecked}
        onCheckedChange={handleChange}
        disabled={disabled}
        readOnly={readOnly}
        required={required}
        name={name}
        value={value}
        aria-label={ariaLabel}
        aria-describedby={describedBy}
        className="group/switch relative inline-flex shrink-0 cursor-pointer items-center rounded-full bg-muted-foreground p-0.5 outline-none transition-colors duration-150 focus-visible:ring-3 focus-visible:ring-ring data-checked:bg-primary disabled:cursor-not-allowed disabled:opacity-50 data-disabled:cursor-not-allowed data-disabled:opacity-50"
      >
        <SwitchThumb
          data-slot="switch-thumb"
          className="pointer-events-none block rounded-full bg-background shadow-xs data-checked:bg-primary-foreground"
        />
      </Primitive>
    </label>
  )
}
