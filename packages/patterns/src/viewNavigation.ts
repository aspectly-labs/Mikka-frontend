import type { RefObject } from 'react'
import { useRouter } from '@tanstack/react-router'
import { api, serverLink } from '@mikka/client'

export type OpenView = (
  target: string | { threadId: string; inspectPull?: boolean } | { runId: string },
) => Promise<void>

export function useViewLink() {
  const router = useRouter()
  return (view: string) => serverLink(router.buildLocation({ to: '/', search: { view } }).publicHref)
}

export function linkId(value: unknown) {
  if (typeof value === 'string' && /^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(value))
    return value.toLowerCase()
}

export function linkedResource(search: Record<string, unknown>) {
  const bot = linkId(search.bot)
  const directoryId = linkId(search.thread)
  const artifact = linkId(search.artifact)
  if (directoryId) return { view: 'threads', directoryId }
  if (artifact) return { view: 'home', artifact }
  if (bot) return { view: 'bot:' + bot }
  if (linkId(search.issue)) return { view: 'tasks' }
  if (search.section === 'automations' || linkId(search.automation)) return { view: 'automations' }
  if (search.topup === 'success' || search.topup === 'cancelled') return { view: 'settings', billing: true }
}

export function openView(
  selection: RefObject<number>,
  show: (view: string, inspectPull?: boolean) => void,
): OpenView {
  return async (target) => {
    const request = ++selection.current
    const view =
      typeof target === 'string'
        ? target
        : 'thread:' + ('threadId' in target ? target.threadId : await api.resolveThreadId(target.runId))
    if (request !== selection.current) return
    if (typeof target !== 'string' && 'threadId' in target && target.inspectPull) show(view, true)
    else show(view)
  }
}
