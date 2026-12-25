import {
  array as a,
  boolean,
  enum as en,
  extend,
  int,
  minLength,
  nonnegative,
  null as zNull,
  nullable as nul,
  nullish as nsh,
  object as o,
  optional as opt,
  positive,
  string,
  type infer as Infer,
} from 'zod/mini'
import { mutateRpc, rpc } from './transport'

const str = string()
const nonEmpty = string().check(minLength(1))
const posInt = int().check(positive())
const nonNeg = int().check(nonnegative())
const strN = nul(str)
const strNO = nsh(str)

export const artifactKind = en(['markdown', 'html'])
export type ArtifactKind = Infer<typeof artifactKind>

export const artifactShareVisibility = en(['private', 'workspace', 'link'])
export type ArtifactShareVisibility = Infer<typeof artifactShareVisibility>

const artifactSummary = o({
  id: nonEmpty,
  kind: artifactKind,
  title: str,
  latestVersion: posInt,
  engine: opt(en(['native', 'open_artifact'])),
  externalId: strNO,
  artifactType: strNO,
  embedUrl: strNO,
  acceptanceTaskId: strNO,
})

export const artifactVersionInfo = o({
  version: posInt,
  authorName: str,
  authorColor: strN,
  authorShape: strN,
  authorHarness: strNO,
  createdAt: str,
})
export type ArtifactVersionInfo = Infer<typeof artifactVersionInfo>

const artifactMedia = o({ captureId: nonEmpty, kind: en(['image', 'video']), title: str })
export type ArtifactMedia = Infer<typeof artifactMedia>

export const artifactDetail = extend(artifactSummary, {
  runId: strN,
  issueId: strN,
  versions: a(artifactVersionInfo),
  botId: strNO,
  shared: opt(boolean()),
  media: opt(a(artifactMedia)),
  issueKey: strNO,
  live: opt(o({ ownerId: str, workspaceId: strN })),
})
export type ArtifactDetail = Infer<typeof artifactDetail>

export const artifactListItem = extend(artifactSummary, {
  runId: strN,
  issueId: strN,
  botId: strN,
  authorName: strN,
  issueKey: strN,
  updatedAt: str,
})
export type ArtifactListItem = Infer<typeof artifactListItem>

const artifactList = a(artifactListItem)
const artifactDetailN = nul(artifactDetail)

export const createdArtifactShare = o({
  token: nonEmpty,
  scope: o({ visibility: artifactShareVisibility, workspaceId: nonEmpty }),
  source: en(['explicit', 'workspace', 'default']),
})
export type CreatedArtifactShare = Infer<typeof createdArtifactShare>

export type SaveArtifactVersionInput = {
  title?: string
  content: string
  expectedVersion?: number
}

export const savedArtifactVersion = o({
  artifactId: nonEmpty,
  version: posInt,
  title: str,
  kind: artifactKind,
  authorName: str,
  authorHarness: zNull(),
  createdAt: str,
  artifact: artifactDetailN,
})
export type SavedArtifactVersion = Infer<typeof savedArtifactVersion>

function artifactVersionUrl(artifactId: string, version: number, leaf: 'frame' | 'download'): string {
  if (
    !/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(artifactId) ||
    artifactId.includes('..') ||
    !Number.isSafeInteger(version) ||
    version < 1
  ) {
    throw new RangeError('Invalid artifact URL')
  }
  return `/mikka/api/artifacts/${encodeURIComponent(artifactId)}/versions/${version}/${leaf}`
}

export const artifactFrameUrl = (artifactId: string, version: number): string =>
  artifactVersionUrl(artifactId, version, 'frame')

export const artifactDownloadUrl = (artifactId: string, version: number): string =>
  artifactVersionUrl(artifactId, version, 'download')

export const artifactsApi = {
  listRunArtifacts: (runId: string, signal?: AbortSignal) =>
    rpc(artifactList, 'artifacts.listRunArtifacts', [runId], signal),
  listTaskArtifacts: (issueId: string, signal?: AbortSignal) =>
    rpc(artifactList, 'artifacts.listTaskArtifacts', [issueId], signal),
  getArtifact: (artifactId: string, signal?: AbortSignal) =>
    rpc(artifactDetailN, 'artifacts.getArtifact', [artifactId], signal),
  getArtifactText: (artifactId: string, version: number, signal?: AbortSignal) =>
    rpc(strN, 'artifacts.getArtifactText', [artifactId, version], signal),
  saveArtifactVersion: (artifactId: string, input: SaveArtifactVersionInput, idempotencyKey?: string) =>
    mutateRpc(savedArtifactVersion, 'artifacts.saveArtifactVersion', [artifactId, input], idempotencyKey),
  shareArtifact: (artifactId: string, visibility?: ArtifactShareVisibility, idempotencyKey?: string) =>
    mutateRpc(
      createdArtifactShare,
      'artifacts.shareArtifact',
      visibility ? [artifactId, visibility] : [artifactId],
      idempotencyKey,
    ),
  stopSharingArtifact: (artifactId: string, idempotencyKey?: string) =>
    mutateRpc(o({ revoked: nonNeg }), 'artifacts.stopSharingArtifact', [artifactId], idempotencyKey),
}
