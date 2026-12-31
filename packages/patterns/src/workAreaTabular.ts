export type ParsedTabularData = {
  headers: string[]
  rows: string[][]
  delimiter: ',' | '\t'
}

export type TabularSort = {
  column: number
  direction: 'asc' | 'desc'
} | null

function detectDelimiter(text: string): ',' | '\t' {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? ''
  const tabs = (firstLine.match(/\t/g) ?? []).length
  const commas = (firstLine.match(/,/g) ?? []).length
  return tabs > 0 && tabs >= commas ? '\t' : ','
}

function parseDelimitedRecords(source: string, delimiter: string, maxRows = Infinity): string[][] {
  const records: string[][] = []
  let row: string[] = []
  let cell = ''
  let inQuotes = false
  const flushRow = () => {
    row.push(cell)
    if (row.some((value) => value.trim() !== '')) records.push(row)
    row = []
    cell = ''
  }
  for (let i = 0; i < source.length; i++) {
    const ch = source[i]
    if (inQuotes) {
      if (ch === '"' && source[i + 1] === '"') {
        cell += '"'
        i++
      } else if (ch === '"') inQuotes = false
      else cell += ch
    } else if (ch === '"' && !cell) inQuotes = true
    else if (ch === delimiter) {
      row.push(cell)
      cell = ''
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && source[i + 1] === '\n') i++
      flushRow()
      if (records.length >= maxRows) return records
    } else cell += ch
  }
  if (cell || row.length) flushRow()
  return records
}

export function parseCsvPreview(text: string, delimiter = ',', maxRows = 40): string[][] {
  return parseDelimitedRecords(text, delimiter, maxRows)
}

export function parseTabularData(raw: string, explicitDelimiter?: ',' | '\t'): ParsedTabularData {
  const cleaned = raw.replace(/^\uFEFF/, '')
  const delimiter = explicitDelimiter ?? detectDelimiter(cleaned)
  if (!cleaned.trim()) return { headers: [], rows: [], delimiter }
  const records = parseDelimitedRecords(cleaned, delimiter)
  if (records.length === 0) return { headers: [], rows: [], delimiter }
  const width = records.reduce((max, record) => Math.max(max, record.length), 0)
  const headers = Array.from({ length: width }, (_, idx) => (records[0][idx] ?? '').trim())
  const rows = records
    .slice(1)
    .map((record) => Array.from({ length: width }, (_, idx) => (record[idx] ?? '').trim()))
  return { headers, rows, delimiter }
}

const NUMERIC_CELL_RE = /^[+-]?(?:\$)?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?%?$/

export function parseNumericValue(value: string): number | null {
  const trimmed = value.trim()
  if (!trimmed || !NUMERIC_CELL_RE.test(trimmed)) return null
  const normalized = trimmed.replace(/[$,%]/g, '')
  const parsed = Number(normalized)
  return Number.isFinite(parsed) ? parsed : null
}

export function detectNumericColumns(
  headers: readonly string[],
  rows: readonly (readonly string[])[],
): boolean[] {
  return headers.map((_, col) => {
    let seenNonEmpty = false
    for (const row of rows) {
      const cell = (row[col] ?? '').trim()
      if (!cell) continue
      seenNonEmpty = true
      if (parseNumericValue(cell) === null) return false
    }
    return seenNonEmpty
  })
}

const naturalCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

export function filterAndSortTabularRows(
  rows: readonly (readonly string[])[],
  query: string,
  sort: TabularSort,
  numericColumns?: readonly boolean[],
): string[][] {
  const needle = query.trim().toLowerCase()
  const filtered = (
    needle ? rows.filter((row) => row.some((cell) => cell.toLowerCase().includes(needle))) : rows
  ).map((row) => [...row])
  if (!sort) return filtered
  const { column, direction } = sort
  const factor = direction === 'asc' ? 1 : -1
  const numeric = Boolean(numericColumns?.[column])
  return filtered.sort((a, b) => {
    const left = (a[column] ?? '').trim()
    const right = (b[column] ?? '').trim()
    if (!left && !right) return 0
    if (!left) return 1
    if (!right) return -1
    if (numeric) {
      const leftNum = parseNumericValue(left)
      const rightNum = parseNumericValue(right)
      if (leftNum !== null && rightNum !== null) return (leftNum - rightNum) * factor
    }
    return naturalCollator.compare(left, right) * factor
  })
}
