import { useTranslation } from 'react-i18next'
import {
  CHAT_FILE_BUFFERED_MAX_BYTES,
  CHAT_FILE_MAX_COUNT,
  CHAT_IMAGE_MAX_BYTES,
  describeError,
  loadComposerApi,
  type ChatFile,
  type ChatFileScope,
} from '@mikka/client'
import { FileText, LoaderCircle, RotateCw, X } from 'lucide-react'
import { Icon } from './controls'

const RASTER_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif'])

function isRasterImage(mediaType: string): boolean {
  return RASTER_IMAGE_TYPES.has(mediaType.toLowerCase())
}

function isValidFileName(name: string): boolean {
  const trimmed = name.trim()
  if (!trimmed || name.length > 255 || trimmed === '.' || trimmed === '..') return false
  for (let i = 0; i < name.length; i++) {
    const code = name.charCodeAt(i)
    if (code < 32 || code === 127 || code === 47 || code === 92) return false
  }
  return true
}

export type ComposerAttachment = {
  localId: string
  target?: Extract<ChatFileScope, { kind: 'foreman' }>
  source?: File
  name: string
  mediaType: string
  size: number
  previewUrl?: string
  status: 'uploading' | 'ready' | 'error'
  fileId?: string
  error?: string
}

export function formatAttachmentSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function validateAttachmentFile(
  file: Pick<File, 'name' | 'type' | 'size'>,
  currentCount: number,
): 'tooMany' | 'unsupported' | 'imageTooLarge' | 'tooLarge' | null {
  if (currentCount >= CHAT_FILE_MAX_COUNT) return 'tooMany'
  if (!isValidFileName(file.name) || file.size <= 0) return 'unsupported'
  if (isRasterImage(file.type) && file.size > CHAT_IMAGE_MAX_BYTES) return 'imageTooLarge'
  if (file.size > CHAT_FILE_BUFFERED_MAX_BYTES) return 'tooLarge'
  return null
}

function createPreviewUrl(file: File): string | undefined {
  if (!isRasterImage(file.type) || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return undefined
  }
  return URL.createObjectURL(file)
}

export function stageAttachmentBatch(
  files: readonly File[],
  existing: readonly ComposerAttachment[],
  scope: ChatFileScope,
  previewUrls: Map<string, string>,
  problemMessage: (problem: 'tooMany' | 'unsupported' | 'imageTooLarge' | 'tooLarge') => string,
  onError: (message: string | undefined) => void,
) {
  let nextList = [...existing]
  const queued: { localId: string; file: File }[] = []
  for (const file of files) {
    const problem = validateAttachmentFile(file, nextList.length)
    if (problem) {
      onError(problemMessage(problem))
      continue
    }
    const localId = crypto.randomUUID()
    const previewUrl = createPreviewUrl(file)
    if (previewUrl) previewUrls.set(localId, previewUrl)
    nextList = [
      ...nextList,
      {
        localId,
        target: scope.kind === 'foreman' ? scope : undefined,
        source: file,
        name: file.name,
        mediaType: file.type || 'application/octet-stream',
        size: file.size,
        previewUrl,
        status: 'uploading',
      },
    ]
    queued.push({ localId, file })
  }
  return { nextList, queued }
}

export async function uploadComposerFile(
  scope: ChatFileScope,
  file: File,
  localId: string,
  signal: AbortSignal,
): Promise<ChatFile> {
  const { composerApi } = await loadComposerApi()
  return composerApi.uploadChatAttachment(scope, file, localId, signal)
}

export function runAttachmentUploadBatch({
  scope,
  files,
  retry,
  latestRef,
  controllers,
  previewUrls,
  onChangeRef,
  onError,
  problemMessage,
}: {
  scope: ChatFileScope
  files: readonly File[]
  retry?: { localId: string; file: File }
  latestRef: React.RefObject<readonly ComposerAttachment[]>
  controllers: React.RefObject<Map<string, AbortController>>
  previewUrls: React.RefObject<Map<string, string>>
  onChangeRef: React.RefObject<(next: ComposerAttachment[]) => void>
  onError: (message: string | undefined) => void
  problemMessage: (problem: 'tooMany' | 'unsupported' | 'imageTooLarge' | 'tooLarge') => string
}) {
  const { nextList, queued } = stageAttachmentBatch(
    files,
    latestRef.current,
    scope,
    previewUrls.current,
    problemMessage,
    onError,
  )
  if (retry) {
    const item = nextList.findIndex((item) => item.localId === retry.localId && item.status === 'error')
    if (item < 0) return
    nextList[item] = { ...nextList[item], status: 'uploading', error: undefined }
    queued.push(retry)
  }
  if (!queued.length) return
  latestRef.current = nextList
  onChangeRef.current(nextList)
  const updateItem = (localId: string, updater: (item: ComposerAttachment) => ComposerAttachment) => {
    if (!latestRef.current.some((item) => item.localId === localId)) return
    const next = latestRef.current.map((item) => (item.localId === localId ? updater(item) : item))
    latestRef.current = next
    onChangeRef.current(next)
  }
  for (const { localId, file } of queued) {
    const ctrl = new AbortController()
    controllers.current.set(localId, ctrl)
    void uploadComposerFile(scope, file, localId, ctrl.signal)
      .then((uploaded) => {
        controllers.current.delete(localId)
        updateItem(localId, (item) => ({
          ...item,
          status: 'ready',
          source: undefined,
          fileId: uploaded.id,
          name: uploaded.name,
          mediaType: uploaded.mediaType,
          size: uploaded.size,
          error: undefined,
        }))
      })
      .catch((error: unknown) => {
        controllers.current.delete(localId)
        if (ctrl.signal.aborted) return
        const msg = describeError(error)
        onError(msg)
        updateItem(localId, (item) => ({ ...item, status: 'error', error: msg }))
      })
  }
}

export function deleteComposerFileQuietly(fileId: string) {
  void loadComposerApi()
    .then(({ composerApi }) => composerApi.deleteChatAttachment(fileId))
    .catch(() => {
      // boundary-fallback: draft already cleared locally; backend TTL expires unused chat attachment drafts
    })
}

export function ComposerFileChipsList({
  attachments,
  onRemoveAttachment,
  onRetryAttachment,
  disabled,
}: {
  disabled?: boolean
  onRetryAttachment?: (item: ComposerAttachment) => void
  attachments: readonly ComposerAttachment[]
  onRemoveAttachment: (localId: string) => void
}) {
  const { t } = useTranslation('threads')
  return (
    <>
      {attachments.map((item) => (
        <div
          key={item.localId}
          data-slot="composer-attachment"
          data-status={item.status}
          className="inline-flex max-w-60 items-center gap-2 rounded-lg border bg-muted/50 py-1 pl-1.5 pr-1 text-xs"
        >
          {item.previewUrl ? (
            <img className="size-9 shrink-0 rounded-md object-cover" src={item.previewUrl} alt={item.name} />
          ) : (
            <span
              aria-hidden="true"
              className="inline-flex size-8 shrink-0 items-center justify-center rounded-md bg-background text-muted-foreground"
            >
              {item.status === 'uploading' ? (
                <LoaderCircle aria-hidden="true" />
              ) : (
                <FileText aria-hidden="true" />
              )}
            </span>
          )}
          <div className="flex min-w-0 flex-1 flex-col">
            <span className="truncate font-medium text-foreground" title={item.name}>
              {item.name}
            </span>
            {item.status === 'error' ? (
              <span className="truncate text-destructive">
                {item.error ?? t('Connection failed. Try again.', { ns: 'common' })}
              </span>
            ) : (
              <span className="truncate text-muted-foreground tabular-nums">
                {item.status === 'uploading' ? t('Uploading…') : formatAttachmentSize(item.size)}
              </span>
            )}
          </div>
          {item.status === 'error' && item.source && onRetryAttachment && (
            <Icon
              disabled={disabled}
              label={t('Retry', { ns: 'common' })}
              action={() => onRetryAttachment(item)}
            >
              <RotateCw aria-hidden="true" />
            </Icon>
          )}
          <Icon
            disabled={disabled}
            label={t('Remove attachment')}
            action={() => onRemoveAttachment(item.localId)}
          >
            <X aria-hidden="true" />
          </Icon>
        </div>
      ))}
    </>
  )
}

export default ComposerFileChipsList
