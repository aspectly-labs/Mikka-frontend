import { useMemo, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Input } from '@mikka/ui'
import { ArrowDown, ArrowUp, ArrowUpDown, FileSpreadsheet } from 'lucide-react'
import { formatArtifactTimestamp } from './artifactHelpers'
import { ViewerHeader } from './WorkAreaViewerHeader'
import {
  detectNumericColumns,
  filterAndSortTabularRows,
  parseTabularData,
  type TabularSort,
} from './workAreaModel'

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
    <div
      data-slot="work-area-table-wrap"
      role="region"
      tabIndex={0}
      aria-label={title}
      className="work-area-table-wrap capy-scroll rounded-lg border bg-card"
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
                {headers.map((_, colIdx) => (
                  <td key={colIdx} data-numeric={numericColumns[colIdx] ? 'true' : undefined}>
                    {row[colIdx] ?? ''}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  )
}

export function CsvTableViewer({
  title,
  content,
  delimiter,
  updatedAt,
  downloadUrl,
  actions,
  onOpenDrawer,
}: {
  title: string
  content: string
  delimiter?: ',' | '\t'
  updatedAt?: string | null
  downloadUrl?: string | null
  actions?: ReactNode
  onOpenDrawer?: () => void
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
  const rowBadge = query.trim()
    ? t('{{shown, number}} / {{total, number}} rows', {
        shown: visibleRows.length,
        total: parsed.rows.length,
      })
    : t('{{count, number}} rows', { count: parsed.rows.length })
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
    <section data-slot="work-area-csv-viewer" className="flex flex-col gap-2">
      <ViewerHeader
        icon={<FileSpreadsheet aria-hidden="true" />}
        title={title}
        meta={
          <>
            <span className="rounded-md bg-muted px-1.5 py-0.5 tabular-nums text-foreground">{rowBadge}</span>
            {updatedAt && (
              <span className="shrink-0 tabular-nums text-muted-foreground">
                {formatArtifactTimestamp(updatedAt)}
              </span>
            )}
          </>
        }
        copyText={content}
        downloadUrl={downloadUrl}
        actions={actions}
        onOpenDrawer={onOpenDrawer}
      />
      {parsed.headers.length === 0 ? (
        <p className="rounded-lg border bg-card p-4 text-center text-xs text-muted-foreground">
          {t('No tabular data')}
        </p>
      ) : (
        <>
          <Input
            type="search"
            aria-label={t('Filter table rows')}
            placeholder={t('Filter rows…')}
            maxLength={120}
            value={query}
            onChange={(event) => setQuery(event.currentTarget.value)}
          />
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
