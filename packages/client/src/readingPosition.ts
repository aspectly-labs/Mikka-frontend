import * as z from 'zod/mini'

const position = z.tuple([z.string(), z.number()])

export function readPosition(key: string) {
  try {
    const value = sessionStorage.getItem(key)
    return value ? position.safeParse(JSON.parse(value)).data : undefined
  } catch {
    // boundary-fallback: storage can be blocked or contain malformed JSON.
    return undefined
  }
}

export function savePosition(key: string, anchor?: [string, number]) {
  try {
    if (anchor) sessionStorage.setItem(key, JSON.stringify(anchor))
    else sessionStorage.removeItem(key)
  } catch {
    // boundary-fallback: blocked or full storage leaves the default live edge.
  }
}
