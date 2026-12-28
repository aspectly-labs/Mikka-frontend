import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { api, openHostedConnection } from '@mikka/client'
import { Button } from '@mikka/ui'
import { Notice } from '../controls'
import { Row } from './shared'

export function HostedConnections({ scope }: { scope: string }) {
  const [toolkit, select] = useState('')
  const [selectedScheme, setScheme] = useState('')
  const catalog = useQuery({
    queryKey: [scope, 'connection-catalog'],
    queryFn: ({ signal }) => api.connectionCatalog(signal),
  })
  const accounts = useQuery({
    queryKey: [scope, 'connected-accounts'],
    queryFn: ({ signal }) => api.connectedAccounts(signal),
    enabled: catalog.data?.configured === true,
  })
  const detail = useQuery({
    queryKey: [scope, 'connection-schemes', toolkit],
    queryFn: ({ signal }) => api.connectionSchemes(toolkit, signal),
    enabled: !!toolkit,
  })
  const schemes = detail.data?.auth.kind === 'credentials' ? detail.data.auth.schemes : []
  const scheme = schemes.includes(selectedScheme) ? selectedScheme : schemes[0]
  const connection = useMutation({
    mutationFn: async (accountId?: string) => {
      if (!scheme) throw new Error('应用没有可用的连接方式。')
      await openHostedConnection((loopback) =>
        api.hostedConnection(accountId ? { accountId } : { toolkit }, scheme, loopback),
      )
      await accounts.refetch()
    },
  })
  const apps = catalog.data?.apps.filter((app) => app.connect === 'credentials') ?? []
  const error = catalog.error ?? accounts.error ?? detail.error ?? connection.error
  if (!error && !apps.length) return null
  return (
    <Row title="更多应用" meta="在提供商的授权页填写凭据；Mikka 不会要求你在这里输入密钥。">
      {error && (
        <Notice
          error={error}
          retry={() => {
            connection.reset()
            void catalog.refetch()
            if (toolkit) void detail.refetch()
            if (catalog.data?.configured) void accounts.refetch()
          }}
        />
      )}
      <select
        aria-label="选择要连接的应用"
        value={toolkit}
        disabled={connection.isPending}
        onChange={(e) => {
          select(e.target.value)
          setScheme('')
          connection.reset()
        }}
      >
        <option value="">选择应用</option>
        {apps.map((app) => (
          <option key={app.id} value={app.id}>
            {app.name}
          </option>
        ))}
      </select>
      {schemes.length > 1 && (
        <select
          aria-label="连接方式"
          value={scheme}
          onChange={(e) => setScheme(e.target.value)}
          disabled={connection.isPending}
        >
          {schemes.map((item) => (
            <option key={item} value={item}>
              {item}
            </option>
          ))}
        </select>
      )}
      {toolkit && (
        <Button
          variant="outline"
          disabled={!scheme || connection.isPending}
          onClick={() => connection.mutate(undefined)}
        >
          连接新账号
        </Button>
      )}
      {accounts.data?.accounts
        .filter((a) => a.toolkit === toolkit)
        .map((a) => (
          <Button
            key={a.id}
            variant="outline"
            disabled={!scheme || connection.isPending}
            onClick={() => connection.mutate(a.id)}
          >
            重新连接 {a.alias || a.id}
          </Button>
        ))}
    </Row>
  )
}
