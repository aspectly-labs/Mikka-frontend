import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { cjk } from '@streamdown/cjk'
import { Streamdown, defaultComponents, defaultRehypePlugins, type Components } from 'streamdown/core'
import { Input } from '@mikka/ui'
import type { Chat } from '@mikka/client'
import { CodeBlock } from './code-block'
import { markdownLinks } from './links'

const plugins = { cjk }
const safe = Object.values(defaultRehypePlugins)

function TaskMarker({ checked }: { checked?: boolean }) {
  const { t } = useTranslation('threads')
  return <Input type="checkbox" disabled checked={checked} aria-label={t('Task complete')} />
}

type MarkdownNode = { type: string; tagName?: string; value?: string; children?: MarkdownNode[] }

// Substitute text after Markdown parsing so source titles cannot introduce markup.
function citationLabels(sources: Chat['sources'], taskUnavailable: string, threadUnavailable: string) {
  return () =>
    function visit(node: MarkdownNode) {
      if (node.tagName === 'a' || node.tagName === 'code' || node.tagName === 'pre') return
      if (node.type === 'text' && node.value) {
        node.value = node.value.replace(
          /https?:\/\/[^\s]+|\[\[(issue|run):([\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12})\]\]/gi,
          (raw, kind, id) => {
            if (!kind) return raw
            const source = sources[id.toLowerCase()]
            if (kind.toLowerCase() === 'issue')
              return source?.kind === 'issue' ? source.title : taskUnavailable
            return source?.kind === 'run' ? source.name : threadUnavailable
          },
        )
      }
      node.children?.forEach(visit)
    }
}

export type ResponseProps = {
  children: string
  sources?: Chat['sources']
  streaming?: boolean
  allowInteractive?: boolean
}

export default function MessageResponse({
  children,
  sources,
  streaming,
  allowInteractive = true,
}: ResponseProps) {
  const { t } = useTranslation('threads')
  const task = t('Task unavailable')
  const thread = t('Thread unavailable')
  const rehypePlugins = useMemo(
    () => (sources ? [...safe, citationLabels(sources, task, thread)] : safe),
    [sources, task, thread],
  )
  const components = useMemo<Components>(
    () => ({
      ...markdownLinks,
      input: TaskMarker,
      code: (props) => {
        if (!('data-block' in props)) return <defaultComponents.code>{props.children}</defaultComponents.code>
        const language = props.className?.match(/(?:^|\s)language-(\S+)/)?.[1] ?? ''
        const text = typeof props.children === 'string' ? props.children : ''
        return (
          <CodeBlock
            code={text.replace(/\r?\n$/, '')}
            language={language}
            streaming={Boolean(streaming)}
            allowInteractive={allowInteractive}
          />
        )
      },
    }),
    [streaming, allowInteractive],
  )

  return (
    <Streamdown
      mode={streaming ? 'streaming' : 'static'}
      isAnimating={!!streaming}
      dir="auto"
      skipHtml
      components={components}
      controls={false}
      plugins={plugins}
      rehypePlugins={rehypePlugins}
    >
      {children}
    </Streamdown>
  )
}
