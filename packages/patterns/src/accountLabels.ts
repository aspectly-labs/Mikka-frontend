import type { ModelChoice } from '@mikka/client'

// Group before filtering. One account can offer several models, in any order.
export function accountSuffixes<T>(
  items: readonly T[],
  label: (item: T) => string | undefined,
  id: (item: T) => string,
  minimum = 6,
  separator = ' …',
) {
  const groups = new Map<string | undefined, Set<string>>()
  for (const item of items) {
    const name = label(item)
    const ids = groups.get(name) ?? new Set<string>()
    ids.add(id(item))
    groups.set(name, ids)
  }
  return (item: T) => {
    const name = label(item)
    const ids = groups.get(name)!
    if (name && ids.size === 1) return ''
    const value = id(item)
    let length = minimum
    for (const other of ids) {
      if (value === other) continue
      while (value.slice(-length) === other.slice(-length)) length++
    }
    return separator + value.slice(-length)
  }
}

export function pickerLabels<T>(items: readonly T[], label: (item: T) => string, id: (item: T) => string) {
  const suffix = accountSuffixes(items, label, id)
  return (item: T) => label(item) + suffix(item)
}

export function workerAccount(source: ModelChoice['source']) {
  if (source.kind === 'local_cli') return source.kind
  return source.kind + ':' + (source.kind === 'api_key' ? source.keyId : source.connectionId)
}

export function modelAccountSuffixes(items: { source: ModelChoice['source']; accountLabel?: string }[]) {
  return accountSuffixes(
    items,
    (item) => item.accountLabel,
    ({ source }) => workerAccount(source),
  )
}
