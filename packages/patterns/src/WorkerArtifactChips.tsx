import { Suspense, useState } from 'react'
import { Button } from '@mikka/ui'
import { ExternalLink, FileText } from 'lucide-react'
import { AgentBrandMark } from './ProviderMark'
import { ArtifactDetailDrawer } from './WorkspaceLink'
import type { WorkerRunArtifact } from './workerStepProjection'

function documentKey(document: WorkerRunArtifact) {
  return JSON.stringify([document.id, document.artifactId, document.version])
}

// A step points at the evidence collected during that attempt, including
// when the same document has been edited since the run.
export function WorkerArtifactChips({
  scope,
  items,
  slot,
}: {
  scope: string
  items: readonly WorkerRunArtifact[]
  slot: 'worker-step-artifacts' | 'worker-step-pulls' | 'worker-timeline-artifacts' | 'turn-documents'
}) {
  const [selection, setSelection] = useState<string | null>(null)
  if (!items.length) return null
  const selected = selection && items.find((doc) => documentKey(doc) === selection)
  return (
    <div data-slot={slot} className="flex min-w-0 flex-wrap items-center gap-1.5">
      {items.map((art) =>
        art.artifactId ? (
          <Button key={documentKey(art)} variant="outline" onClick={() => setSelection(documentKey(art))}>
            <FileText aria-hidden="true" />
            <span className="truncate">{art.title}</span>
            <span className="text-xs text-muted-foreground">v{art.version}</span>
          </Button>
        ) : (
          <a
            key={art.id}
            href={art.url}
            target="_blank"
            rel="noopener noreferrer"
            data-variant="outline"
            className="btn border text-xs"
          >
            {art.kind === 'pull_request' && <AgentBrandMark brand="github" />}
            <span className="truncate">{art.title}</span>
            <ExternalLink aria-hidden="true" />
          </a>
        ),
      )}
      {selected && selected.artifactId && (
        <Suspense fallback={null}>
          <ArtifactDetailDrawer
            key={selection}
            scope={scope}
            artifactId={selected.artifactId}
            recorded={{ version: selected.version, title: selected.title }}
            close={() => setSelection(null)}
          />
        </Suspense>
      )}
    </div>
  )
}
