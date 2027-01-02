import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { createWave2FixtureState } from './fixtures'

test.use({ baseURL: 'http://127.0.0.1:4182', locale: 'en-US' })

const USER_ID = '00000000-0000-4000-8000-000000000001'
const PERSONAL = { id: '00000000-0000-4000-8000-000000000002', name: 'Personal', kind: 'personal' }
const TEAM = { id: '00000000-0000-4000-8000-000000000006', name: 'Mikka Team', kind: 'team' }
const BOT = {
  id: '00000000-0000-4000-8000-000000000003',
  name: 'Core Factory',
  factoryName: 'Core Factory',
  coordinator: true as const,
}
const ENV = {
  id: '00000000-0000-4000-8000-000000000090',
  name: 'Production',
  repositoryKeys: ['v2/github.com/aspectly-labs/mikka-frontend', 'v2/github.com/aspectly-labs/mikka'],
}
const AUTO_WEBHOOK_ID = '00000000-0000-4000-8000-000000000611'
const AUTO_GITHUB_ID = '00000000-0000-4000-8000-000000000612'
const AUTO_PAUSED_ID = '00000000-0000-4000-8000-000000000613'
const BATCH_1_ID = '00000000-0000-4000-8000-000000000701'
const BATCH_2_ID = '00000000-0000-4000-8000-000000000702'
const THREAD_ID = '00000000-0000-4000-8000-000000000801'
const ISO = '2026-12-31T09:00:00.000Z'

type MutationLog = { action: string; apiVersion?: string; idempotencyKey?: string; payload: unknown }

async function assertCleanA11y(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
  expect(overflow).toBe(false)
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
    .analyze()
  expect(results.violations).toEqual([])
}

async function expectNoHan(page: Page, selector: string) {
  const leaks = await page.evaluate((sel) => {
    const root = document.querySelector(sel)
    if (!root) return ['MISSING:' + sel]
    const found: string[] = []
    for (const line of ((root as HTMLElement).innerText ?? '').split('\n')) {
      if (/[\u4e00-\u9fff]/.test(line)) found.push('TEXT:' + line.trim())
    }
    return found
  }, selector)
  expect(leaks).toEqual([])
}

async function setupAutomationsMock(page: Page, opts?: { initialKeySet?: boolean }) {
  const gateway = 'ws://127.0.0.1:4182/mikka/v1/live/test/socket'
  await page.context().routeWebSocket(gateway + '**', () => {})
  const fixture = createWave2FixtureState({
    userId: USER_ID,
    personalWorkspace: PERSONAL,
    teamWorkspace: TEAM,
    coordinatorBot: BOT,
    environment: ENV,
    getCurrentWorkspace: () => TEAM,
    linearEnabled: true,
  })
  const mutations: MutationLog[] = []
  const schedules: Record<string, unknown>[] = [
    {
      id: AUTO_WEBHOOK_ID,
      version: 2,
      owner_id: USER_ID,
      owner_name: 'Alex',
      status: 'active',
      pinned: true,
      deleted: false,
      webhook_key_set: Boolean(opts?.initialKeySet),
      next_at: '2026-12-31T10:00:00.000Z',
      last_run_at: '2026-12-31T08:30:00.000Z',
      definition: {
        title: 'Production incident triage',
        description: 'Group alertmanager webhooks and draft root-cause summary.',
        timezone: 'UTC',
        timing: { kind: 'daily', time: '09:00', fold: 'earlier', gap: 'skip' },
        task: {
          kind: 'dispatch_task',
          botId: BOT.id,
          prompt: 'Group incoming alerts and inspect recent deploys.',
        },
        environmentId: ENV.id,
        eachRun: 'new_task',
        misfire: 'skip',
        maxLatenessMinutes: 60,
        webhook: { batchMinutes: 5, runWhen: 'Severity is critical' },
        events: [
          {
            source: 'github',
            event: 'checks_failed',
            repositories: ['v2/github.com/aspectly-labs/mikka-frontend'],
            branches: ['main'],
          },
        ],
      },
    },
    {
      id: AUTO_GITHUB_ID,
      version: 1,
      owner_id: USER_ID,
      owner_name: 'Alex',
      status: 'active',
      pinned: false,
      deleted: false,
      webhook_key_set: false,
      next_at: null,
      last_run_at: '2026-12-31T07:15:00.000Z',
      definition: {
        title: 'PR security review',
        timezone: 'UTC',
        timing: { kind: 'manual' },
        task: { kind: 'dispatch_task', botId: BOT.id, prompt: 'Review PR auth and boundary checks.' },
        environmentId: ENV.id,
        eachRun: 'new_task',
        misfire: 'skip',
        maxLatenessMinutes: 60,
        events: [
          {
            source: 'github',
            event: 'pull_request_opened',
            repositories: ['v2/github.com/aspectly-labs/mikka-frontend'],
          },
        ],
      },
    },
    {
      id: AUTO_PAUSED_ID,
      version: 1,
      owner_id: USER_ID,
      owner_name: 'Alex',
      status: 'paused',
      pinned: false,
      deleted: false,
      webhook_key_set: false,
      next_at: null,
      last_run_at: null,
      definition: {
        title: 'Gmail invoice intake',
        timezone: 'UTC',
        timing: { kind: 'manual' },
        task: { kind: 'dispatch_task', botId: BOT.id, prompt: 'Extract invoice totals and log summary.' },
        environmentId: ENV.id,
        eachRun: 'new_task',
        misfire: 'skip',
        maxLatenessMinutes: 60,
        events: [
          {
            source: 'composio',
            toolkit: 'gmail',
            trigger: 'GMAIL_NEW_GMAIL_MESSAGE',
            config: { label: 'INBOX' },
          },
        ],
      },
    },
  ]

  const batches = [
    {
      id: BATCH_1_ID,
      automationId: AUTO_WEBHOOK_ID,
      status: 'collecting',
      runStatus: 'pending',
      runId: null as string | null,
      failure: null as string | null,
      created_at: ISO,
      due_at: '2026-12-31T09:05:00.000Z',
      requestCount: 3,
      eventCount: 3,
      firstEventAt: ISO,
      lastEventAt: ISO,
      byteCount: 1024,
      group: [],
      quietPeriodSeconds: null,
      maxEvents: 50,
      maxWaitSeconds: 300,
      dispatchAfter: '2026-12-31T09:05:00.000Z',
      closedAt: null as string | null,
      reason: null as string | null,
    },
    {
      id: BATCH_2_ID,
      automationId: AUTO_WEBHOOK_ID,
      status: 'collecting',
      runStatus: 'pending',
      runId: null as string | null,
      failure: null as string | null,
      created_at: ISO,
      due_at: '2026-12-31T09:10:00.000Z',
      requestCount: 1,
      eventCount: 1,
      firstEventAt: ISO,
      lastEventAt: ISO,
      byteCount: 256,
      group: [],
      quietPeriodSeconds: null,
      maxEvents: 50,
      maxWaitSeconds: 300,
      dispatchAfter: '2026-12-31T09:10:00.000Z',
      closedAt: null as string | null,
      reason: null as string | null,
    },
  ]

  const occurrences = [
    {
      id: '00000000-0000-4000-8000-000000000901',
      due_at: '2026-12-31T08:30:00.000Z',
      started_at: '2026-12-31T08:30:01.000Z',
      finished_at: '2026-12-31T08:31:15.000Z',
      status: 'succeeded',
      attempts: 1,
      error: null,
      trigger: { webhook: { requests: [{ at: '2026-12-31T08:29:50.000Z' }] } },
      result: { threadId: THREAD_ID, requestedBy: USER_ID, title: 'Alertmanager latency spike triage' },
    },
    {
      id: '00000000-0000-4000-8000-000000000902',
      due_at: '2026-12-31T07:00:00.000Z',
      started_at: '2026-12-31T07:00:01.000Z',
      finished_at: '2026-12-31T07:00:42.000Z',
      status: 'failed',
      attempts: 2,
      error: 'Sandbox timeout while fetching metrics',
      trigger: {
        event: {
          source: 'github',
          event: 'checks_failed',
          repository: 'aspectly-labs/mikka-frontend',
          number: null,
          title: null,
          url: null,
        },
      },
      result: null,
    },
  ]

  let keyCounter = 0
  let slackChannelFetchCount = 0

  await page.route('**/mikka/api/**', async (route) => {
    const req = route.request()
    const url = new URL(req.url())
    const path = url.pathname
    if (path.endsWith('/workspace/switcher')) {
      return route.fulfill({
        json: {
          currentAccountId: USER_ID,
          workspace: TEAM,
          accounts: [{ id: USER_ID, email: 'alex@mikka.test', choices: [TEAM, PERSONAL] }],
        },
      })
    }
    if (path.endsWith('/live/ticket')) {
      return route.fulfill({
        json: { url: gateway, protocol: 'test', expiresAt: Date.now() + 60000 },
      })
    }
    if (path.endsWith('/integrations/linear/teams')) {
      return route.fulfill({
        json: {
          connected: true,
          teams: [
            { id: 'team-eng', key: 'ENG', name: 'Engineering' },
            { id: 'team-ops', key: 'OPS', name: 'Operations' },
          ],
        },
      })
    }
    if (path.endsWith('/integrations/slack') && req.method() === 'GET') {
      if (url.searchParams.get('channels') === '1') slackChannelFetchCount += 1
      return route.fulfill({
        json: {
          configured: true,
          viewerId: USER_ID,
          workspaceId: TEAM.id,
          installation: {
            connected: true,
            teamName: 'Mikka HQ',
            enabled: true,
            watched: ['C01ENG'],
            canUninstall: true,
          },
          channels:
            url.searchParams.get('channels') === '1'
              ? [
                  { id: 'C01ENG', name: 'engineering' },
                  { id: 'C02OPS', name: 'incidents' },
                ]
              : [],
        },
      })
    }
    if (path.endsWith('/integrations/composio') && req.method() === 'GET') {
      return route.fulfill({
        json: {
          configured: true,
          callbackVerifierConfigured: true,
          webhookConfigured: true,
          accounts: [
            {
              id: 'acc_gmail_1',
              toolkit: 'gmail',
              status: 'ACTIVE',
              enabled: true,
              alias: 'ops@mikka.test',
              createdAt: ISO,
              email: 'ops@mikka.test',
              isDefault: true,
            },
          ],
        },
      })
    }
    if (path.endsWith('/integrations/composio/triggers') && req.method() === 'GET') {
      return route.fulfill({
        json: {
          configured: true,
          webhookConfigured: true,
          triggers: [
            {
              slug: 'GMAIL_NEW_GMAIL_MESSAGE',
              name: 'New email received',
              description: 'Triggers when a new Gmail message arrives',
              toolkit: { slug: 'gmail', name: 'Gmail', logo: '' },
              requiresConfig: true,
              config: {
                type: 'object',
                required: ['label'],
                properties: {
                  label: { type: 'string', title: 'Label' },
                  tags: { type: 'array', title: 'Tags', items: { type: 'string' } },
                  mode: { type: 'string', title: 'Mode', enum: ['fast', 'full'] },
                  include_spam: { type: 'boolean', title: 'Include spam' },
                },
              },
            },
          ],
        },
      })
    }
    if (await fixture.handleRest(route, path)) return
    if (req.method() === 'POST' && path.endsWith('/rpc')) {
      const { action, args } = req.postDataJSON() as { action: string; args: unknown[] }
      const record = () =>
        mutations.push({
          action,
          apiVersion: req.headers()['x-mikka-api-version'],
          idempotencyKey: req.headers()['idempotency-key'],
          payload: args,
        })
      const handled = fixture.handleRpc(req, action, args)
      if (handled) {
        return route.fulfill({
          headers: { 'X-Request-Id': 'req_auto_e2e' },
          json: { version: 1, ok: true, result: handled.result },
        })
      }
      if (action === 'automations.listAutomations') {
        return route.fulfill({ json: { version: 1, ok: true, result: { schedules, nextCursor: null } } })
      }
      if (action === 'automations.getAutomation') {
        const found = schedules.find((s) => s.id === args[0]) ?? null
        return route.fulfill({ json: { version: 1, ok: true, result: { automation: found } } })
      }
      if (action === 'automations.automationHistory') {
        return route.fulfill({ json: { version: 1, ok: true, result: { occurrences } } })
      }
      if (action === 'automations.createAutomation') {
        record()
        const input = args[0] as { definition: Record<string, unknown> }
        const created = {
          id: '00000000-0000-4000-8000-000000000699',
          version: 1,
          owner_id: USER_ID,
          owner_name: 'Alex',
          status: 'active',
          pinned: false,
          deleted: false,
          webhook_key_set: false,
          next_at: null,
          last_run_at: null,
          definition: input.definition,
        }
        schedules.unshift(created)
        return route.fulfill({
          json: { version: 1, ok: true, result: { schedule: created, replayed: false } },
        })
      }
      if (action === 'automations.automationWebhookKey') {
        record()
        const input = args[0] as { scheduleId: string; version: number }
        const target = schedules.find((s) => s.id === input.scheduleId)
        if (!target) return route.fulfill({ status: 404, json: { error: 'scheduleNotFound' } })
        target.version = Number(target.version) + 1
        target.webhook_key_set = true
        keyCounter += 1
        return route.fulfill({
          json: { version: 1, ok: true, result: { schedule: target, key: 'whk_secret_' + keyCounter } },
        })
      }
      if (action === 'automations.automationBatches') {
        return route.fulfill({ json: { version: 1, ok: true, result: { batches, nextCursor: null } } })
      }
      if (action === 'automations.flushAutomationBatch' || action === 'automations.cancelAutomationBatch') {
        record()
        const input = args[0] as { batchId: string }
        const target = batches.find((b) => b.id === input.batchId)
        if (!target) return route.fulfill({ status: 404, json: { error: 'scheduleBatchNotFound' } })
        const isFlush = action === 'automations.flushAutomationBatch'
        target.status = isFlush ? 'queued' : 'cancelled'
        target.runId = isFlush ? '00000000-0000-4000-8000-000000000999' : null
        target.reason = isFlush ? 'manual' : 'cancelled'
        target.closedAt = '2026-12-31T09:02:00.000Z'
        return route.fulfill({
          json: {
            version: 1,
            ok: true,
            result: {
              ...target,
              batchId: target.id,
              replayed: false,
            },
          },
        })
      }
      return route.fulfill({ json: { version: 1, ok: true, result: { items: [], cursor: null } } })
    }
    return route.fulfill({ status: 404, json: { error: 'unhandled' } })
  })

  return {
    mutations,
    schedules,
    batches,
    occurrences,
    getSlackChannelFetchCount: () => slackChannelFetchCount,
  }
}

test('full-canvas Create supports Schedule, GitHub, Linear, Slack, Connected apps (Composio), and Webhook triggers with strict backend payload', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  const state = await setupAutomationsMock(page)
  await page.goto('/?view=automations')

  const autoPage = page.locator('[data-slot="automations-page"]')
  await expect(autoPage.locator('[data-slot="automation-templates"]')).toBeVisible()
  await expectNoHan(page, '[data-slot="automations-page"]')

  // Click a template to verify pre-populated Create canvas, then go back and create fresh
  await autoPage.getByRole('button', { name: /Incident triage/ }).click()
  const create = page.locator('[data-slot="automation-create"]')
  await expect(create).toBeVisible()
  await expect(create.getByLabel('Title')).toHaveValue('Incident triage')
  await expect(create.locator('[data-slot="automation-webhook"]')).toBeVisible()
  await create.getByRole('button', { name: 'Automations', exact: true }).click()

  // Open blank Create canvas
  await autoPage.getByRole('button', { name: 'New automation', exact: true }).click()
  await expect(create).toBeVisible()
  await create.getByLabel('Title').fill('Unified release monitor')
  await create.getByLabel('Description').fill('Watch CI, Linear, Slack, Gmail, and webhooks')
  await create.getByLabel('Instructions').fill('Triage incoming failure signals and open a summary.')

  const addTrigger = create.getByRole('button', { name: 'Add trigger', exact: true })

  // 1. Schedule trigger (Daily -> Cron)
  await addTrigger.click()
  await page.getByRole('menuitem', { name: 'On a schedule', exact: true }).click()
  const schedCard = create.locator('[data-slot="trigger-card-schedule"]')
  await expect(schedCard).toBeVisible()
  await schedCard.getByRole('combobox', { name: 'Schedule', exact: true }).click()
  await page.getByRole('option', { name: 'Cron schedule', exact: true }).click()
  await schedCard.getByRole('textbox', { name: 'Cron schedule' }).fill('*/30 * * * 1-5')

  // 2. GitHub trigger + Filter (Branches, PR authors hidden on issue_opened / shown on pull_request_opened)
  await addTrigger.click()
  await page.getByRole('menuitem', { name: 'GitHub', exact: true }).click()
  const ghRow = create.locator('[data-slot="automation-event-row"]').nth(0)
  await ghRow.getByRole('combobox', { name: 'Repositories', exact: true }).click()
  await page.getByRole('option', { name: 'aspectly-labs/mikka-frontend', exact: true }).click()
  await ghRow.getByRole('button', { name: 'Filter', exact: true }).click()
  await expect(ghRow.getByLabel('PR authors')).toBeVisible()
  await ghRow.getByLabel('Branches').fill('main')
  await ghRow.getByLabel('Run condition').fill('Touches build config')

  // 3. Linear trigger (teams from /integrations/linear/teams)
  await addTrigger.click()
  await page.getByRole('menuitem', { name: 'Linear', exact: true }).click()
  const linRow = create.locator('[data-slot="automation-event-row"]').nth(1)
  await linRow.getByRole('combobox', { name: 'Teams', exact: true }).click()
  await page.getByRole('option', { name: 'ENG · Engineering', exact: true }).click()

  // 4. Slack trigger (channels from /integrations/slack?channels=1 + reaction_added reactions)
  await addTrigger.click()
  await page.getByRole('menuitem', { name: 'Slack', exact: true }).click()
  const slkRow = create.locator('[data-slot="automation-event-row"]').nth(2)
  await slkRow.getByRole('combobox', { name: 'Event', exact: true }).click()
  await page.getByRole('option', { name: 'Reaction added', exact: true }).click()
  await slkRow.getByRole('combobox', { name: 'Channels', exact: true }).click()
  await page.getByRole('option', { name: '#incidents', exact: true }).click()
  await slkRow.getByRole('button', { name: 'Filter', exact: true }).click()
  await slkRow.getByLabel('Reactions').fill(':rotating_light:')
  expect(state.getSlackChannelFetchCount()).toBeGreaterThan(0)

  // 5. Connected apps (Composio) trigger + schema-driven config fields
  await addTrigger.click()
  await page.getByRole('menuitem', { name: 'Connected apps', exact: true }).click()
  const cmpRow = create.locator('[data-slot="automation-event-row"]').nth(3)
  await cmpRow.getByRole('combobox', { name: 'App', exact: true }).click()
  await page.getByRole('option', { name: 'Gmail', exact: true }).click()
  await cmpRow.getByRole('combobox', { name: 'Trigger', exact: true }).click()
  await page.getByRole('option', { name: 'New email received', exact: true }).click()
  await cmpRow.getByLabel('Label').fill('ALERTS')
  const tagsInput = cmpRow.getByLabel('Tags')
  await tagsInput.click()
  await tagsInput.pressSequentially('urgent, billing')
  await expect(tagsInput).toHaveValue('urgent, billing')
  await expect(cmpRow.getByRole('combobox', { name: 'Mode', exact: true })).toContainText('Select…')

  // 6. Webhook trigger (Group events + Wait time + Run condition)
  await addTrigger.click()
  await page.getByRole('menuitem', { name: 'Webhook', exact: true }).click()
  const whCard = create.locator('[data-slot="automation-webhook"]')
  await expect(whCard).toBeVisible()
  await whCard.getByRole('switch', { name: 'Group events', exact: true }).click()
  await expect(whCard.getByLabel('Wait time')).toHaveValue('5')
  await whCard.getByLabel('Wait time').fill('10')
  await whCard.getByLabel('Run condition').fill('Status is firing')

  const target = create.locator('[data-slot="automation-target"]')
  await expect(target).toContainText('GitHub')
  await expect(target).toContainText('Webhook')
  await expect(target).toContainText('Slack')
  // External triggers lock Run mode to a static New thread per run pill
  await expect(create.getByRole('combobox', { name: 'Run mode', exact: true })).toHaveCount(0)
  await expect(create.locator('[data-slot="automation-run-mode"]')).toContainText('New thread per run')

  await expectNoHan(page, '[data-slot="automation-create"]')
  await assertCleanA11y(page)

  // Submit and auto-open Detail view so user can generate the Webhook URL immediately
  await create.getByRole('button', { name: 'Create automation', exact: true }).click()
  const detail = page.locator('[data-slot="automation-detail"]')
  await expect(detail).toBeVisible()
  await expect(page).toHaveURL(/automation=00000000-0000-4000-8000-000000000699/)

  const createCall = state.mutations.find((m) => m.action === 'automations.createAutomation')
  expect(createCall?.apiVersion).toBe('1')
  expect(createCall?.idempotencyKey).toBeTruthy()
  const [{ definition }] = createCall!.payload as [{ definition: Record<string, unknown> }]
  expect(definition).toMatchObject({
    title: 'Unified release monitor',
    description: 'Watch CI, Linear, Slack, Gmail, and webhooks',
    timing: { kind: 'cron', expression: '*/30 * * * 1-5' },
    eachRun: 'new_task',
    webhook: { batchMinutes: 10, runWhen: 'Status is firing' },
    events: [
      {
        source: 'github',
        event: 'pull_request_opened',
        repositories: ['v2/github.com/aspectly-labs/mikka-frontend'],
        branches: ['main'],
        runWhen: 'Touches build config',
      },
      { source: 'linear', event: 'issue_created', teams: ['team-eng'] },
      { source: 'slack', event: 'reaction_added', channels: ['C02OPS'], reactions: ['rotating_light'] },
      {
        source: 'composio',
        toolkit: 'gmail',
        trigger: 'GMAIL_NEW_GMAIL_MESSAGE',
        config: { label: 'ALERTS', tags: ['urgent', 'billing'] },
      },
    ],
  })
})

test('Webhook URL generate, one-time reveal, 2-step rotate, and History tab pending batch flush/cancel work end-to-end', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  const state = await setupAutomationsMock(page, { initialKeySet: false })
  await page.goto('/?view=automations&factory=' + BOT.id + '&automation=' + AUTO_WEBHOOK_ID)

  const detail = page.locator('[data-slot="automation-detail"]')
  const whCard = detail.locator('[data-slot="automation-webhook"]')
  await expect(whCard).toBeVisible()
  await expect(whCard).toContainText('No URL yet')

  const title = detail.getByLabel('Automation title', { exact: true })
  await title.fill('Changed incident triage')
  await expect(detail.getByRole('button', { name: 'Run now', exact: true })).toHaveCount(0)
  await expect(whCard.getByRole('button', { name: 'Generate URL' })).toHaveCount(0)
  await title.fill('Production incident triage')

  // Generate URL -> one-time reveal stays visible and preserves hydrated Owner/Pinned metadata!
  await whCard.getByRole('button', { name: 'Generate URL', exact: true }).click()
  const reveal = whCard.locator('[data-slot="webhook-url-reveal"]')
  await expect(reveal).toBeVisible()
  await expect(reveal).toContainText('/mikka/api/webhooks/automations/whk_secret_1')
  await expect(reveal.getByRole('button', { name: 'Copy URL', exact: true })).toBeVisible()
  await expect(detail).toContainText('Owner · Alex')
  await expect(detail).toContainText('Pinned')

  // Reload -> URL is masked and Rotate URL uses 2-step confirmation
  await page.reload()
  await expect(whCard.locator('[data-slot="webhook-url-reveal"]')).toHaveCount(0)
  await expect(whCard).toContainText('URL active')
  await whCard.getByRole('button', { name: 'Rotate URL', exact: true }).click()
  const confirmRotate = whCard.locator('[data-slot="webhook-rotate-confirm"]')
  await expect(confirmRotate).toBeVisible()
  expect(state.mutations.filter((m) => m.action === 'automations.automationWebhookKey')).toHaveLength(1)
  await confirmRotate.getByRole('button', { name: 'Confirm rotate', exact: true }).click()
  await expect(whCard.locator('[data-slot="webhook-url-reveal"]')).toContainText(
    '/mikka/api/webhooks/automations/whk_secret_2',
  )

  // Switch to History tab -> KPI summary + Pending batches + Flush now & Cancel batch
  await detail.getByText('History', { exact: true }).click()
  const summary = detail.locator('[data-slot="automation-runs-summary"]')
  await expect(summary).toBeVisible()
  await expect(summary).toContainText('Total')
  await expect(summary).toContainText('Succeeded')
  const batchesSection = detail.locator('[data-slot="automation-webhook-batches"]')
  const batchItems = batchesSection.locator('[data-slot="webhook-batch-item"]')
  await expect(batchItems).toHaveCount(2)
  await expect(batchItems.first()).toContainText('3 requests')
  await expect(batchItems.nth(1)).toContainText('1 request')

  await expectNoHan(page, '[data-slot="automation-detail"]')
  await assertCleanA11y(page)

  // Flush first batch & cancel second batch -> zero parse/runtime error alerts!
  await batchItems.first().getByRole('button', { name: 'Run now', exact: true }).click()
  await expect(batchItems.first().getByText('Queued', { exact: true })).toHaveClass(/\bbg-muted\b/)
  await expect(detail.getByRole('alert')).toHaveCount(0)
  await batchItems.nth(1).getByRole('button', { name: 'Cancel batch', exact: true }).click()
  await expect(batchItems.nth(1)).toContainText('Cancelled')
  await expect(detail.getByRole('alert')).toHaveCount(0)

  for (const action of [
    'automations.automationWebhookKey',
    'automations.flushAutomationBatch',
    'automations.cancelAutomationBatch',
  ]) {
    const rec = state.mutations.find((m) => m.action === action)
    expect(rec?.apiVersion).toBe('1')
    expect(rec?.idempotencyKey).toBeTruthy()
  }
})

test('captures 1440x900 Light/Dark verification screenshots when CAPTURE_AUTOMATIONS_SHOTS is set', async ({
  browser,
}) => {
  const outDir = process.env.CAPTURE_AUTOMATIONS_SHOTS
  test.skip(!outDir, 'Set CAPTURE_AUTOMATIONS_SHOTS=<dir> to capture verification screenshots')
  mkdirSync(outDir!, { recursive: true })

  for (const locale of ['en-US', 'zh-CN'] as const) {
    const tag = locale === 'zh-CN' ? 'zh' : 'en'
    const context = await browser.newContext({
      baseURL: 'http://127.0.0.1:4182',
      locale,
      viewport: { width: 1440, height: 900 },
    })
    const page = await context.newPage()
    await setupAutomationsMock(page, { initialKeySet: true })

    // Light screenshots
    await page.goto('/?view=automations')
    await expect(page.locator('[data-slot="automation-row"]')).toHaveCount(3)
    if (locale === 'zh-CN') {
      const txt = await page.locator('[data-slot="automations-page"]').innerText()
      expect(txt).not.toContain('会话')
      expect(txt).not.toContain('Checks failed')
      expect(txt).not.toContain('Pull request opened')
    } else {
      await expectNoHan(page, '[data-slot="automations-page"]')
    }
    await page.screenshot({ path: join(outDir!, `${tag}-light-list.png`) })

    // Create canvas with Schedule + GitHub + Webhook triggers visible
    await page
      .getByRole('button', { name: locale === 'zh-CN' ? '新建自动化' : 'New automation', exact: true })
      .click()
    const create = page.locator('[data-slot="automation-create"]')
    await expect(create).toBeVisible()
    await create
      .getByLabel(locale === 'zh-CN' ? '标题' : 'Title')
      .fill(locale === 'zh-CN' ? '发布异常自动分诊' : 'Release anomaly triage')
    const addBtn = create.getByRole('button', {
      name: locale === 'zh-CN' ? '添加触发器' : 'Add trigger',
      exact: true,
    })
    await addBtn.click()
    await page
      .getByRole('menuitem', { name: locale === 'zh-CN' ? '定时触发' : 'On a schedule', exact: true })
      .click()
    await addBtn.click()
    await page.getByRole('menuitem', { name: 'GitHub', exact: true }).click()
    const ghRow = create.locator('[data-slot="automation-event-row"]').first()
    await ghRow
      .getByRole('combobox', { name: locale === 'zh-CN' ? '仓库' : 'Repositories', exact: true })
      .click()
    await page.getByRole('option', { name: 'aspectly-labs/mikka-frontend', exact: true }).click()
    await addBtn.click()
    await page.getByRole('menuitem', { name: 'Webhook', exact: true }).click()
    const groupSwitch = create.getByRole('switch', {
      name: locale === 'zh-CN' ? '合并事件' : 'Group events',
      exact: true,
    })
    await groupSwitch.click()
    await expect(groupSwitch).toHaveAttribute('aria-checked', 'true')
    await create.getByLabel(locale === 'zh-CN' ? '等待时间' : 'Wait time').waitFor({ state: 'visible' })
    await groupSwitch.blur()
    await page.waitForTimeout(200)
    await page.screenshot({ path: join(outDir!, `${tag}-light-create.png`) })

    // Detail Configuration & History (Light)
    await page.goto('/?view=automations&factory=' + BOT.id + '&automation=' + AUTO_WEBHOOK_ID)
    const detail = page.locator('[data-slot="automation-detail"]')
    await expect(detail.locator('[data-slot="automation-webhook"]')).toBeVisible()
    await page.screenshot({ path: join(outDir!, `${tag}-light-detail-config.png`) })

    await detail.getByText(locale === 'zh-CN' ? '运行历史' : 'History', { exact: true }).click()
    await expect(detail.locator('[data-slot="webhook-batch-item"]')).toHaveCount(2)
    await page.screenshot({ path: join(outDir!, `${tag}-light-detail-runs.png`) })

    // Switch to Dark mode via Settings -> Appearance
    await page.goto('/?view=settings&section=appearance')
    await page.getByRole('button', { name: locale === 'zh-CN' ? '深色' : 'Dark', exact: true }).click()
    await expect(page.locator('html')).toHaveClass(/dark/)

    await page.goto('/?view=automations')
    await expect(page.locator('[data-slot="automation-row"]')).toHaveCount(3)
    await page.screenshot({ path: join(outDir!, `${tag}-dark-list.png`) })

    await page.goto('/?view=automations&factory=' + BOT.id + '&automation=' + AUTO_WEBHOOK_ID)
    await expect(detail.locator('[data-slot="automation-webhook"]')).toBeVisible()
    await page.screenshot({ path: join(outDir!, `${tag}-dark-detail-config.png`) })

    await detail.getByText(locale === 'zh-CN' ? '运行历史' : 'History', { exact: true }).click()
    await expect(detail.locator('[data-slot="webhook-batch-item"]')).toHaveCount(2)
    await page.screenshot({ path: join(outDir!, `${tag}-dark-detail-runs.png`) })

    await context.close()
  }
})

test('narrow history shows webhook failures and opens the recipient thread', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const state = await setupAutomationsMock(page)
  Object.assign(state.occurrences[1], {
    result: { text: 'Plain text result' },
    status: 'succeeded',
    error: null,
  })
  Object.assign(state.batches[0], {
    status: 'queued',
    runStatus: 'failed',
    failure: 'scheduleRepositoryUnavailable',
  })
  await page.goto('/?view=automations&factory=' + BOT.id + '&automation=' + AUTO_WEBHOOK_ID)
  const detail = page.locator('[data-slot="automation-detail"]')
  await expect(detail.locator('[data-slot="automation-target"]')).toContainText(
    'aspectly-labs/mikka-frontend',
  )
  await detail.getByText('History', { exact: true }).click()
  const failed = detail.locator('[data-slot="webhook-batch-item"]').first()
  await expect(detail).toContainText('Plain text result')
  await expect(failed).toContainText('Failed')
  await expect(failed).toContainText('Connect GitHub and select an accessible repository.')
  await expect(failed).not.toContainText('Queued')
  await expect(detail.locator('[data-slot="automation-history"]')).toContainText(
    'Checks failed · aspectly-labs/mikka-frontend',
  )
  await assertCleanA11y(page)
  await detail.getByRole('button', { name: 'Alertmanager latency spike triage' }).click()
  await expect(page).toHaveURL(new RegExp(THREAD_ID))
})

test.describe('Chinese automation targets', () => {
  test.use({ locale: 'zh-CN' })
  test('managed reviews stay distinct from ordinary PR filters', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    const state = await setupAutomationsMock(page)
    await page.goto('/?view=automations&factory=' + BOT.id + '&automation=' + AUTO_GITHUB_ID)
    const detail = page.locator('[data-slot="automation-detail"]')
    await expect(detail.getByRole('button', { name: '立即运行' })).toBeVisible()
    const row = detail.locator('[data-slot="automation-event-row"]')
    const repo = await row.getByRole('button', { name: /aspectly-labs/ }).boundingBox()
    const filter = await row.getByRole('button', { name: '筛选' }).boundingBox()
    expect(
      repo && filter && (repo.x + repo.width <= filter.x || repo.y + repo.height <= filter.y),
    ).toBeTruthy()
    state.schedules[1].code_review = { repository: ENV.repositoryKeys[0], enabled: true }
    await page.reload()
    await expect(detail.locator('[data-slot="automation-target"]')).toContainText('工作区代码审查')
    await expect(detail.getByRole('button', { name: '立即运行' })).toHaveCount(0)
    await expect(detail.getByRole('button', { name: '保存' })).toHaveCount(0)
    await assertCleanA11y(page)
  })
})

test('history links visible task results without treating them as threads', async ({ page }) => {
  const state = await setupAutomationsMock(page)
  const id = '00000000-0000-4000-8000-000000000802'
  Object.assign(state.occurrences[0], { result: { id, title: 'Incident ticket', status: 'todo' } })
  await page.goto('/?view=automations&factory=' + BOT.id + '&automation=' + AUTO_WEBHOOK_ID)
  const detail = page.locator('[data-slot="automation-detail"]')
  await detail.getByText('History', { exact: true }).click()
  await detail.getByRole('button', { name: 'Incident ticket' }).click()
  await expect(page).toHaveURL(new RegExp('issue=' + id))
})
