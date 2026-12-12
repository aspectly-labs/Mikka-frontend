import { useState, useRef, useMemo, type ReactNode } from 'react'
import { ImagePicker, MessageInput, Button } from '@mikka/ui'
import {
  ArrowUp,
  AtSign,
  CodeXml,
  FileSearch,
  ImagePlus,
  ListChecks,
  Square,
  X,
  PenLine,
  Slash,
} from 'lucide-react'
import type { Bot, Submission, Command } from '@mikka/client'
import { Icon, Logo } from './controls'
const suggestions = [
  ['制定计划', ListChecks, '请把以下目标拆成可执行的步骤，列出依赖和验收标准：'],
  ['分析代码', CodeXml, '请分析下面的代码，找出潜在问题并给出修改建议：'],
  ['调研资料', FileSearch, '请帮我调研以下主题，比较主要方案并列出来源：'],
  ['起草文档', PenLine, '请根据以下要点起草一份简明的技术文档：'],
] as const

type Extras = Pick<Submission, 'image' | 'mentions'>
export type Draft = Extras & { text: string; submissionId?: string }
export function Composer({
  draft,
  update,
  welcome,
  submit,
  commands,
  bots,
  model,
  stop,
  disabled,
  working,
  name,
  allowImages,
}: {
  draft: Draft
  update: (patch: Partial<Draft>) => void
  welcome: boolean
  submit: (extras: Extras) => void
  commands?: Command[]
  bots?: Bot[]
  model?: ReactNode
  stop?: () => void
  disabled?: boolean
  working?: boolean
  name?: string
  allowImages?: boolean
}) {
  const { image, text, mentions = [] } = draft
  const change = (text: string) => update({ text })
  const [imageError, setImageError] = useState('')
  const input = useRef<HTMLTextAreaElement>(null)

  const [reading, setReading] = useState(false)
  const actions = useMemo(
    () => commands?.map((c) => ({ value: c.name, label: c.name, description: c.description })),
    [commands],
  )
  const choices = useMemo(() => bots?.map((bot) => ({ value: bot.id, label: bot.name })), [bots])
  function insert(value: string) {
    change(value)
    input.current?.focus()
    requestAnimationFrame(() => input.current?.setSelectionRange(value.length, value.length))
  }
  function attach(blob: File) {
    setImageError('')
    update({ image: undefined })
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(blob.type) || blob.size > 1024 * 1024) {
      setImageError('请选择 1 MB 以内的 PNG、JPEG 或 WebP 图片')
      return
    }
    const reader = new FileReader()
    setReading(true)
    reader.onloadend = () => setReading(false)
    reader.onload = () => update({ image: { mediaType: blob.type, data: String(reader.result) } })
    reader.onerror = () => setImageError('无法读取图片')
    reader.readAsDataURL(blob)
  }
  const ready = !disabled && !working && !reading && !!text.trim() && text.length <= 10000
  function send() {
    if (!ready) return
    const offset = text.length - text.trimStart().length
    submit({
      image,
      mentions: mentions
        .filter((m) => text.slice(m.start, m.end) === '@' + m.label)
        .map((m) => ({ ...m, start: m.start - offset, end: m.end - offset })),
    })
  }
  return (
    <div
      data-welcome={welcome || undefined}
      className="mx-auto w-full max-w-3xl px-4 sm:px-7 pb-5 pt-2 data-welcome:my-auto"
    >
      {welcome && (
        <div className="mb-8 flex flex-col items-center gap-5">
          <Logo large />
          <h1 className="text-center text-2xl font-semibold tracking-tight sm:text-3xl">
            {name ? '交给 ' + name + ' 什么任务？' : '今天想完成什么？'}
          </h1>
        </div>
      )}
      <div className="rounded-2xl border border-input bg-card p-3 shadow-sm focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/10">
        {image && !working && (
          <div className="flex gap-2">
            <img className="size-16 rounded-md object-cover" src={image.data} alt="待发送的图片" />
            <Icon label="移除图片" action={() => update({ image: undefined })}>
              <X />
            </Icon>
          </div>
        )}

        <MessageInput
          inputRef={input}
          text={text}
          change={change}
          readOnly={disabled || working}
          placeholder={name ? '给 ' + name + ' 发消息' : '输入消息…'}
          commands={actions}
          mentions={choices}
          send={send}
          mention={(start, id, label) =>
            update({
              mentions: [
                ...mentions.filter((m) => m.start !== start),
                { kind: 'bot', id, label, start, end: start + label.length + 1 },
              ],
            })
          }
          controls={(open) => (
            <div className="flex items-center gap-1 pt-1">
              {allowImages && (
                <ImagePicker
                  select={attach}
                  disabled={disabled || working || reading}
                  reject={() => setImageError('请选择 1 MB 以内的 PNG、JPEG 或 WebP 图片')}
                >
                  <ImagePlus />
                </ImagePicker>
              )}
              {!!choices?.length && (
                <Icon label="提及 Bot" action={() => open('@')} disabled={disabled || working}>
                  <AtSign />
                </Icon>
              )}
              {!!actions?.length && (
                <Icon label="命令" action={() => open('/')} disabled={disabled || working || !!text}>
                  <Slash />
                </Icon>
              )}
              <div className="flex flex-1 min-w-0 justify-end">{model}</div>
              {working && stop ? (
                <Button variant="send" aria-label="停止" disabled={disabled} onClick={stop}>
                  <Square />
                </Button>
              ) : (
                <Button aria-label="发送" variant="send" disabled={!ready} onClick={send}>
                  <ArrowUp />
                </Button>
              )}
            </div>
          )}
        />
        {imageError && (
          <p role="alert" className="text-destructive">
            {imageError}
          </p>
        )}
      </div>
      {welcome && (
        <div className="mt-4 grid grid-cols-2 gap-2 text-muted-foreground sm:flex sm:flex-wrap sm:justify-center">
          {suggestions.map(([label, Symbol, value]) => (
            <Button variant="outline" key={label} onClick={() => insert(value)}>
              <Symbol />
              {label}
            </Button>
          ))}
        </div>
      )}
    </div>
  )
}
