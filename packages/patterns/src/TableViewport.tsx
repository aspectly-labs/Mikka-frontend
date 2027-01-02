import type { ReactNode } from 'react'

// Watch both the available space and the table itself. Replacing one cell
// or loading a font can introduce overflow without changing the row count.
function trackOverflow(viewport: HTMLDivElement | null) {
  const shell = viewport?.parentElement
  if (!viewport || !shell) return
  const measure = () => {
    const offset = Math.abs(viewport.scrollLeft)
    shell.toggleAttribute('data-more-start', offset > 1)
    shell.toggleAttribute('data-more-end', viewport.scrollWidth - viewport.clientWidth - offset > 1)
  }
  const observer = new ResizeObserver(measure)
  observer.observe(viewport)
  if (viewport.firstElementChild) observer.observe(viewport.firstElementChild)
  viewport.addEventListener('scroll', measure, { passive: true })
  measure()
  return () => {
    observer.disconnect()
    viewport.removeEventListener('scroll', measure)
  }
}

export function TableViewport({
  title,
  preview,
  children,
}: {
  title: string
  preview?: boolean
  children: ReactNode
}) {
  return (
    <div data-slot="work-area-table-shell" className="work-area-table-shell relative bg-card">
      {preview ? (
        <div
          ref={trackOverflow}
          data-slot="inbox-csv-preview"
          role="region"
          tabIndex={0}
          aria-label={title}
          className="capy-scroll-x overflow-x-auto rounded-lg border bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        >
          {children}
        </div>
      ) : (
        <div
          ref={trackOverflow}
          data-slot="work-area-table-wrap"
          role="region"
          tabIndex={0}
          aria-label={title}
          className="capy-scroll-x bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        >
          {children}
        </div>
      )}
    </div>
  )
}
