import { Suspense } from 'react'
import { Check, Copy } from 'lucide-react'
import { CodeBlock as StreamdownCodeBlock, useIsCodeFenceIncomplete } from 'streamdown/core'
import { useTranslation } from 'react-i18next'
import { Button } from '@mikka/ui'
import { LazyRichHtmlPreview } from '../lazyGenUi'
import { useCopyFeedback } from '../useCopyFeedback'

export const resolveRichPreviewKind = (language: string): 'html' | 'svg' | null => {
  const n = language.trim().toLowerCase()
  return n === 'html' || n === 'htm' ? 'html' : n === 'svg' ? 'svg' : null
}

export function CodeBlock({
  code,
  language,
  streaming = false,
  allowInteractive = true,
}: {
  code: string
  language: string
  streaming?: boolean
  allowInteractive?: boolean
}) {
  const { t } = useTranslation('threads')
  const { state, statusText, copy } = useCopyFeedback()
  const incomplete = useIsCodeFenceIncomplete()
  const label = language ? t('Copy {{language}} code', { language }) : t('Copy code')
  const plain = (
    <div
      data-slot="code-block"
      data-copied={state === 'copied' ? '' : undefined}
      data-failed={state === 'failed' ? '' : undefined}
    >
      <StreamdownCodeBlock
        language={language}
        code={code}
        isIncomplete={incomplete}
        tabIndex={0}
        data-slot="code-block-scroll"
        aria-label={language || t('Code')}
      >
        <span role="status" className="text-xs text-muted-foreground">
          {statusText}
        </span>
        <Button variant="icon" aria-label={label} title={label} onClick={() => void copy(code)}>
          {state === 'copied' ? <Check aria-hidden /> : <Copy aria-hidden />}
        </Button>
      </StreamdownCodeBlock>
    </div>
  )
  const kind = resolveRichPreviewKind(language)
  if (!kind || streaming || incomplete || !code.trim()) return plain
  return (
    <Suspense fallback={plain}>
      <LazyRichHtmlPreview kind={kind} source={code} allowInteractive={allowInteractive} codeView={plain} />
    </Suspense>
  )
}
