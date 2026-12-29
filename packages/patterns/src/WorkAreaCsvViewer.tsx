import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Input } from '@mikka/ui'
import { ArrowDown, ArrowUp, ArrowUpDown, FileSpreadsheet, Search, X } from 'lucide-react'
import { Icon } from './controls'
import { ViewerHeader } from './WorkAreaViewerHeader'
import {
  detectNumericColumns,
  filterAndSortTabularRows,
  parseTabularData,
  type TabularSort,
} from './workAreaTabular'

function useTableHorizontalOverflow(
  wrapRef: RefObject<HTMLDivElement | null>,
  colCount: number,
  rowCount: number,
) {
  const [overflow, setOverflow] = useState({ start: false, end: false })

  useEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const measure = () => {
      const offset = Math.abs(el.scrollLeft)
      const start = offset > 1
      const end = el.scrollWidth - el.clientWidth - offset > 1
      setOverflow((prev) => (prev.start === start && prev.end === end ? prev : { start, end }))
    }
    measure()
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null
    observer?.observe(el)
    el.addEventListener('scroll', measure, { passive: true })
    return () => {
      observer?.disconnect()
      el.removeEventListener('scroll', measure)
    }
  }, [wrapRef, colCount, rowCount])

  return overflow
}

function CsvDataTable({
  title,
  headers,
  rows,
  numericColumns,
  sort,
  onToggleSort,
}: {
  title: string
  headers: readonly string[]
  rows: readonly (readonly string[])[]
  numericColumns: readonly boolean[]
  sort: TabularSort
  onToggleSort: (column: number) => void
}) {
  const { t } = useTranslation('inspector')
  const wrapRef = useRef<HTMLDivElement>(null)
  const overflow = useTableHorizontalOverflow(wrapRef, headers.length, rows.length)
  return (
    <div
      data-slot="work-area-table-shell"
      data-more-start={overflow.start || undefined}
      data-more-end={overflow.end || undefined}
      className="work-area-table-shell relative bg-card"
    >
      <div
        ref={wrapRef}
        data-slot="work-area-table-wrap"
        role="region"
        tabIndex={0}
        aria-label={title}
        className="work-area-table-wrap capy-scroll capy-scroll-x bg-card"
      >
        <table className="work-area-table">
          <caption className="sr-only">{title}</caption>
          <thead>
            <tr>
              {headers.map((header, colIdx) => {
                const active = sort?.column === colIdx
                const ariaSort = active ? (sort.direction === 'asc' ? 'ascending' : 'descending') : undefined
                return (
                  <th
                    key={colIdx}
                    scope="col"
                    aria-sort={ariaSort}
                    data-numeric={numericColumns[colIdx] ? 'true' : undefined}
                  >
                    <Button variant="ghost" title={t('Sortable')} onClick={() => onToggleSort(colIdx)}>
                      <span className="truncate">{header || String(colIdx + 1)}</span>
                      {active ? (
                        sort.direction === 'asc' ? (
                          <ArrowUp aria-hidden="true" />
                        ) : (
                          <ArrowDown aria-hidden="true" />
                        )
                      ) : (
                        <ArrowUpDown aria-hidden="true" />
                      )}
                    </Button>
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={headers.length} className="p-4 text-center text-muted-foreground">
                  {t('No matching rows')}
                </td>
              </tr>
            ) : (
              rows.map((row, rowIdx) => (
                <tr key={rowIdx}>
                  {headers.map((_, colIdx) => {
                    const value = row[colIdx] ?? ''
                    return (
                      <td
                        key={colIdx}
                        data-numeric={numericColumns[colIdx] ? 'true' : undefined}
                        title={value.length > 48 ? value : undefined}
                      >
                        {value}
                      </td>
                    )
                  })}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function CsvFilterBar({
  query,
  rowBadge,
  colBadge,
  onQueryChange,
}: {
  query: string
  rowBadge: string
  colBadge: string
  onQueryChange: (next: string) => void
}) {
  const { t } = useTranslation('inspector')
  return (
    <div
      data-slot="work-area-csv-toolbar"
      className="work-area-csv-toolbar flex flex-wrap items-center justify-between gap-2 border-b bg-muted/20 px-3 py-2"
    >
      <div className="work-area-search-wrap flex min-w-0 flex-1 items-center gap-1.5">
        <span aria-hidden="true" className="work-area-search-icon inline-flex shrink-0 text-muted-foreground">
          <Search aria-hidden="true" />
        </span>
        <Input
          type="search"
          aria-label={t('Filter table rows')}
          placeholder={t('Filter rows…')}
          maxLength={120}
          value={query}
          onChange={(event) => onQueryChange(event.currentTarget.value)}
        />
        {query && (
          <Icon label={t('Clear filter')} action={() => onQueryChange('')}>
            <X aria-hidden="true" />
          </Icon>
        )}
      </div>
      <div
        data-slot="work-area-csv-summary"
        className="flex shrink-0 items-center gap-1.5 text-xs tabular-nums text-muted-foreground"
      >
        <span>{rowBadge}</span>
        <span aria-hidden="true">·</span>
        <span>{colBadge}</span>
      </div>
    </div>
  )
}

export function CsvTableViewer({
  title,
  content,
  delimiter,
  subtitle,
  meta,
  downloadUrl,
  actions,
}: {
  title: string
  content: string
  delimiter?: ',' | '\t'
  subtitle?: ReactNode
  meta?: ReactNode
  downloadUrl?: string | null
  actions?: ReactNode
}) {
  const { t } = useTranslation('inspector')
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<TabularSort>(null)
  const parsed = useMemo(() => parseTabularData(content, delimiter), [content, delimiter])
  const numericColumns = useMemo(
    () => detectNumericColumns(parsed.headers, parsed.rows),
    [parsed.headers, parsed.rows],
  )
  const visibleRows = useMemo(
    () => filterAndSortTabularRows(parsed.rows, query, sort, numericColumns),
    [parsed.rows, query, sort, numericColumns],
  )
  const formatBadge = parsed.delimiter === '\t' ? t('TSV') : t('CSV')
  const rowBadge = query.trim()
    ? t('{{shown, number}} / {{total, number}} rows', {
        shown: visibleRows.length,
        total: parsed.rows.length,
      })
    : t('{{count, number}} rows', { count: parsed.rows.length })
  const colBadge = t('{{count, number}} cols', { count: parsed.headers.length })
  const sortStatus =
    sort && parsed.headers[sort.column] !== undefined
      ? t(sort.direction === 'asc' ? 'Sorted by {{column}}, ascending' : 'Sorted by {{column}}, descending', {
          column: parsed.headers[sort.column] || String(sort.column + 1),
        })
      : ''

  function toggleSort(column: number) {
    setSort((prev) =>
      prev && prev.column === column
        ? { column, direction: prev.direction === 'asc' ? 'desc' : 'asc' }
        : { column, direction: 'asc' },
    )
  }

  return (
    <section
      data-slot="work-area-csv-viewer"
      className="flex flex-col overflow-hidden rounded-lg border bg-card"
    >
      <ViewerHeader
        icon={<FileSpreadsheet aria-hidden="true" />}
        title={title}
        subtitle={subtitle}
        previewKind="csv"
        meta={
          <>
            <span
              data-slot="artifact-kind-badge"
              className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-xs text-foreground"
            >
              {formatBadge}
            </span>
            {meta}
          </>
        }
        copyText={content}
        downloadUrl={downloadUrl}
        actions={actions}
      />
      {parsed.headers.length === 0 ? (
        <p className="p-5 text-center text-xs text-muted-foreground">{t('No tabular data')}</p>
      ) : (
        <>
          <CsvFilterBar query={query} rowBadge={rowBadge} colBadge={colBadge} onQueryChange={setQuery} />
          <span role="status" className="sr-only">
            {sortStatus}
          </span>
          <CsvDataTable
            title={title}
            headers={parsed.headers}
            rows={visibleRows}
            numericColumns={numericColumns}
            sort={sort}
            onToggleSort={toggleSort}
          />
        </>
      )}
    </section>
  )
}
