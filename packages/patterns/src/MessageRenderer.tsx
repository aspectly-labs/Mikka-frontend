import { lazy, Suspense, useState } from 'react'
import { Check, Copy, Wrench } from 'lucide-react'
import { api, type Message } from '@mikka/client'
import { Logo, Icon } from './controls'
const Markdown = lazy(() => import('react-markdown'))
export function MessageRenderer({
  item,
  name,
}: {
  item: Pick<Message, 'id' | 'from' | 'text' | 'tools' | 'images' | 'pending'>
  name: string
}) {
  const [copied, setCopied] = useState(false)
  const [failed, setFailed] = useState(false)
  if (item.from === 'person')
    return (
      <div className="message-user ml-auto max-w-5/6 w-fit rounded-2xl bg-muted px-4 py-3 whitespace-pre-wrap wrap-anywhere text-base">
        {!!item.images &&
          (item.id
            ? Array.from({ length: item.images }, (_, i) => (
                <img
                  key={i}
                  loading="lazy"
                  className="mb-2 max-h-56 rounded-lg"
                  alt={'图片 ' + (i + 1)}
                  src={api.image(item.id!, i)}
                />
              ))
            : '图片 × ' + item.images + '\n')}
        {item.text}
        {item.pending && <small> · 排队中</small>}
      </div>
    )
  if (item.from === 'event')
    return item.text ? <p className="text-sm text-muted-foreground">{item.text}</p> : null
  return (
    <article className="min-w-0">
      <div className="mb-3 flex items-center gap-2 font-semibold">
        <Logo />
        {name}
      </div>
      {item.tools.map((tool, i) => (
        <p key={i} className="flex items-center gap-2 text-muted-foreground my-2">
          <Wrench />
          {tool}
        </p>
      ))}
      <div className="message">
        <Suspense fallback={item.text}>
          <Markdown
            skipHtml
            components={{
              img: () => null,
              a: ({ href, children }) =>
                /^https?:\/\//.test(href ?? '') ? (
                  <a href={href} target="_blank" rel="noopener noreferrer">
                    {children}
                  </a>
                ) : (
                  <span>{children}</span>
                ),
            }}
          >
            {item.text}
          </Markdown>
        </Suspense>
      </div>
      {item.text && (
        <Icon
          label={copied ? '已复制' : '复制回复'}
          action={() => {
            navigator.clipboard.writeText(item.text).then(
              () => {
                setCopied(true)
                setTimeout(() => setCopied(false), 1500)
              },
              () => setFailed(true),
            )
          }}
        >
          {copied ? <Check /> : <Copy />}
        </Icon>
      )}
      {failed && <span role="alert">复制失败</span>}
    </article>
  )
}
