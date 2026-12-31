import { FileInput, FileInputTrigger } from '@ui-sdk/react/file-input'
import type { ReactNode } from 'react'

export function ImagePicker({
  label,
  disabled,
  select,
  selectMany,
  reject,
  multiple = false,
  accept = 'image/jpeg,image/webp,image/png',
  maxSize = 1048576,
  maxFiles = 1,
  children,
}: {
  label: string
  disabled?: boolean
  select: (file: File) => void
  selectMany?: (files: File[]) => void
  reject: () => void
  multiple?: boolean
  accept?: string
  maxSize?: number
  maxFiles?: number
  children: ReactNode
}) {
  return (
    <FileInput
      className="group/file-upload relative flex flex-col gap-3"
      maxFiles={maxFiles}
      multiple={multiple}
      value={[]}
      accept={accept || undefined}
      maxSize={maxSize}
      disabled={disabled}
      onReject={reject}
      onValueChange={(files, details) => {
        if (multiple && selectMany) {
          if (files.length) selectMany(files)
          return
        }
        if (!details.rejected.length && files[0]) select(files[0])
      }}
    >
      <FileInputTrigger aria-label={label} title={label} className="btn" data-variant="icon">
        {children}
      </FileInputTrigger>
    </FileInput>
  )
}
