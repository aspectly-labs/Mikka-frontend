import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { CHAT_FILE_MAX_COUNT, type ChatFileScope } from '@mikka/client'
import { X } from 'lucide-react'
import { Icon } from './controls'
import {
  ComposerFileChipsList,
  deleteComposerFileQuietly,
  runAttachmentUploadBatch,
  type ComposerAttachment,
} from './ComposerAttachmentsRuntime'

export type { ComposerAttachment } from './ComposerAttachmentsRuntime'

export type AttachmentTarget =
  | Exclude<ChatFileScope, { kind: 'foreman' }>
  | { kind: 'foreman'; id: string; threadId?: string }

function revokePreview(url?: string) {
  if (url && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
    URL.revokeObjectURL(url)
  }
}

function syncPreviewUrls(attachments: readonly ComposerAttachment[], previewUrls: Map<string, string>) {
  const activeIds = new Set<string>()
  for (const item of attachments) {
    activeIds.add(item.localId)
    if (item.previewUrl && !previewUrls.has(item.localId)) previewUrls.set(item.localId, item.previewUrl)
  }
  for (const [id, url] of previewUrls) {
    if (!activeIds.has(id)) {
      revokePreview(url)
      previewUrls.delete(id)
    }
  }
}

export function useComposerAttachments({
  scope,
  attachments,
  onChange,
  onError,
}: {
  scope?: AttachmentTarget
  attachments: readonly ComposerAttachment[]
  onChange: (next: ComposerAttachment[]) => void
  onError: (message: string | undefined) => void
}) {
  const { t } = useTranslation('threads')
  const latestRef = useRef<readonly ComposerAttachment[]>(attachments)
  latestRef.current = attachments
  const controllers = useRef<Map<string, AbortController>>(new Map())
  const previewUrls = useRef<Map<string, string>>(new Map())
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange

  useEffect(() => {
    syncPreviewUrls(attachments, previewUrls.current)
  }, [attachments])

  useEffect(() => {
    const activeControllers = controllers.current

    return () => {
      if (!activeControllers.size) return
      const aborted = new Set(activeControllers.keys())
      for (const ctrl of activeControllers.values()) ctrl.abort()
      activeControllers.clear()
      onChangeRef.current(
        latestRef.current.map((item) => (aborted.has(item.localId) ? { ...item, status: 'error' } : item)),
      )
    }
  }, [])

  const changedTarget = attachments.some((item) => {
    if (!item.target) return scope?.kind === 'foreman'
    return scope?.kind !== 'foreman' || item.target.id !== scope.id || item.target.threadId !== scope.threadId
  })

  function addFiles(files: readonly File[], retry?: { localId: string; file: File }) {
    if (!scope || changedTarget || (!files.length && !retry)) return
    onError(undefined)
    runAttachmentUploadBatch({
      scope:
        scope.kind === 'foreman'
          ? { ...scope, draftId: latestRef.current[0]?.target?.draftId ?? crypto.randomUUID() }
          : scope,
      retry,
      files,
      latestRef,
      controllers,
      previewUrls,
      onChangeRef,
      onError,
      problemMessage: (problem) =>
        problem === 'tooMany'
          ? t('Up to {{count, number}} files per message.', { count: CHAT_FILE_MAX_COUNT })
          : problem === 'imageTooLarge'
            ? t('Image exceeds the 20 MB size limit.', { ns: 'common' })
            : problem === 'tooLarge'
              ? t('File exceeds the size limit.')
              : t('This file type is not supported.', { ns: 'common' }),
    })
  }

  function removeAttachment(localId: string) {
    onError(undefined)
    const target = latestRef.current.find((item) => item.localId === localId)
    controllers.current.get(localId)?.abort()
    controllers.current.delete(localId)
    if (target?.previewUrl) {
      revokePreview(target.previewUrl)
      previewUrls.current.delete(localId)
    }
    const next = latestRef.current.filter((item) => item.localId !== localId)
    latestRef.current = next
    onChangeRef.current(next)
    if (target?.fileId) deleteComposerFileQuietly(target.fileId)
  }

  function clearAll() {
    for (const ctrl of controllers.current.values()) ctrl.abort()
    controllers.current.clear()
    const ids: string[] = []
    for (const item of latestRef.current) {
      if (item.previewUrl) revokePreview(item.previewUrl)
      if (item.fileId) ids.push(item.fileId)
    }
    previewUrls.current.clear()
    latestRef.current = []
    for (const id of ids) deleteComposerFileQuietly(id)
  }

  return {
    addFiles,
    removeAttachment,
    clearAll,
    retryAttachment: (item: ComposerAttachment) => {
      if (item.source) addFiles([], { localId: item.localId, file: item.source })
    },
    changedTarget,
    uploading: attachments.some((item) => item.status === 'uploading'),
    hasErrors: attachments.some((item) => item.status === 'error'),
  }
}

export function ComposerAttachmentChips({
  fileStatus,
  image,
  attachments,
  onRemoveImage,
  onRemoveAttachment,
  onRetryAttachment,
  disabled,
}: {
  fileStatus?: string
  disabled: boolean
  onRetryAttachment?: (item: ComposerAttachment) => void
  image?: { data: string; mediaType: string }
  attachments: readonly ComposerAttachment[]
  onRemoveImage?: () => void
  onRemoveAttachment: (localId: string) => void
}) {
  const { t } = useTranslation('threads')
  if (!fileStatus && !image && !attachments.length) return null
  return (
    <div data-slot="composer-attachments" className="flex flex-wrap items-center gap-2 px-1.5 pb-2 pt-0.5">
      {fileStatus && (
        <span role="status" className="break-all text-xs text-muted-foreground">
          {fileStatus}
        </span>
      )}
      {image && onRemoveImage && (
        <div
          data-slot="composer-attachment"
          className="inline-flex items-center gap-1.5 rounded-lg border bg-muted/50 p-1"
        >
          <img
            className="size-12 shrink-0 rounded-md object-cover"
            src={image.data}
            alt={t('Attached image')}
          />
          <Icon label={t('Remove image')} action={onRemoveImage}>
            <X aria-hidden="true" />
          </Icon>
        </div>
      )}
      {attachments.length > 0 && (
        <ComposerFileChipsList
          disabled={disabled}
          onRetryAttachment={onRetryAttachment}
          attachments={attachments}
          onRemoveAttachment={onRemoveAttachment}
        />
      )}
    </div>
  )
}
