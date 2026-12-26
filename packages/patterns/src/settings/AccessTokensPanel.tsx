import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { api, apiScopes } from '@mikka/client'
import { Button, Input, Modal } from '@mikka/ui'
import { Notice, useIntentKey } from '../controls'
import { Block, CardList, Field, PickerField, Row } from './shared'

const lifetimes = [
  { id: '30', label: '30 天' },
  { id: '90', label: '90 天' },
  { id: '365', label: '365 天' },
  { id: 'never', label: '永不过期' },
]

type Selection = 'create' | { id: string; name: string; hint: string }

type TokenDialogProps = {
  selection: Selection
  workspaceId: string
  close: () => void
  refresh: () => void
}

function TokenDialog({ selection, workspaceId, close, refresh }: TokenDialogProps) {
  const [name, setName] = useState('')
  const [scopes, setScopes] = useState(() => apiScopes.filter((scope) => scope.endsWith(':read')))
  const [start] = useState(Date.now)
  const [days, setDays] = useState('30')
  const expiresAt = days === 'never' ? null : new Date(start + Number(days) * 86400000).toISOString()
  const [token, setToken] = useState('')
  const intents = useIntentKey()
  // Never queue credential changes across sign-ins or return plaintext to the mutation cache.
  const change = useMutation({
    networkMode: 'always',
    gcTime: 0,
    retry: false,
    mutationFn: async () => {
      if (selection === 'create') {
        const input = { name: name.trim(), scopes, expiresAt }
        const issued = await api.createAccessToken(workspaceId, input, intents.keyFor(JSON.stringify(input)))
        setToken(issued.token)
      } else {
        await api.revokeAccessToken(workspaceId, selection.id, intents.keyFor(selection.id))
        close()
      }
    },
    onSettled: refresh,
  })

  if (token)
    return (
      <Modal
        title="个人访问令牌已创建"
        description="请立即复制并妥善保存，关闭后将无法再次查看。"
        close={close}
      >
        <Field label="令牌">
          <Input readOnly autoComplete="off" value={token} onFocus={(e) => e.currentTarget.select()} />
        </Field>
        <Button variant="primary" onClick={close}>
          完成
        </Button>
      </Modal>
    )
  const create = selection === 'create'
  return (
    <Modal
      title={create ? '新建个人访问令牌' : '撤销个人访问令牌'}
      alert={!create}
      dismissible={!change.isPending}
      close={close}
    >
      {create ? (
        <>
          <Field label="名称">
            <Input
              maxLength={64}
              disabled={change.isPending}
              value={name}
              onChange={(e) => setName(e.currentTarget.value)}
            />
          </Field>
          <PickerField
            label="有效期"
            value={days}
            items={lifetimes}
            change={setDays}
            disabled={change.isPending}
          />
          <p>
            {expiresAt
              ? new Date(expiresAt).toLocaleString() + ' 过期'
              : '永不过期的令牌一旦泄露，其他人可持续使用，直到你手动撤销。'}
          </p>
          <Block title="仅选择所需权限（read 读取，write 写入）">
            <div className="grid grid-cols-2 gap-2">
              {apiScopes.map((scope) => (
                <label key={scope} className="flex items-center gap-2 text-sm">
                  <span className="w-5 shrink-0">
                    <Input
                      type="checkbox"
                      disabled={change.isPending}
                      checked={scopes.includes(scope)}
                      onChange={(e) =>
                        setScopes(
                          e.currentTarget.checked ? [...scopes, scope] : scopes.filter((s) => s !== scope),
                        )
                      }
                    />
                  </span>
                  {scope}
                </label>
              ))}
            </div>
          </Block>
        </>
      ) : (
        <p className="wrap-anywhere">
          撤销「{selection.name}」(mkp_…{selection.hint}) 后，使用此令牌的应用将立即失去访问权限。
        </p>
      )}
      <Notice error={change.error} />
      <div className="flex justify-end gap-2">
        <Button variant="outline" disabled={change.isPending} onClick={close}>
          取消
        </Button>
        <Button
          variant="primary"
          disabled={change.isPending || (create && (!name.trim() || !scopes.length))}
          onClick={() => change.mutate()}
        >
          {create ? '新建' : '撤销'}
        </Button>
      </div>
    </Modal>
  )
}

export function AccessTokensPanel({ scope, workspaceId }: { scope: string; workspaceId: string }) {
  const [selection, select] = useState<Selection>()
  const tokens = useQuery({
    queryKey: [scope, 'access-tokens'],
    queryFn: ({ signal }) => api.listAccessTokens(workspaceId, signal),
    gcTime: 0,
  })
  if (tokens.error) return <Notice error={tokens.error} retry={() => void tokens.refetch()} />
  if (!tokens.data) return <p>正在加载令牌…</p>
  return (
    <Block
      title="个人访问令牌"
      action={
        <Button variant="outline" onClick={() => select('create')}>
          新建
        </Button>
      }
    >
      <p>令牌以你的身份访问当前工作区的 API。</p>
      {tokens.data.length ? (
        <CardList>
          {tokens.data.map((row) => (
            <Row
              key={row.id}
              title={row.name}
              meta={
                <>
                  mkp_…{row.hint} ·{' '}
                  {row.lastUsedAt ? '上次使用 ' + new Date(row.lastUsedAt).toLocaleString() : '从未使用'} ·{' '}
                  {row.expired
                    ? '已过期'
                    : row.expiresAt
                      ? new Date(row.expiresAt).toLocaleString() + ' 过期'
                      : '永不过期'}
                  <br />
                  {row.legacy ? '旧版令牌，仅限旧版 API' : row.scopes.join(' · ')}
                </>
              }
            >
              <Button variant="outline" onClick={() => select(row)}>
                撤销
              </Button>
            </Row>
          ))}
        </CardList>
      ) : (
        <p>还没有令牌。</p>
      )}
      {selection && (
        <TokenDialog
          workspaceId={workspaceId}
          selection={selection}
          refresh={() => void tokens.refetch()}
          close={() => select(undefined)}
        />
      )}
    </Block>
  )
}
