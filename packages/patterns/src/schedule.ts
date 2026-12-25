import { useRef } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { api, ApiError, type Schedule } from '@mikka/client'
import { useIntentKey } from './controls'

// The server checks the current version before looking up a run by schedule
// and request ID. Keep only the ID when the outcome is uncertain.
export function useScheduleActions(scope: string, workspace: string) {
  const client = useQueryClient()
  const intents = useIntentKey()
  const unresolved = useRef(new Map<string, string>())
  const storageKey = (id: string) => scope + ':manual-run:' + id
  function clear(id: string, requestId: string) {
    if (unresolved.current.get(id) !== requestId) return
    unresolved.current.delete(id)
    try {
      sessionStorage.removeItem(storageKey(id))
    } catch {
      /* Storage can be disabled by the browser. */
    }
  }
  const change = useMutation({
    mutationFn: ({ item, requestId }: { item: Schedule; requestId?: string; retry?: boolean }) =>
      api.changeSchedule(
        workspace,
        item,
        requestId,
        requestId ?? intents.keyFor('toggle:' + item.id + ':' + item.version + ':' + item.status),
      ),
    onSuccess: (_, { item, requestId }) => {
      if (requestId) clear(item.id, requestId)
      else intents.clear('toggle:' + item.id + ':' + item.version + ':' + item.status)
    },
    onError: (error, { item, requestId, retry }) => {
      // A rejected retry cannot rule out success of an earlier attempt.
      if (requestId && !retry && error instanceof ApiError && error.code === 'scheduleVersionConflict')
        clear(item.id, requestId)
    },
    onSettled: () => client.invalidateQueries({ queryKey: [scope, 'schedules'] }),
  })
  function run(item: Schedule) {
    let prior = unresolved.current.get(item.id)
    try {
      prior ??= sessionStorage.getItem(storageKey(item.id)) ?? undefined
    } catch {
      /* Use the in-memory record. */
    }
    const requestId = prior ?? crypto.randomUUID()
    unresolved.current.set(item.id, requestId)
    try {
      sessionStorage.setItem(storageKey(item.id), requestId)
    } catch {
      /* Keep the ID in memory when storage is unavailable. */
    }
    change.mutate({ item, requestId, retry: !!prior })
  }
  return { ...change, run }
}
