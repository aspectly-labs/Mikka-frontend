import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import { ApiError, readSharedThread } from '@mikka/client'
import { MessageRenderer } from './MessageRenderer'
import { Notice, usePersonalPreferences } from './controls'

export default function SharedThread({ token }: { token: string }) {
  const { t, i18n } = useTranslation('settings')
  usePersonalPreferences()
  const timestamp = useMemo(
    () => new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeStyle: 'short' }),
    [i18n.language],
  )
  const { data, error, refetch } = useQuery({
    queryKey: ['sharedThread', token],
    queryFn: ({ signal }) => readSharedThread(token, signal),
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })

  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-6 p-6">
      {error instanceof ApiError && [401, 403, 404, 410].includes(error.status) ? (
        <p role="alert">{t('Link unavailable or expired.', { ns: 'inspector' })}</p>
      ) : error ? (
        <Notice error={error} retry={refetch} />
      ) : data ? (
        <>
          <header>
            <p className="text-sm text-muted-foreground">{t('Shared thread · Read-only')}</p>
            <h1 className="text-xl font-semibold wrap-anywhere">{data.title || t('Untitled thread')}</h1>
          </header>
          {data.messages.map(({ id, origin, text, createdAt }) => (
            <div key={id} className="flex flex-col gap-1">
              <time dateTime={createdAt} className="self-center text-xs text-muted-foreground">
                {timestamp.format(new Date(createdAt))}
              </time>
              <MessageRenderer
                item={{ from: origin === 'owner' ? 'person' : 'event', text, tools: [] }}
                name=""
                allowInteractive={false}
              />
            </div>
          ))}
          {data.lastReply ? (
            <section className="border-t pt-5">
              <MessageRenderer
                item={{ from: 'coordinator', text: data.lastReply, tools: [] }}
                showIdentity
                allowInteractive={false}
                name={
                  data.lastReplyAt
                    ? t('Latest reply excerpt · {{time}}', {
                        time: timestamp.format(new Date(data.lastReplyAt)),
                      })
                    : t('Latest reply excerpt')
                }
              />
            </section>
          ) : !data.messages.length ? (
            <p className="text-muted-foreground">{t('No public messages.')}</p>
          ) : null}
        </>
      ) : (
        <p role="status">{t('Loading…', { ns: 'common' })}</p>
      )}
    </main>
  )
}
