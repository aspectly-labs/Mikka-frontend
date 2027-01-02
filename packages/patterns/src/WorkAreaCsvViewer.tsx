import { useMemo, useState, type ReactNode } from 'react'
import { TableViewport } from './TableViewport'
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
  return (
    <TableViewport title={title}>
      <table className="work-area-table w-full text-left text-xs">
        <caption className="sr-only">{title}</caption>
        <thead className="sticky top-0 z-10 bg-muted">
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
                  className="border-b border-r p-0 font-medium text-muted-foreground last:border-r-0"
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
            rows.map((row, rowIdx) => {
              const last = rowIdx === rows.length - 1
              return (
                <tr key={rowIdx}>
                  {headers.map((_, colIdx) => {
                    const value = row[colIdx] ?? ''
                    const numeric = numericColumns[colIdx]
                    const cellTitle = value.length > 48 ? value : undefined
                    if (numeric && last)
                      return (
                        <td
                          key={colIdx}
                          data-numeric="true"
                          title={cellTitle}
                          className="max-w-xs truncate border-r px-2.5 py-1.5 text-right align-top tabular-nums whitespace-nowrap text-foreground last:border-r-0"
                        >
                          {value}
                        </td>
                      )
                    if (numeric)
                      return (
                        <td
                          key={colIdx}
                          data-numeric="true"
                          title={cellTitle}
                          className="max-w-xs truncate border-b border-r px-2.5 py-1.5 text-right align-top tabular-nums whitespace-nowrap text-foreground last:border-r-0"
                        >
                          {value}
                        </td>
                      )
                    if (last)
                      return (
                        <td
                          key={colIdx}
                          title={cellTitle}
                          className="max-w-xs truncate border-r px-2.5 py-1.5 align-top whitespace-nowrap text-foreground last:border-r-0"
                        >
                          {value}
                        </td>
                      )
                    return (
                      <td
                        key={colIdx}
                        title={cellTitle}
                        className="max-w-xs truncate border-b border-r px-2.5 py-1.5 align-top whitespace-nowrap text-foreground last:border-r-0"
                      >
                        {value}
                      </td>
                    )
                  })}
                </tr>
              )
            })
          )}
        </tbody>
      </table>
    </TableViewport>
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
