import { useState, type ComponentProps } from 'react'
import { Textarea as Field } from '@ui-sdk/react/textarea'

type TextareaProps = Pick<
  ComponentProps<typeof Field>,
  | 'id'
  | 'name'
  | 'rows'
  | 'cols'
  | 'wrap'
  | 'spellCheck'
  | 'autoComplete'
  | 'autoFocus'
  | 'autoResize'
  | 'required'
  | 'readOnly'
  | 'disabled'
  | 'maxLength'
  | 'minLength'
  | 'value'
  | 'defaultValue'
  | 'placeholder'
  | 'aria-label'
  | 'aria-keyshortcuts'
  | 'aria-labelledby'
  | 'aria-describedby'
  | 'aria-invalid'
  | 'onChange'
  | 'onValueChange'
  | 'onBlur'
  | 'onFocus'
  | 'onKeyDown'
  | 'ref'
> & { variant?: 'default' | 'ghost' }

export function Textarea({
  rows = 4,
  variant = 'default',
  value,
  onChange,
  onBlur,
  'aria-invalid': ariaInvalid,
  ...props
}: TextareaProps) {
  const [dirty, setDirty] = useState(false)
  const [invalid, setInvalid] = useState(false)
  return (
    <Field
      {...props}
      data-slot="textarea"
      data-variant={variant === 'default' ? undefined : variant}
      data-compact={Number(rows) < 3 || undefined}
      rows={rows}
      value={value === undefined ? undefined : String(value)}
      aria-invalid={ariaInvalid ?? (invalid ? 'true' : 'false')}
      onBlur={(event) => {
        if (dirty) setInvalid(!event.currentTarget.validity.valid)
        onBlur?.(event)
      }}
      onInvalid={() => {
        setDirty(true)
        setInvalid(true)
      }}
      onChange={(event) => {
        if (!dirty) setDirty(true)
        if (invalid && event.currentTarget.validity.valid) setInvalid(false)
        onChange?.(event)
      }}
      className="dark:bg-input/30 border-input focus-visible:border-ring focus-visible:ring-ring aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive dark:aria-invalid:border-destructive/50 disabled:bg-input/50 dark:disabled:bg-input/80 min-h-24 data-compact:min-h-12 w-full min-w-0 resize-y rounded-lg border bg-transparent px-2.5 py-2 text-base leading-6 outline-none placeholder:text-muted-foreground focus-visible:ring-3 aria-invalid:ring-3 disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 read-only:opacity-80 md:text-sm"
    />
  )
}
