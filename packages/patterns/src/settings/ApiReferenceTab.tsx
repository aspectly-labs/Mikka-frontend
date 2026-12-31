import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import { loadDeveloperApi, type DeveloperEndpointDoc, type McpClientKind } from '@mikka/client'
import { SegmentedControl } from '@mikka/ui'
import { ExternalLink } from 'lucide-react'
import { Notice } from '../controls'
import { Block, CardList, CopyButton, PickerField, Row, SettingsSkeleton, StatusPill } from './shared'

type DevUrls = { base: string; restBase: string; mcpEndpoint: string; openApiUrl: string; llmsTxtUrl: string }

function EndpointLinksBlock({ urls }: { urls: DevUrls }) {
  const { t } = useTranslation('settings')
  return (
    <Block title={t('Endpoint')}>
      <CardList>
        <Row title="REST" meta={urls.restBase}>
          <CopyButton text={urls.restBase} label={t('Copy')} />
        </Row>
        <Row title="MCP" meta={urls.mcpEndpoint}>
          <StatusPill tone="working">OAuth</StatusPill>
          <CopyButton text={urls.mcpEndpoint} label={t('Copy')} />
        </Row>
        <Row title={t('OpenAPI JSON')} meta={urls.openApiUrl}>
          <a
            href={urls.openApiUrl}
            target="_blank"
            rel="noreferrer"
            className="btn inline-flex items-center gap-1 rounded-lg border px-3 py-1 text-xs font-medium"
          >
            {t('OpenAPI JSON')}
            <ExternalLink />
          </a>
          <a
            href={urls.llmsTxtUrl}
            target="_blank"
            rel="noreferrer"
            className="btn inline-flex items-center gap-1 rounded-lg border px-3 py-1 text-xs font-medium"
          >
            llms.txt
            <ExternalLink />
          </a>
        </Row>
      </CardList>
    </Block>
  )
}

function EndpointsCatalogBlock({
  endpoints,
  selectedIdx,
}: {
  endpoints: DeveloperEndpointDoc[]
  selectedIdx: string
}) {
  const { t } = useTranslation('settings')
  return (
    <Block title={t('API endpoints')}>
      <CardList>
        {endpoints.map((ep, idx) => (
          <Row
            key={ep.method + ':' + ep.path}
            title={
              <span className="inline-flex flex-wrap items-center gap-2">
                <StatusPill tone={ep.method === 'GET' ? 'neutral' : 'working'}>{ep.method}</StatusPill>
                <code className="font-mono text-xs">{ep.path}</code>
              </span>
            }
            meta={ep.summary}
          >
            <StatusPill tone={String(idx) === selectedIdx ? 'success' : 'neutral'}>{ep.tag}</StatusPill>
          </Row>
        ))}
      </CardList>
    </Block>
  )
}

export function ApiReferenceTab({ scope }: { scope: string }) {
  const { t } = useTranslation('settings')
  const [mcpClient, setMcpClient] = useState<McpClientKind>('claude_code')
  const [lang, setLang] = useState<'curl' | 'ts'>('curl')
  const [selectedEndpointIdx, setSelectedEndpointIdx] = useState('0')

  const loaded = useQuery({
    queryKey: [scope, 'openApiSpec'],
    queryFn: async ({ signal }) => {
      const mod = await loadDeveloperApi()
      const spec = await mod.developerApi.loadOpenApiSpec(signal)
      return {
        urls: mod.developerBaseUrls(),
        endpoints: mod.extractOpenApiEndpoints(spec),
        buildMcp: mod.buildMcpClientSnippet,
        buildCurl: mod.buildCurlSnippet,
        buildTs: mod.buildTypeScriptSnippet,
      }
    },
  })

  if (loaded.isPending)
    return <SettingsSkeleton label={t('Loading…', { ns: 'common' })} variant="rows" count={3} />
  if (!loaded.data) return <Notice error={loaded.error} retry={loaded.refetch} />

  const { urls, endpoints, buildMcp, buildCurl, buildTs } = loaded.data
  const selectedEndpoint = endpoints[Number(selectedEndpointIdx)] ?? endpoints[0]
  const mcpSnippet = buildMcp(mcpClient, urls.mcpEndpoint)
  const codeSnippet = selectedEndpoint
    ? lang === 'curl'
      ? buildCurl(selectedEndpoint, urls.base)
      : buildTs(selectedEndpoint, urls.base)
    : ''

  return (
    <div data-slot="api-reference-tab" className="flex flex-col gap-5">
      <Notice error={loaded.error} retry={loaded.refetch} />
      <EndpointLinksBlock urls={urls} />
      <Block title={t('MCP client setup')} action={<CopyButton text={mcpSnippet} label={t('Copy')} />}>
        <SegmentedControl
          label={t('MCP client setup')}
          value={mcpClient}
          onValueChange={(next) => setMcpClient(next as McpClientKind)}
          options={[
            { value: 'claude_code', label: 'Claude Code' },
            { value: 'codex', label: 'Codex' },
            { value: 'cursor', label: 'Cursor' },
          ]}
        />
        <pre className="capy-scroll-x rounded-xl border bg-muted p-3 font-mono text-xs text-foreground">
          <code>{mcpSnippet}</code>
        </pre>
      </Block>
      <Block title={t('Quickstart')} action={<CopyButton text={codeSnippet} label={t('Copy')} />}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <PickerField
            label={t('API endpoints')}
            value={selectedEndpointIdx}
            items={endpoints.map((ep, idx) => ({ id: String(idx), label: ep.method + ' ' + ep.path }))}
            change={setSelectedEndpointIdx}
          />
          <SegmentedControl
            label={t('Quickstart')}
            value={lang}
            onValueChange={(next) => setLang(next as 'curl' | 'ts')}
            options={[
              { value: 'curl', label: 'curl' },
              { value: 'ts', label: 'TypeScript' },
            ]}
          />
        </div>
        <pre className="capy-scroll-x rounded-xl border bg-muted p-3 font-mono text-xs text-foreground">
          <code>{codeSnippet}</code>
        </pre>
      </Block>
      <EndpointsCatalogBlock endpoints={endpoints} selectedIdx={selectedEndpointIdx} />
    </div>
  )
}
