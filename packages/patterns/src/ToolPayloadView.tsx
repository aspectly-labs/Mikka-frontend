import { useTranslation } from 'react-i18next'
import type { ThreadPlanItem } from '@mikka/client'
import { Button } from '@mikka/ui'
import { Check, Copy } from 'lucide-react'
import { parseUnifiedDiff, type DiffLine, type ParsedDiffFile } from './diffParsing'
import { PlanItemsList } from './ThreadPlanChecklist'
import { formatToolPayload, type ToolCallItem } from './toolCallHelpers'
import { UnifiedDiffLine } from './UnifiedDiffLine'
import { useCopyFeedback } from './useCopyFeedback'

const SHELL_TOOLS = new Set(['bash', 'shell', 'exec_command', 'run_tests'])
const PATCH_TOOLS = new Set(['edit', 'edit_file', 'str_replace', 'apply_patch'])
const PLAN_TOOLS = new Set(['todowrite', 'update_plan', 'taskcreate', 'taskupdate'])

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function normalizePlanStatus(value: unknown): ThreadPlanItem['status'] {
  const raw = typeof value === 'string' ? value.toLowerCase() : ''
  if (raw === 'completed' || raw === 'done') return 'completed'
  if (raw === 'in_progress' || raw === 'inprogress') return 'in_progress'
  return 'pending'
}

export type ShellPayload = {
  command?: string
  outputText?: string
  exitCode?: number
}

export function extractShellPayload(item: ToolCallItem): ShellPayload | null {
  if (!SHELL_TOOLS.has(item.name.toLowerCase())) return null
  const args = asRecord(item.args)
  const rawCommand =
    typeof item.args === 'string'
      ? item.args
      : typeof args?.command === 'string'
        ? args.command
        : typeof args?.cmd === 'string'
          ? args.cmd
          : undefined
  const command = rawCommand?.trim() || undefined
  let outputText: string | undefined
  let exitCode: number | undefined
  if (typeof item.output === 'string') {
    outputText = item.output
  } else if (item.output !== undefined) {
    const out = asRecord(item.output)
    if (out) {
      if (typeof out.exitCode === 'number' && Number.isFinite(out.exitCode)) exitCode = out.exitCode
      if (typeof out.output === 'string' && out.output.length > 0) {
        outputText = out.output
      } else {
        const chunks = [out.stdout, out.stderr].filter(
          (part): part is string => typeof part === 'string' && part.length > 0,
        )
        if (chunks.length) outputText = chunks.join('\n')
        else if (
          Object.keys(out).some(
            (key) => key !== 'exitCode' && out[key] !== undefined && out[key] !== null && out[key] !== '',
          )
        ) {
          outputText = formatToolPayload(out)
        }
      }
    } else {
      outputText = formatToolPayload(item.output)
    }
  }
  if (!command && outputText === undefined && exitCode === undefined) return null
  return { command, outputText, exitCode }
}

export function extractPatchPayload(item: ToolCallItem): ParsedDiffFile[] | null {
  if (!PATCH_TOOLS.has(item.name.toLowerCase())) return null
  const args = asRecord(item.args)
  if (!args) return null
  const explicitPath =
    (typeof args.file_path === 'string' && args.file_path.trim()) ||
    (typeof args.path === 'string' && args.path.trim()) ||
    ''
  const rawDiff =
    typeof args.patch === 'string' ? args.patch : typeof args.diff === 'string' ? args.diff : undefined
  if (rawDiff) {
    const parsed = parseUnifiedDiff(rawDiff, explicitPath || undefined)
    if (parsed.length === 1 && explicitPath) return [{ ...parsed[0], path: explicitPath }]
    if (parsed.length) return parsed
  }
  const oldStr =
    typeof args.old_string === 'string'
      ? args.old_string
      : typeof args.oldText === 'string'
        ? args.oldText
        : undefined
  const newStr =
    typeof args.new_string === 'string'
      ? args.new_string
      : typeof args.newText === 'string'
        ? args.newText
        : undefined
  if (oldStr === undefined || newStr === undefined) return null
  const oldLines = oldStr ? oldStr.split(/\r?\n/) : []
  const newLines = newStr ? newStr.split(/\r?\n/) : []
  const lines: DiffLine[] = [
    ...oldLines.map((text, idx): DiffLine => ({ kind: 'remove', text, oldLine: idx + 1 })),
    ...newLines.map((text, idx): DiffLine => ({ kind: 'add', text, newLine: idx + 1 })),
  ]
  if (!lines.length) return null
  return [
    {
      path: explicitPath || item.summary || '',
      additions: newLines.length,
      deletions: oldLines.length,
      hunks: [{ header: '', lines }],
    },
  ]
}

export function extractPlanPayload(item: ToolCallItem): ThreadPlanItem[] | null {
  if (!PLAN_TOOLS.has(item.name.toLowerCase())) return null
  const args = asRecord(item.args)
  if (!args) return null
  const list = Array.isArray(args.todos) ? args.todos : Array.isArray(args.plan) ? args.plan : null
  if (list) {
    const items: ThreadPlanItem[] = []
    for (let i = 0; i < list.length; i++) {
      const entry = asRecord(list[i])
      const text =
        (typeof entry?.content === 'string' && entry.content.trim()) ||
        (typeof entry?.step === 'string' && entry.step.trim()) ||
        (typeof entry?.text === 'string' && entry.text.trim()) ||
        ''
      if (!text) continue
      items.push({
        id: typeof entry?.id === 'string' && entry.id ? entry.id : String(i),
        text,
        status: normalizePlanStatus(entry?.status),
      })
    }
    return items.length ? items : null
  }
  const subject = typeof args.subject === 'string' ? args.subject.trim() : ''
  if (!subject) return null
  return [
    {
      id: typeof args.taskId === 'string' && args.taskId ? args.taskId : '0',
      text: subject,
      status: normalizePlanStatus(args.status),
    },
  ]
}

function ShellToolBlock({ payload }: { payload: ShellPayload }) {
  const { t } = useTranslation('threads')
  const { state, statusText, copy } = useCopyFeedback()
  const copied = state === 'copied'
  const failed = state === 'failed'
  const copyTarget = payload.outputText ?? payload.command ?? ''
  const copyLabel = payload.outputText !== undefined ? t('Copy output') : t('Copy arguments')
  const nonZero = payload.exitCode !== undefined && payload.exitCode !== 0

  return (
    <div
      data-slot="tool-terminal"
      data-copied={copied ? '' : undefined}
      data-failed={failed ? '' : undefined}
      className="tool-payload copyable overflow-hidden rounded-lg border border-border/75 bg-muted/35"
    >
      <div className="tool-payload-header flex items-center justify-between gap-2 border-b border-border/60 bg-card/70 px-2.5 py-1 text-xs text-muted-foreground">
        <code className="min-w-0 flex-1 truncate font-mono text-foreground">
          {payload.command ? '$ ' + payload.command : t('Output')}
        </code>
        <div className="flex shrink-0 items-center gap-1.5">
          {nonZero && (
            <span data-slot="tool-exit-code" className="shrink-0 font-mono font-medium text-destructive">
              exit {payload.exitCode}
            </span>
          )}
          {copyTarget && (
            <span className="copy">
              <span
                role="status"
                data-failed={failed ? '' : undefined}
                className="text-xs text-muted-foreground data-failed:text-destructive"
              >
                {statusText}
              </span>
              <Button
                variant="icon"
                aria-label={copyLabel}
                title={copyLabel}
                onClick={() => void copy(copyTarget)}
              >
                {copied ? (
                  <span className="inline-flex items-center text-status-success">
                    <Check aria-hidden="true" />
                  </span>
                ) : (
                  <Copy aria-hidden="true" />
                )}
              </Button>
            </span>
          )}
        </div>
      </div>
      {payload.outputText && (
        <pre
          data-slot="code-block-scroll"
          tabIndex={0}
          className="capy-scroll-x m-0 max-h-80 font-mono text-xs leading-5 text-foreground"
        >
          <code className="block min-w-max px-2.5 py-2">{payload.outputText}</code>
        </pre>
      )}
    </div>
  )
}

export function renderRichToolPayload(item: ToolCallItem) {
  const shell = extractShellPayload(item)
  if (shell) return <ShellToolBlock payload={shell} />
  const patches = extractPatchPayload(item)
  if (patches) {
    return (
      <div data-slot="tool-patch" className="flex flex-col gap-2 text-xs">
        {patches.map((patch, idx) => (
          <div
            key={patch.path + ':' + idx}
            data-slot="tool-patch-file"
            className="flex flex-col overflow-hidden rounded-lg border border-border/75 bg-card"
          >
            {(patch.path || patch.additions > 0 || patch.deletions > 0) && (
              <div className="flex items-center justify-between gap-2 bg-card/70 px-2.5 py-1 text-xs">
                <span className="min-w-0 truncate font-mono font-medium text-foreground">{patch.path}</span>
                <span className="inline-flex shrink-0 items-center gap-1 font-medium tabular-nums">
                  {!!patch.additions && <span className="text-diff-add-fg">+{patch.additions}</span>}
                  {!!patch.deletions && <span className="text-diff-remove-fg">-{patch.deletions}</span>}
                </span>
              </div>
            )}
            {patch.hunks.map((hunk, hunkIdx) => (
              <div
                key={hunk.header + ':' + hunkIdx}
                data-slot="diff-hunk"
                data-diff-hunk="unified"
                className="flex flex-col border-t"
              >
                {hunk.header && (
                  <div className="border-b bg-sidebar px-3 py-1 text-xs text-muted-foreground">
                    <code className="block truncate">{hunk.header}</code>
                  </div>
                )}
                {hunk.lines.length > 0 && (
                  <div
                    tabIndex={0}
                    className="capy-scroll-x font-mono text-xs leading-5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                  >
                    {hunk.lines.map((line, lineIdx) => (
                      <UnifiedDiffLine key={lineIdx} line={line} />
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        ))}
      </div>
    )
  }
  const planItems = extractPlanPayload(item)
  if (planItems) {
    return (
      <div data-slot="tool-plan" className="rounded-lg border border-border/75 bg-card p-2">
        <PlanItemsList items={planItems} slot="tool-plan-items" />
      </div>
    )
  }
  return null
}
