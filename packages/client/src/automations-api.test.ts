import { i18n } from '@mikka/i18n'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api, describeError, isUpgradeRequired, loadAutomationsApi } from './index'
import { automationsApi } from './automations-api'

const WORKSPACE_ID = '11111111-1111-4111-8111-111111111111'
const SCHEDULE_ID = '22222222-2222-4222-8222-222222222222'
const BATCH_ID = '33333333-3333-4333-8333-333333333333'
const RUN_ID = '44444444-4444-4444-8444-444444444444'
const BOT_ID = '55555555-5555-4555-8555-555555555555'
const REQUEST_ID = '66666666-6666-4666-8666-666666666666'
const ISO = '2026-12-31T10:00:00.000Z'

function jsonResponse(body: unknown, status = 200, requestId = 'req_auto_test') {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'x-request-id': requestId },
  })
}

const sampleSchedule = {
  id: SCHEDULE_ID,
  version: 2,
  owner_id: 'user-1',
  status: 'active',
  webhook_key_set: true,
  can_take_over: false,
  next_at: null,
  definition: {
    title: 'Deploy triage',
    timezone: 'UTC',
    timing: { kind: 'manual' },
    task: { kind: 'dispatch_task', botId: BOT_ID, prompt: 'Check webhook' },
    webhook: { batchMinutes: 5, runWhen: 'Severity is high' },
    events: [
      {
        source: 'composio' as const,
        toolkit: 'gmail',
        trigger: 'GMAIL_NEW_GMAIL_MESSAGE',
        config: { label: 'INBOX' },
        runWhen: 'From ops',
      },
    ],
  },
}

const sampleBatch = {
  id: BATCH_ID,
  automationId: SCHEDULE_ID,
  status: 'collecting',
  runStatus: 'pending',
  runId: null,
  failure: null,
  created_at: { $mikka: 'date', value: ISO },
  due_at: ISO,
  requestCount: 3,
  eventCount: 3,
  firstEventAt: ISO,
  lastEventAt: ISO,
  byteCount: 512,
  group: [],
  quietPeriodSeconds: null,
  maxEvents: 50,
  maxWaitSeconds: 300,
  dispatchAfter: ISO,
  closedAt: null,
  reason: null,
}

beforeEach(async () => {
  await i18n.changeLanguage('en')
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('automationsApi lazy client, webhook URL/batches, and trigger catalogs', () => {
  it('loads lazily via loadAutomationsApi and creates automations with Stripe headers and idempotency', async () => {
    const fetchMock = vi.fn(async (input: string | URL, init?: RequestInit) => {
      expect(String(input)).toBe('/mikka/api/rpc')
      const headers = (init?.headers ?? {}) as Record<string, string>
      expect(headers['X-Mikka-Api-Version']).toBe('1')
      expect(headers['Idempotency-Key']).toBe(REQUEST_ID)
      const body = JSON.parse(String(init?.body)) as { action: string; args: unknown[] }
      expect(body.action).toBe('automations.createAutomation')
      expect(body.args[1]).toBe(WORKSPACE_ID)
      return jsonResponse({ version: 1, ok: true, result: { schedule: sampleSchedule, replayed: false } })
    })
    vi.stubGlobal('fetch', fetchMock)

    const loaded = await loadAutomationsApi()
    const created = await loaded.automationsApi.createAutomation(
      WORKSPACE_ID,
      REQUEST_ID,
      sampleSchedule.definition,
    )
    expect(created.replayed).toBe(false)
    expect(created.schedule.webhook_key_set).toBe(true)
    expect(created.schedule.definition.webhook?.runWhen).toBe('Severity is high')
    expect(created.schedule.definition.events?.[0]?.source).toBe('composio')
  })

  it('generates/rotates webhook keys and builds encoded webhook URLs', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_input: string | URL, init?: RequestInit) => {
        const headers = (init?.headers ?? {}) as Record<string, string>
        expect(headers['X-Mikka-Api-Version']).toBe('1')
        expect(headers['Idempotency-Key']).toBe('idem-webhook-1')
        const body = JSON.parse(String(init?.body)) as { action: string; args: unknown[] }
        expect(body.action).toBe('automations.automationWebhookKey')
        expect(body.args).toEqual([{ scheduleId: SCHEDULE_ID, version: 2 }, WORKSPACE_ID])
        return jsonResponse({
          version: 1,
          ok: true,
          result: { schedule: { ...sampleSchedule, version: 3 }, key: 'whk_abc+123' },
        })
      }),
    )

    vi.stubGlobal('location', { origin: 'https://app.mikka.test' })
    const res = await automationsApi.generateWebhookKey(WORKSPACE_ID, SCHEDULE_ID, 2, 'idem-webhook-1')
    expect(res.schedule.version).toBe(3)
    expect(res.key).toBe('whk_abc+123')
    expect(automationsApi.webhookUrl(res.key)).toBe(
      'https://app.mikka.test/mikka/api/webhooks/automations/whk_abc%2B123',
    )
  })

  it('lists, flushes, and cancels webhook batches with wireTimestamp parsing and idempotency keys', async () => {
    const actions: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_input: string | URL, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body)) as { action: string; args: unknown[] }
        actions.push(body.action)
        const headers = (init?.headers ?? {}) as Record<string, string>
        expect(headers['X-Mikka-Api-Version']).toBe('1')
        if (body.action === 'automations.automationBatches') {
          return jsonResponse({
            version: 1,
            ok: true,
            result: { batches: [sampleBatch], nextCursor: null },
          })
        }
        if (body.action === 'automations.flushAutomationBatch') {
          expect(headers['Idempotency-Key']).toBe('idem-flush')
          return jsonResponse({
            version: 1,
            ok: true,
            result: {
              ...sampleBatch,
              batchId: BATCH_ID,
              status: 'queued',
              runId: RUN_ID,
              reason: 'manual',
              closedAt: ISO,
              replayed: false,
            },
          })
        }
        if (body.action === 'automations.cancelAutomationBatch') {
          expect(headers['Idempotency-Key']).toBe('idem-cancel')
          return jsonResponse({
            version: 1,
            ok: true,
            result: {
              ...sampleBatch,
              batchId: BATCH_ID,
              status: 'cancelled',
              reason: 'cancelled',
              closedAt: ISO,
              replayed: false,
            },
          })
        }
        throw new Error('Unexpected action ' + body.action)
      }),
    )

    const page = await automationsApi.listBatches(WORKSPACE_ID, { scheduleId: SCHEDULE_ID, limit: 10 })
    expect(page.batches).toHaveLength(1)
    expect(page.batches[0]?.created_at).toBe(ISO)
    expect(page.batches[0]?.requestCount).toBe(3)

    const flushed = await automationsApi.flushBatch(
      WORKSPACE_ID,
      { scheduleId: SCHEDULE_ID, batchId: BATCH_ID, version: 2 },
      'idem-flush',
    )
    expect(flushed.status).toBe('queued')
    expect(flushed.runId).toBe(RUN_ID)

    const cancelled = await automationsApi.cancelBatch(
      WORKSPACE_ID,
      { scheduleId: SCHEDULE_ID, batchId: BATCH_ID, version: 2 },
      'idem-cancel',
    )
    expect(cancelled.status).toBe('cancelled')
    expect(actions).toEqual([
      'automations.automationBatches',
      'automations.flushAutomationBatch',
      'automations.cancelAutomationBatch',
    ])
  })

  it('fetches Composio trigger catalog, Linear teams, and optional Slack channels', async () => {
    const urls: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL) => {
        const url = String(input)
        urls.push(url)
        if (url.includes('integrations/composio/triggers')) {
          return jsonResponse({
            configured: true,
            webhookConfigured: true,
            triggers: [
              {
                slug: 'GMAIL_NEW_GMAIL_MESSAGE',
                name: 'New email',
                description: 'Triggers on incoming mail',
                toolkit: { slug: 'gmail', name: 'Gmail', logo: '' },
                config: { type: 'object', properties: { label: { type: 'string' } } },
                requiresConfig: false,
              },
            ],
          })
        }
        if (url.endsWith('integrations/linear/teams')) {
          return jsonResponse({
            connected: true,
            teams: [{ id: 'team-1', key: 'ENG', name: 'Engineering' }],
          })
        }
        if (url.includes('integrations/slack?')) {
          return jsonResponse({
            configured: true,
            viewerId: 'user-1',
            workspaceId: WORKSPACE_ID,
            installation: {
              teamName: 'Acme',
              connected: true,
              enabled: true,
              watched: ['C123'],
              canUninstall: true,
            },
            channels: [{ id: 'C123', name: 'alerts' }],
          })
        }
        throw new Error('Unexpected URL ' + url)
      }),
    )

    const triggers = await automationsApi.composioTriggers(['gmail', 'notion'])
    expect(triggers.triggers[0]?.slug).toBe('GMAIL_NEW_GMAIL_MESSAGE')
    const teams = await automationsApi.linearTeams()
    expect(teams.teams[0]?.key).toBe('ENG')
    const slack = await api.slackConnection(WORKSPACE_ID, undefined, true)
    expect(slack.channels).toEqual([{ id: 'C123', name: 'alerts' }])
    await api.slackConnection(WORKSPACE_ID)
    expect(urls).toEqual([
      '/mikka/api/integrations/composio/triggers?toolkits=gmail%2Cnotion',
      '/mikka/api/integrations/linear/teams',
      `/mikka/api/integrations/slack?workspaceId=${WORKSPACE_ID}&channels=1`,
      `/mikka/api/integrations/slack?workspaceId=${WORKSPACE_ID}`,
    ])
  })

  it('fails closed on HTTP 426 upgrade required, rejects malformed payloads, and translates trigger error codes', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse({ error: { code: 'hosted_api_upgrade_required' } }, 426, 'req_upgrade_426'),
      ),
    )
    const err = await automationsApi.linearTeams().catch((e: unknown) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect(isUpgradeRequired(err)).toBe(true)
    expect((err as ApiError).requestId).toBe('req_upgrade_426')

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ connected: 'yes', teams: [] })),
    )
    await expect(automationsApi.linearTeams()).rejects.toThrow()

    expect(describeError(new ApiError(422, 'scheduleComposioUnavailable'))).toBe(
      'Connect the app before using this trigger.',
    )
    expect(describeError(new ApiError(503, 'scheduleRunWhenUnavailable'))).toBe(
      'Condition check unavailable right now.',
    )
    expect(describeError(new ApiError(409, 'scheduleWebhookOff'))).toBe(
      'Save webhook trigger before generating a URL.',
    )
    expect(describeError(new ApiError(400, 'invalidCron'))).toBe('Invalid cron expression.')
    await i18n.changeLanguage('zh-CN')
    expect(describeError(new ApiError(422, 'scheduleLinearUnavailable'))).toBe(
      '请先连接 Linear 后再使用此触发器',
    )
    expect(describeError(new ApiError(422, 'scheduleRepositoryUnavailable'))).toBe(
      '请先连接 GitHub 并选择可访问的仓库',
    )
    expect(describeError(new ApiError(409, 'scheduleBatchClosed'))).toBe('该批次已结束')
    expect(describeError(new ApiError(403, 'scheduleAdminRequired'))).toBe('需要管理员权限')
  })
})
