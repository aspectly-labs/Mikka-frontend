import { useTranslation } from 'react-i18next'
import { Button } from '@mikka/ui'
import { artifactDisplayKindLabel, formatArtifactTitle } from './artifactHelpers'
import { previewKindIcon } from './WorkAreaTabs'
import { inferArtifactPreviewKind, type ArtifactListRow } from './workAreaModel'

export function ArtifactSummaryRows({
  items,
  slot,
  onSelect,
}: {
  items: readonly ArtifactListRow[]
  slot: string
  onSelect: (artifact: ArtifactListRow) => void
}) {
  const { t } = useTranslation('inspector')
  return (
    <ul data-slot={slot} className="flex flex-col divide-y rounded-lg border bg-card">
      {items.map((item) => {
        const title = formatArtifactTitle(item.title)
        const KindIcon = previewKindIcon(inferArtifactPreviewKind(title, item.kind))
        return (
          <li key={item.id}>
            <Button variant="row" onClick={() => onSelect(item)}>
              <KindIcon aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate font-medium">{title}</span>
              <span
                data-slot="artifact-kind-badge"
                className="shrink-0 rounded-md bg-muted px-1.5 py-0.5 text-xs text-foreground"
              >
                {artifactDisplayKindLabel(title, item.kind, undefined, t)}
              </span>
              <span className="shrink-0 tabular-nums text-xs text-muted-foreground">
                v{item.latestVersion}
              </span>
            </Button>
          </li>
        )
      })}
    </ul>
  )
}
