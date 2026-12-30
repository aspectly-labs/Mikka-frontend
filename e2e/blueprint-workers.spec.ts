import { coreBlueprint } from '../packages/patterns/src/fixtures/core-blueprint'
import { expect, test, type Page, type WebSocketRoute } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { createWave2FixtureState } from './fixtures'

test.use({ baseURL: process.env.E2E_WEB_URL || 'http://127.0.0.1:4182', locale: 'en-US' })

const USER_ID = '00000000-0000-4000-8000-000000000001'
const WORKSPACE = { id: '00000000-0000-4000-8000-000000000002', name: 'Aspectly Labs', kind: 'personal' }
const TEAM_WORKSPACE = { id: '00000000-0000-4000-8000-000000000006', name: 'Platform Team', kind: 'team' }
const BOT = {
  id: '00000000-0000-4000-8000-000000000003',
  name: 'Coordinator',
  factoryName: null,
  coordinator: true as const,
}
const THREAD_ID = '00000000-0000-4000-8000-000000000004'
const TASK_ID = '00000000-0000-4000-8000-000000000022'
const ISSUE_ID = '00000000-0000-4000-8000-000000000021'
const EXISTING_CUSTOM_ID = '00000000-0000-4000-8000-000000000098'
const NEW_CUSTOM_ID = '00000000-0000-4000-8000-000000000099'
const ISO = '2026-12-28T22:30:00.000Z'
const PLAN = { kind: 'subscription', connectionId: '00000000-0000-4000-8000-000000000076' } as const
const KEY = { kind: 'api_key', keyId: '00000000-0000-4000-8000-000000000077' } as const
const ANTHROPIC = { kind: 'subscription', connectionId: '00000000-0000-4000-8000-000000000078' } as const

const SAMPLE_BLUEPRINTS = {
  blueprint: coreBlueprint,
  stageCounts: {
    triage: { active: 0, waiting: 0, failed: 0, total: 0 },
    spec: { active: 0, waiting: 1, failed: 0, total: 1 },
    implement: { active: 1, waiting: 0, failed: 0, total: 2 },
    review: { active: 0, waiting: 0, failed: 0, total: 0 },
    handoff: { active: 0, waiting: 0, failed: 0, total: 0 },
  },
  recentRuns: [
    {
      id: TASK_ID,
      issueId: ISSUE_ID,
      threadId: THREAD_ID,
      title: 'Implement blueprint diagram',
      stage: 'implement',
      internalStage: 'execute',
      transitionIds: ['start', 'start:work', 'triage:2'],
      status: 'running',
      workStatus: 'working',
      workerId: 'implementer',
      updatedAt: ISO,
    },
    {
      id: '00000000-0000-4000-8000-000000000026',
      issueId: '00000000-0000-4000-8000-000000000025',
      threadId: '00000000-0000-4000-8000-000000000024',
      title: 'Plan the import preview',
      stage: 'spec',
      internalStage: 'spec',
      transitionIds: ['start', 'start:work', 'triage:3'],
      status: 'passed',
      workStatus: 'needs_you',
      workerId: 'planner',
      updatedAt: ISO,
    },
    {
      id: '00000000-0000-4000-8000-000000000028',
      issueId: null,
      threadId: '00000000-0000-4000-8000-000000000027',
      title: 'Export the weekly report',
      stage: 'implement',
      internalStage: 'execute',
      transitionIds: ['start', 'start:work', 'triage:2', 'implement:1', 'work:1'],
      status: 'passed',
      workStatus: 'done',
      workerId: null,
      updatedAt: ISO,
    },
  ],
  needsYouCount: 1,
}

type MockWorker = {
  icon?: string
  color?: string
  id: string
  name: string
  description: string
  kind: 'builtin' | 'custom'
  capabilityRole: 'classifier' | 'analyst' | 'implementer' | 'reviewer'
  stageIds: string[]
  conversationMode: 'isolated' | 'persistent'
  routing: {
    harness: 'inherit' | 'claude_code' | 'codex' | 'eve_factory'
    place: 'inherit' | 'cloud' | 'device'
    provider: string | null
    model: string | null
    effort: 'low' | 'medium' | 'high' | 'xhigh' | 'max' | null
    source?: typeof PLAN | typeof KEY | typeof ANTHROPIC
  }
  instructions: string
  skills: string[]
  enabled: boolean
  version?: number
  archivedAt: string | null
}

function initialWorkers(): MockWorker[] {
  return [
    {
      id: 'triager',
      name: 'Triager',
      description: 'Classifies incoming requests, clarifies scope, and answers simple questions.',
      kind: 'builtin',
      capabilityRole: 'classifier',
      stageIds: ['triage'],
      conversationMode: 'isolated',
      routing: { harness: 'inherit', place: 'inherit', provider: null, model: null, effort: null },
      instructions: 'Triage requests accurately.',
      skills: [],
      enabled: true,
      archivedAt: null,
    },
    {
      id: 'planner',
      name: 'Planner',
      description: 'Writes a concise implementation plan with acceptance criteria.',
      kind: 'builtin',
      capabilityRole: 'analyst',
      stageIds: ['spec'],
      conversationMode: 'isolated',
      routing: { harness: 'inherit', place: 'inherit', provider: null, model: null, effort: null },
      instructions: 'Draft concrete plans.',
      skills: [],
      enabled: true,
      archivedAt: null,
    },
    {
      id: 'implementer',
      name: 'Implementer',
      description: 'Implements changes with persistent context.',
      kind: 'builtin',
      capabilityRole: 'implementer',
      stageIds: ['implement'],
      conversationMode: 'persistent',
      routing: {
        harness: 'codex',
        place: 'inherit',
        provider: null,
        model: 'gpt-5',
        source: PLAN,
        effort: 'high',
      },
      instructions: 'Implement cleanly.',
      skills: [],
      enabled: true,
      archivedAt: null,
    },
    {
      id: 'reviewer',
      name: 'Reviewer',
      description: 'Independently inspects candidates in an isolated session.',
      kind: 'builtin',
      capabilityRole: 'reviewer',
      stageIds: ['review'],
      conversationMode: 'isolated',
      routing: { harness: 'inherit', place: 'inherit', provider: null, model: null, effort: null },
      instructions: 'Challenge every defensive branch.',
      skills: [],
      enabled: true,
      archivedAt: null,
    },
    {
      id: EXISTING_CUSTOM_ID,
      name: 'Docs Helper',
      description: 'Maintains API docs',
      icon: 'lines',
      color: 'teal',
      kind: 'custom',
      capabilityRole: 'implementer',
      stageIds: ['implement'],
      conversationMode: 'isolated',
      routing: { harness: 'inherit', place: 'inherit', provider: null, model: null, effort: null },
      instructions: 'Keep docs concise.',
      skills: ['official:security-review'],
      enabled: true,
      version: 2,
      archivedAt: null,
    },
  ]
}

async function setupWorkspace(page: Page, opts?: { failBlueprints?: boolean }) {
  const workers = initialWorkers()
  const workerRequests: { method: string; path: string; headers: Record<string, string>; body: unknown }[] =
    []
  const wave2 = createWave2FixtureState({
    userId: USER_ID,
    personalWorkspace: WORKSPACE,
    teamWorkspace: TEAM_WORKSPACE,
    coordinatorBot: BOT,
    getCurrentWorkspace: () => WORKSPACE,
  })
  const consoleErrors: string[] = []
  const pageErrors: string[] = []
  page.on('console', (msg) => {
    if (msg.type() === 'error' && (!opts?.failBlueprints || !msg.text().includes('status of 500')))
      consoleErrors.push(msg.text())
  })
  page.on('pageerror', (err) => pageErrors.push(err.message))

  const context = page.context()
  const sockets = new Set<WebSocketRoute>()
  let paused = false
  await context.routeWebSocket('**/live/**', (socket) => {
    sockets.add(socket)
    socket.onClose(() => sockets.delete(socket))
  })
  await context.route('**/mikka/api/**', async (route) => {
    const req = route.request()
    const path = new URL(req.url()).pathname
    const method = req.method()

    if (path.endsWith('/workspace/switcher')) {
      return route.fulfill({
        json: {
          currentAccountId: USER_ID,
          workspace: WORKSPACE,
          accounts: [{ id: USER_ID, email: 'alex@aspectly.test', choices: [WORKSPACE, TEAM_WORKSPACE] }],
        },
      })
    }
    if (path.endsWith('/live/ticket')) {
      return route.fulfill({
        json: { url: 'ws://127.0.0.1:4182/live/test', protocol: 'test', expiresAt: Date.now() + 60_000 },
      })
    }
    if (path.endsWith('/factory/blueprints') && method === 'GET') {
      if (opts?.failBlueprints) {
        return route.fulfill({
          status: 500,
          headers: { 'X-Request-Id': 'req_bp_fail_500' },
          json: { error: { code: 'internal_error', requestId: 'req_bp_fail_500' } },
        })
      }
      return route.fulfill({ json: SAMPLE_BLUEPRINTS })
    }
    if (path.endsWith('/factory/agent-profiles') && method === 'GET') {
      return route.fulfill({
        json: {
          profiles: workers.filter((w) => w.kind === 'custom'),
          catalog: {
            skills: [
              {
                id: 'security-review',
                name: 'Security review',
                source: 'official',
                description: 'Review the change',
                available: true,
              },
              {
                id: 'performance-investigation',
                name: 'Performance investigation',
                source: 'official',
                description: 'Measure before changing',
                available: true,
              },
              {
                id: 'personal:' + THREAD_ID,
                name: 'Disabled skill',
                source: 'personal',
                description: 'Disabled by owner',
                available: false,
              },
            ],
          },
        },
      })
    }
    if (path.endsWith('/factory/workers')) {
      if (method === 'GET') return route.fulfill({ json: { workers } })
      if (method === 'POST') {
        const body = req.postDataJSON() as Record<string, unknown>
        workerRequests.push({ method, path, headers: req.headers(), body })
        const created: MockWorker = {
          id: NEW_CUSTOM_ID,
          name: String(body.name ?? ''),
          description: String(body.description ?? ''),
          kind: 'custom',
          capabilityRole: 'implementer',
          stageIds: ['implement'],
          conversationMode: 'isolated',
          routing: (body.routing as MockWorker['routing']) ?? {
            harness: 'inherit',
            place: 'inherit',
            provider: null,
            model: null,
            effort: null,
          },
          instructions: String(body.instructions ?? ''),
          skills: Array.isArray(body.skills) ? (body.skills as string[]) : [],
          enabled: body.enabled !== false,
          version: 1,
          archivedAt: null,
        }
        workers.push(created)
        return route.fulfill({ status: 201, json: { worker: created } })
      }
    }
    const workerMatch = path.match(/\/factory\/workers\/([^/]+)$/)
    if (workerMatch) {
      const id = decodeURIComponent(workerMatch[1])
      const idx = workers.findIndex((w) => w.id === id)
      const body = req.postData() ? (req.postDataJSON() as Record<string, unknown>) : undefined
      workerRequests.push({ method, path, headers: req.headers(), body })
      if (method === 'PATCH' && idx >= 0 && body) {
        workers[idx] = {
          ...workers[idx],
          routing: (body.routing as MockWorker['routing']) ?? workers[idx].routing,
          name: String(body.name ?? workers[idx].name),
          description: String(body.description ?? ''),
          instructions: String(body.instructions ?? ''),
          skills: Array.isArray(body.skills) ? (body.skills as string[]) : [],
          enabled: body.enabled !== false,
          version: (workers[idx].version ?? 1) + 1,
        }
        return route.fulfill({ json: { worker: workers[idx] } })
      }
      if (method === 'DELETE' && idx >= 0) {
        const [removed] = workers.splice(idx, 1)
        return route.fulfill({
          json: { archived: true, workerId: id, worker: { ...removed, archivedAt: ISO } },
        })
      }
    }
    if (await wave2.handleRest(route, path)) return
    if (path.endsWith('/rpc')) {
      const { action, args } = req.postDataJSON() as { action: string; args: unknown[] }
      if (action === 'model-order.getModelOrder')
        return route.fulfill({
          json: {
            version: 1,
            ok: true,
            result: {
              location: 'local',
              preferredHarness: 'codex',
              defaultEffort: 'medium',
              cloudReady: false,
              cloudModels: {},
              entries: [],
              threadDevices: [],
              candidates: [
                ...(!paused
                  ? [
                      {
                        model: 'gpt-5',
                        name: 'GPT-5',
                        harness: 'codex',
                        provider: 'openai',
                        source: PLAN,
                        accountLabel: 'Studio',
                        capabilities: { efforts: ['low', 'high'] },
                      },
                    ]
                  : []),
                {
                  model: 'gpt-5',
                  name: 'GPT-5',
                  harness: 'codex',
                  provider: 'openai',
                  source: KEY,
                  accountLabel: 'Work · …4500',
                  capabilities: { efforts: ['medium', 'high'], defaultEffort: 'medium' },
                },
                {
                  model: 'claude-a',
                  name: 'Claude A',
                  harness: 'claude_code',
                  provider: 'anthropic',
                  source: ANTHROPIC,
                  accountLabel: 'Studio',
                },
                {
                  model: 'claude-a',
                  name: 'Claude A',
                  harness: 'claude_code',
                  provider: 'anthropic',
                  source: KEY,
                  accountLabel: 'Studio',
                },
                {
                  model: 'claude-b',
                  name: 'Claude B',
                  harness: 'claude_code',
                  provider: 'anthropic',
                  source: ANTHROPIC,
                  accountLabel: 'Research',
                  capabilities: { efforts: ['high', 'max'] },
                },
              ],
            },
          },
        })
      const handled = wave2.handleRpc(req, action, args)
      if (handled) return route.fulfill({ json: { version: 1, ok: true, result: handled.result } })
      const defaults: Record<string, unknown> = {
        'inbox.countPending': { count: 2 },
        'inbox.list': { items: [], nextCursor: null },
        'task-runs.listConversations': { items: [], cursor: null },
        'preferences.reportTimezone': { ok: true },
        'preferences.getTimezone': { timeZone: 'UTC', detected: 'UTC', source: 'auto' },
      }
      return route.fulfill({ json: { version: 1, ok: true, result: defaults[action] ?? {} } })
    }
    return route.fulfill({ status: 404, json: { error: 'not_found' } })
  })

  async function pausePlan(notify = true) {
    paused = true
    if (!notify) return
    await expect.poll(() => sockets.size).toBeGreaterThan(0)
    for (const socket of sockets)
      socket.send(JSON.stringify({ kind: 'model_settings', id: WORKSPACE.id, rev: 1 }))
  }
  return { workerRequests, consoleErrors, pageErrors, pausePlan }
}

async function assertCleanA11y(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
    .analyze()
  expect(violations).toEqual([])
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
  )
  expect(overflow).toBe(true)
}

test('Factory Blueprint Visualizer renders @xyflow/react DAG, live tiles, Navigation map, zoom controls, Overview/Stage details, Definition YAML, and passes WCAG 2.2 AA in Light & Dark modes', async ({
  page,
}) => {
  test.slow()
  const { consoleErrors, pageErrors } = await setupWorkspace(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/?view=factory')

  const view = page.locator('[data-slot="factory-blueprint-view"]')
  await expect(view).toBeVisible()
  await expect(view.getByText('Core Factory').first()).toBeVisible()
  await expect(view.getByText('v0.2.0')).toHaveCount(0)

  // React Flow canvas mounts with connected SVG edge paths and non-zero bounding boxes
  const flow = view.locator('.react-flow')
  await expect(flow).toBeVisible()
  const edgePaths = flow.locator('.react-flow__edge-path')
  await expect.poll(() => edgePaths.count()).toBeGreaterThanOrEqual(6)
  const edgeBoxes = await edgePaths.evaluateAll((els) =>
    els.map((el) => {
      const r = el.getBoundingClientRect()
      return { w: r.width, h: r.height }
    }),
  )
  expect(edgeBoxes.every((b) => b.w > 0 || b.h > 0)).toBe(true)

  // 1-spine Start -> Work scope (4 nested stages) -> Handoff -> Completed with crisp square thread tiles
  const entry = flow.locator('[data-slot="blueprint-entry-node"]')
  await expect(entry).toContainText('Start')
  expect(await entry.innerText()).not.toContain('Foreman')
  const scope = flow.locator('[data-slot="blueprint-scope"]')
  await expect(scope).toBeVisible()
  await expect(scope).toContainText('Work')
  await expect(scope).toContainText('4 nested stages')
  const startWorkEdge = flow.locator('[data-id="start->scope:work"] .react-flow__edge-path')
  await expect(startWorkEdge).toBeAttached()
  const [startWorkBox, scopeHeaderBox, scopeFrameBox] = await Promise.all([
    startWorkEdge.evaluate((el) => {
      const r = el.getBoundingClientRect()
      return { y: r.top, height: r.height, bottom: r.bottom }
    }),
    scope.locator('button').boundingBox(),
    scope.boundingBox(),
  ])
  expect(startWorkBox.height).toBeGreaterThan(10)
  expect(scopeHeaderBox).not.toBeNull()
  expect(scopeFrameBox).not.toBeNull()
  expect(startWorkBox.bottom).toBeLessThanOrEqual(scopeFrameBox!.y + 2)
  expect(startWorkBox.bottom).toBeLessThan(scopeHeaderBox!.y)
  const handleOpacities = await flow
    .locator('.react-flow__handle')
    .evaluateAll((els) => els.map((el) => getComputedStyle(el).opacity))
  expect(handleOpacities.length).toBeGreaterThan(0)
  expect(handleOpacities.every((o) => o === '0')).toBe(true)
  await expect(flow.locator('[data-slot="blueprint-terminal-node"]')).toContainText('Completed')
  await expect(flow.locator('[data-stage-id="triage"]')).toContainText('0 threads')
  await expect(flow.locator('[data-stage-id="spec"]')).toContainText('1 thread')
  await expect(flow.locator('[data-stage-id="implement"]')).toContainText('2 threads')
  await expect(flow.locator('[data-stage-id="handoff"]')).toContainText('0 threads')
  await expect(
    flow.locator('[data-stage-id="implement"] [data-slot="blueprint-run-tiles"] [data-tile-status="active"]'),
  ).toHaveCount(1)
  // Stage cards omit duplicate builtin worker names
  expect(await flow.locator('[data-stage-id="implement"]').innerText()).not.toContain('Implementer')
  await expect(view.locator('[data-slot="blueprint-human-review-bar"]')).toContainText('Needs you · 1')

  // Compact icon-only Navigation map button with generous breathing room before Start at 1440x900 & 1280x800
  const navMapTrigger = flow.locator('[data-slot="blueprint-nav-map"] button')
  await expect(navMapTrigger).toHaveAttribute('aria-label', 'Navigation map')
  await expect(navMapTrigger).toHaveAttribute('title', 'Navigation map')
  expect((await navMapTrigger.innerText()).trim()).toBe('')
  const assertNavClearance = async () => {
    const navBox = await navMapTrigger.boundingBox()
    const entryBox = await entry.boundingBox()
    expect(navBox).not.toBeNull()
    expect(entryBox).not.toBeNull()
    expect(navBox!.width).toBeLessThanOrEqual(48)
    expect(entryBox!.x - (navBox!.x + navBox!.width)).toBeGreaterThanOrEqual(60)
  }
  await assertNavClearance()
  await page.setViewportSize({ width: 1280, height: 800 })
  await flow
    .locator('[data-slot="blueprint-zoom-controls"]')
    .getByRole('button', { name: 'Fit graph' })
    .click()
  await page.waitForTimeout(260)
  await assertNavClearance()
  await page.setViewportSize({ width: 1440, height: 900 })
  await flow
    .locator('[data-slot="blueprint-zoom-controls"]')
    .getByRole('button', { name: 'Fit graph' })
    .click()
  await page.waitForTimeout(260)

  // The icon rail keeps workspace, Factory and account navigation in one column.
  const rail = page.locator('[data-slot="factory-rail"]')
  await expect(rail).toBeVisible()
  await expect(rail.getByRole('button', { name: 'Home', exact: true })).toBeVisible()
  await expect(rail.locator('[data-slot="factory-avatar"]')).toHaveCount(1)
  const centers = await rail.getByRole('button').evaluateAll((els) =>
    els.map((el) => {
      const box = el.getBoundingClientRect()
      return box.x + box.width / 2
    }),
  )
  expect(Math.max(...centers) - Math.min(...centers)).toBeLessThanOrEqual(1)

  // English mode: zero CJK characters and zero user-facing run/runs copy in the Blueprint view
  const overviewViewText = await view.innerText()
  expect(overviewViewText).not.toMatch(/[\u4e00-\u9fff]/)
  expect(overviewViewText).not.toMatch(/\bruns?\b/i)

  // Overview includes both entry points, all scope exits, and ordered stage rules.
  const overview = view.locator('[data-slot="blueprint-overview"]')
  await expect(overview).toBeVisible()
  await expect(overview).toContainText('Stages')
  await expect(view.getByRole('tab', { name: /Threads/ })).toBeVisible()
  const overviewTransitions = view.locator('[data-slot="blueprint-overview-transitions"]')
  const overviewTransText = await overviewTransitions.innerText()
  expect(overviewTransText).toContain('Start')
  expect(overviewTransText).toContain('Work')
  expect(overviewTransText).toContain('Handoff')
  expect(overviewTransText).toContain('Triage')
  await expect(overviewTransitions.getByRole('button')).toHaveCount(18)
  await expect(overviewTransitions.locator('[data-route-id="work:1"]')).toContainText(
    'files can be delivered',
  )
  await expect(overviewTransitions.locator('[data-route-id="work:2"]')).toContainText(
    'candidate needs a decision',
  )
  await assertCleanA11y(page)

  // Zoom controls adjust viewport transform cleanly
  const viewportEl = flow.locator('.react-flow__viewport')
  const beforeZoom = await viewportEl.getAttribute('style')
  const zoomControls = flow.locator('[data-slot="blueprint-zoom-controls"]')
  await zoomControls.getByRole('button', { name: 'Zoom in' }).click()
  await expect.poll(() => viewportEl.getAttribute('style')).not.toBe(beforeZoom)
  await zoomControls.getByRole('button', { name: 'Zoom out' }).click()
  await zoomControls.getByRole('button', { name: 'Fit graph' }).click()

  // Floating top-right Diagram/Definition switcher + floating collapsible right Inspector card
  await expect(flow.locator('[data-slot="blueprint-mode-switcher"]')).toBeVisible()
  const inspectorCard = view.locator('[data-slot="blueprint-inspector-card"]')
  await expect(inspectorCard).toBeVisible()
  await inspectorCard.getByRole('button', { name: 'Hide details' }).click()
  await expect(inspectorCard).toHaveCount(0)
  await flow.getByRole('button', { name: 'Show details' }).click()
  await expect(inspectorCard).toBeVisible()

  // Level 2 Scope details: click Work Scope header on canvas -> badge + Nested stages + compact 1-line transitions + calm edges (no Direct answer pills)
  await scope.locator('button').click()
  const scopeDetails = view.locator('[data-slot="blueprint-scope-details"]')
  await expect(scopeDetails).toBeVisible()
  await expect(scope).toHaveAttribute('data-selected', 'true')
  await expect(scopeDetails.locator('[data-slot="blueprint-stage-badge"]')).toBeVisible()
  await expect(scopeDetails).toContainText('Nested stages')
  await expect(scopeDetails.locator('[data-slot="blueprint-scope-transitions"]')).toContainText(
    'Plan → Implement',
  )
  await expect(
    scopeDetails.locator(
      '[data-slot="blueprint-scope-transitions"] button[title*="owner approves the plan"]',
    ),
  ).toHaveCount(1)
  expect(await flow.locator('.react-flow__edgelabel-renderer').innerText()).not.toContain('Direct answer')
  await expect(scopeDetails.getByRole('tab', { name: /Threads/ })).toBeVisible()
  expect(await scopeDetails.innerText()).not.toMatch(/\bruns?\b/i)
  await assertCleanA11y(page)

  // Level 3 Stage details from Scope: click Implement -> colored badge, Worker, stage description and individual transitions
  await scopeDetails.getByRole('button', { name: 'Implement', exact: true }).click()
  await expect(flow.locator('[data-stage-id="implement"]')).toHaveAttribute('data-selected', 'true')
  const implementEdgeLabels = await flow
    .locator('.react-flow__edge-text')
    .evaluateAll((els) => els.map((el) => (el.textContent ?? '').trim()))
  expect(implementEdgeLabels).toContain('Skip plan')
  expect(implementEdgeLabels).toContain('Rework')
  expect(implementEdgeLabels).not.toContain('Direct answer')
  expect(implementEdgeLabels).not.toContain('After review')
  const scopeBox = await scope.boundingBox()
  const skipPlanPillBox = await flow
    .locator('.react-flow__edge-textwrapper', { hasText: 'Skip plan' })
    .boundingBox()
  expect(scopeBox).not.toBeNull()
  expect(skipPlanPillBox).not.toBeNull()
  expect(skipPlanPillBox!.x).toBeGreaterThanOrEqual(scopeBox!.x + scopeBox!.width)
  await assertCleanA11y(page)
  const stageDetails = view.locator('[data-slot="blueprint-stage-details"]')
  await expect(stageDetails.locator('[data-slot="blueprint-stage-badge"]')).toBeVisible()
  const inspector = view.locator('[data-slot="blueprint-stage-config"]')
  await expect(inspector).toContainText('Implementer')
  await expect(inspector).toContainText('Codex · gpt-5 · high · Persistent')
  await expect(inspector).toContainText('Implement → Review')
  await expect(inspector).toContainText('Implement → Completed')
  await expect(inspector).toContainText('Human gates')
  await expect(inspector.locator('[data-slot="blueprint-stage-transitions"] button')).toHaveCount(4)
  await expect(inspector.getByRole('heading', { name: 'Human gates' })).toBeInViewport()
  expect(await inspector.innerText()).not.toContain('Nested stages')
  expect(await inspector.innerText()).not.toMatch(/outcome=|reviewed=|needsSpec=/)
  expect(await stageDetails.innerText()).not.toMatch(/\bruns?\b/i)

  // Selecting Triage shows Direct answer strictly on Triage -> Completed, clear of Work container border
  await flow.locator('[data-stage-id="triage"] button').click()
  const triageEdgeLabels = await flow
    .locator('.react-flow__edge-text')
    .evaluateAll((els) => els.map((el) => (el.textContent ?? '').trim()))
  expect(triageEdgeLabels).toContain('Direct answer')
  expect(triageEdgeLabels).toContain('Skip plan')
  const directAnswerPillBox = await flow
    .locator('.react-flow__edge-textwrapper', { hasText: 'Direct answer' })
    .boundingBox()
  expect(directAnswerPillBox).not.toBeNull()
  expect(directAnswerPillBox!.x).toBeGreaterThanOrEqual(scopeBox!.x + scopeBox!.width)

  // Click ← Work returns cleanly to Level 2 Scope details, then ← Overview returns to Level 1 Overview
  await stageDetails.getByRole('button', { name: 'Work', exact: true }).click()
  await expect(scopeDetails).toBeVisible()
  await scopeDetails.getByRole('button', { name: 'Overview' }).click()
  await expect(overview).toBeVisible()

  // Navigation map opens and jumps cleanly to top-level Handoff stage -> ← Overview returns to Overview
  await navMapTrigger.click()
  await page.getByRole('menuitem', { name: /Handoff/ }).click()
  await expect(flow.locator('[data-stage-id="handoff"]')).toHaveAttribute('data-selected', 'true')
  await stageDetails.getByRole('button', { name: 'Overview' }).click()
  await expect(overview).toBeVisible()

  // Click Implement on canvas -> transition jump to Review -> switch back & verify Threads tab
  await flow.locator('[data-stage-id="implement"] button').click()
  await inspector.locator('[data-route-id="implement:3"]').click()
  const rulePanel = view.locator('[data-slot="blueprint-transition-details"]')
  await expect(rulePanel.getByRole('heading', { name: 'Implement → Review' })).toBeVisible()
  await rulePanel.getByRole('button', { name: 'Review', exact: true }).click()
  await expect(flow.locator('[data-stage-id="review"]')).toHaveAttribute('data-selected', 'true')
  await expect(inspector).toContainText('Reviewer')
  await view.getByRole('tab', { name: /Threads/ }).click()
  await expect(view.locator('[data-slot="blueprint-stage-executions"]')).toContainText(
    'No recent threads in this stage',
  )
  await flow.locator('[data-stage-id="implement"] button').click()
  const execs = view.locator('[data-slot="blueprint-stage-executions"]')
  await expect(execs).toContainText('Implement')
  await expect(execs.locator('[data-state="working"]')).toHaveText('Working')
  await expect(execs.getByRole('button', { name: /Implement blueprint diagram/ })).toBeEnabled()
  await expect(execs).toContainText('Implement blueprint diagram')
  expect(await view.innerText()).not.toMatch(/\bruns?\b/i)

  // Dark mode WCAG 2.2 AA check on Diagram
  await page.evaluate(() => document.documentElement.classList.add('dark'))
  await assertCleanA11y(page)
  await page.evaluate(() => document.documentElement.classList.remove('dark'))

  // Switch to Definition YAML mode via floating top-right switcher
  await view.getByRole('radio', { name: 'Definition' }).click()
  const def = view.locator('[data-slot="blueprint-definition"]')
  await expect(def).toContainText('core.yaml')
  await expect(def).toContainText('specVersion: 0.2.0')
  await assertCleanA11y(page)

  // Narrow mobile viewport (390x844): inspector collapses so canvas stays full-width, and opens as overlay
  await view.getByRole('radio', { name: 'Diagram' }).click()
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(inspectorCard).toHaveCount(0)
  const narrowCanvasBox = await flow.boundingBox()
  expect(narrowCanvasBox).not.toBeNull()
  expect(narrowCanvasBox!.width).toBeGreaterThanOrEqual(320)
  await flow.getByRole('button', { name: 'Show details' }).click()
  const overlay = view.locator('[data-slot="blueprint-inspector-overlay"]')
  await expect(overlay).toBeVisible()
  await overlay.getByRole('button', { name: 'Hide details' }).click()
  await expect(overlay).toHaveCount(0)
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth),
  ).toBe(true)

  expect(consoleErrors).toEqual([])
  expect(pageErrors).toEqual([])
})

test('a recent Blueprint entry opens its own thread, and Back restores the Factory', async ({ page }) => {
  await setupWorkspace(page)
  await page.goto('/?view=factory')
  const view = page.locator('[data-slot="factory-blueprint-view"]')
  await view.locator('[data-stage-id="implement"] button').click()
  await view.getByRole('tab', { name: /Threads/ }).click()
  const read = page.waitForRequest(
    (req) =>
      new URL(req.url()).pathname.endsWith('/rpc') && req.postDataJSON()?.action === 'agents.getIssueThread',
  )
  await view.getByRole('button', { name: /Implement blueprint diagram/ }).press('Enter')
  expect((await read).postDataJSON().args[1]).toBe(THREAD_ID)
  await expect.poll(() => new URL(page.url()).searchParams.get('view')).toBe('thread:' + THREAD_ID)
  await page.goBack()
  await expect(view).toBeVisible()
  await expect(view.locator('[data-stage-id="implement"]')).toHaveAttribute('data-selected', 'true')
  await expect(view.getByRole('button', { name: /Implement blueprint diagram/ })).toBeFocused()
  await expect(page.getByRole('button', { name: 'Switch factory: ' + WORKSPACE.name })).toBeVisible()
})

test('Blueprint routes open only threads that took that rule, and restore the route on Back', async ({
  page,
}) => {
  await setupWorkspace(page)
  await page.goto('/?view=factory')
  const view = page.locator('[data-slot="factory-blueprint-view"]')
  const routes = view.locator('[data-slot="blueprint-overview-transitions"]')
  await routes.locator('[data-route-id="triage:2"]').press('Enter')
  const detail = view.getByRole('complementary', { name: 'Transition details' })
  const runs = detail.locator('[data-slot="blueprint-runs-list"]')
  await expect(runs.getByRole('button')).toHaveCount(2)
  await expect(runs).not.toContainText('Plan the import preview')
  const active = runs.getByRole('button', { name: /Implement blueprint diagram/ })
  await active.press('Enter')
  await expect.poll(() => new URL(page.url()).searchParams.get('view')).toBe('thread:' + THREAD_ID)
  await page.goBack()
  await expect(active).toBeFocused()
  const priority = detail.locator('[data-slot="blueprint-priority"]')
  await expect(priority.locator('[aria-current="true"]')).toHaveAttribute('data-route-id', 'triage:2')
  await priority.locator('[data-route-id="triage:1"]').click()
  await expect(runs).toContainText('No recent thread took this route')
  await expect(runs.getByRole('button')).toHaveCount(0)
})

test('Blueprint preserves rule priority, selected Bot, keyboard return and activity motion', async ({
  page,
}) => {
  await setupWorkspace(page)
  await page.setViewportSize({ width: 1280, height: 800 })
  const request = page.waitForRequest((req) => new URL(req.url()).pathname.endsWith('/factory/blueprints'))
  await page.goto('/?view=factory')
  expect(new URL((await request).url()).searchParams.get('botId')).toBe(BOT.id)
  const view = page.locator('[data-slot="factory-blueprint-view"]')
  const active = view.locator('[data-stage-id="implement"] [data-slot="worker-mark"]')
  const waiting = view.locator('[data-stage-id="spec"] [data-slot="worker-mark"]')
  await expect(active).toHaveAttribute('data-motion', 'working')
  await expect(waiting).not.toHaveAttribute('data-motion', 'working')
  await expect(active).toHaveAttribute('data-icon', 'chevrons')
  await expect(waiting).toHaveAttribute('data-icon', 'lines')
  const animations = () => active.evaluate((el) => el.getAnimations({ subtree: true }).length)
  await expect.poll(animations).toBeGreaterThan(1)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect.poll(animations).toBe(0)
  const hide = view.getByRole('button', { name: 'Hide details' })
  await hide.press('Enter')
  const show = view.getByRole('button', { name: 'Show details' })
  await expect(show).toBeFocused()
  await show.press('Enter')
  await expect(view.locator('[data-slot="blueprint-inspector"]')).toBeFocused()
  await view.locator('[data-stage-id="implement"] button').click()
  const routes = view.locator('[data-slot="blueprint-stage-transitions"]')
  const direct = routes.locator('[data-route-id="implement:1"]')
  await direct.press('Enter')
  await expect(view.locator('.react-flow__edge-textwrapper', { hasText: 'Direct delivery' })).toBeVisible()
  const detail = view.getByRole('complementary', { name: 'Transition details' })
  await expect(detail.locator('[data-slot="blueprint-conditions"]')).toContainText('Direct delivery')
  const priority = detail.locator('[data-slot="blueprint-priority"]')
  const recorded = detail.locator('[data-slot="blueprint-runs-list"]')
  await expect(recorded).toContainText('Export the weekly report')
  await expect(recorded).not.toContainText('Implement blueprint diagram')
  await expect(recorded.locator('[data-state="done"]')).toBeVisible()
  await expect(priority.getByRole('button')).toHaveCount(4)
  await expect(priority.locator('[aria-current="true"]')).toHaveAttribute('data-route-id', 'implement:1')
  await priority.locator('[data-route-id="implement:3"]').click()
  await expect(recorded).toContainText('No recent thread took this route')
  await expect(detail).toContainText('Awaiting first review')
  await expect(view.locator('[data-stage-id="review"]')).toHaveAttribute('data-selected', 'true')
  await page.keyboard.press('Escape')
  await expect(routes.locator('[data-route-id="implement:3"]')).toBeFocused()
  await view.locator('[data-stage-id="review"] button').click()
  await routes.locator('[data-route-id="review:0"]').click()
  await expect(detail).toContainText('Changes requested')
  await expect(detail.getByRole('heading', { name: 'Review → Implement' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(routes.locator('[data-route-id="review:0"]')).toBeFocused()
  await page.setViewportSize({ width: 390, height: 844 })
  await view.getByRole('button', { name: 'Show details' }).click()
  await routes.locator('[data-route-id="review:1"]').click()
  await expect(detail).toContainText('If no earlier rule matches')
  await expect(detail.getByRole('button', { name: 'Handoff', exact: true })).toBeInViewport()
  await detail.getByRole('button', { name: 'Handoff', exact: true }).click()
  await expect(view.locator('[data-slot="blueprint-stage-config"]')).toContainText('Human review')
  await routes.locator('[data-route-id="handoff:0"]').click()
  await expect(view.locator('.react-flow__edge-textwrapper', { hasText: 'Revise' })).toBeVisible()
  await expect(detail.getByRole('heading', { name: 'Handoff → Implement' })).toBeVisible()
  await expect(detail).toContainText('owner requests changes')
  await expect(view.locator('[data-slot="blueprint-inspector-overlay"]')).toBeVisible()
  await assertCleanA11y(page)
})

test('a stage opens its actual worker and returns to the blueprint', async ({ page }) => {
  await setupWorkspace(page)
  await page.goto('/?view=factory')
  await page.locator('[data-stage-id="implement"] button').click()
  const stage = page.locator('[data-slot="blueprint-stage-config"]')
  await expect(stage.locator('img[data-provider="codex"]')).toBeVisible()
  await stage.getByRole('button', { name: 'Configure' }).click()
  await expect(page).toHaveURL(/section=workers&worker=implementer/)
  const detail = page.locator('[data-slot="worker-builtin-detail"]')
  await expect(detail.getByRole('heading', { name: 'Implementer', exact: true })).toBeInViewport()
  await expect(detail.locator('img[data-provider="codex"]:visible')).toBeVisible()
  await expect(detail.getByRole('combobox', { name: 'Reasoning effort' })).toContainText('High')
  await page.goBack()
  await expect(page.locator('[data-slot="factory-blueprint-view"]')).toBeVisible()
  await page.locator('[data-stage-id="review"] button').click()
  await expect(stage).toContainText('Inherit task settings · Isolated')
})

test('bare entry restores the active Worker and its Factory without overriding explicit settings links', async ({
  page,
}) => {
  await setupWorkspace(page)
  await page.goto('/?view=settings&factory=' + BOT.id)
  await expect(page.getByRole('button', { name: 'Switch factory: ' + WORKSPACE.name })).toBeVisible()
  await page.getByRole('button', { name: 'Workers', exact: true }).click()
  await page.getByRole('button', { name: 'Configure Implementer' }).click()
  const detail = page.locator('[data-slot="worker-builtin-detail"]')
  await expect(detail).toContainText('Implementer')
  const target = page.url()
  const length = await page.evaluate(() => history.length)

  await page.goto('/')
  await expect(detail).toContainText('Implementer')
  await expect(page).toHaveURL(target)
  expect(await page.evaluate(() => history.length)).toBe(length + 1)

  await page.getByRole('button', { name: 'Home', exact: true }).click()
  await expect(page).toHaveURL('/?view=inbox&factory=home')
  await page.goto('/')
  const tabs = page.getByRole('navigation', { name: 'Workspace tabs' })
  await tabs.getByRole('button', { name: 'Settings', exact: true }).click()
  await expect(page).toHaveURL(target)
  await expect(detail).toContainText('Implementer')

  await page.goto('/?view=settings&factory=home&section=workers')
  await expect(page.getByRole('button', { name: 'Configure Implementer' })).toBeVisible()
  await expect(detail).toHaveCount(0)
  await page.goto('/settings')
  await expect(page.getByRole('heading', { name: 'General', exact: true })).toBeVisible()
  await expect(page).toHaveURL('/settings')
})

test('per-worker harness, model and supported effort survive a reload without changing the other workers', async ({
  page,
}) => {
  const { workerRequests } = await setupWorkspace(page)
  await page.goto('/?view=settings&section=workers&worker=implementer')
  const detail = page.locator('[data-slot="worker-builtin-detail"]')
  const choose = async (label: string, option: string) => {
    await detail.getByRole('combobox', { name: label, exact: true }).click()
    await page.getByRole('option', { name: option, exact: true }).click()
  }
  await expect(detail.locator('img[data-provider="codex"]:visible')).toHaveCount(1)
  await choose('Harness', 'Claude Code')
  await expect(detail.getByRole('combobox', { name: 'Reasoning effort' })).toHaveCount(0)
  await expect(detail.getByRole('combobox', { name: 'Worker model' })).toHaveText('Choose model')
  await expect(detail.getByRole('button', { name: 'Save', exact: true })).toBeDisabled()
  await detail.getByRole('combobox', { name: 'Worker model' }).click()
  await expect(page.getByRole('option')).toHaveText([
    'Claude A · Studio …000078',
    'Claude A · Studio …000077',
    'Claude B · Research',
  ])
  await page.getByRole('option', { name: 'Claude B · Research', exact: true }).click()
  await choose('Reasoning effort', 'Maximum')
  await detail.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(detail).toHaveCount(0)
  expect(
    workerRequests.filter((request) => request.method === 'PATCH').map((request) => request.body),
  ).toEqual([
    {
      version: 1,
      routing: {
        harness: 'claude_code',
        model: 'claude-b',
        source: ANTHROPIC,
        effort: 'max',
        place: 'inherit',
        provider: null,
      },
    },
  ])
  await page.reload()
  await page.getByRole('button', { name: 'Configure Implementer' }).click()
  await expect(detail.getByRole('combobox', { name: 'Worker model' })).toHaveText('Claude B · Research')
  await expect(detail.getByRole('combobox', { name: 'Reasoning effort' })).toContainText('Maximum')
  await page.getByRole('button', { name: 'Configure Reviewer' }).click()
  await expect(detail.getByRole('combobox', { name: 'Harness' })).toHaveText('Inherit task settings')
  await expect(detail.getByRole('combobox', { name: 'Worker model' })).toHaveCount(0)
  await expect(detail.getByRole('combobox', { name: 'Reasoning effort' })).toHaveCount(0)
})

test('Worker account pause never replaces a saved subscription with the same model on an API key', async ({
  page,
}) => {
  const { workerRequests, pausePlan } = await setupWorkspace(page)
  await page.goto('/?view=settings&section=workers&worker=implementer')
  const detail = page.locator('[data-slot="worker-builtin-detail"]')
  const model = detail.getByRole('combobox', { name: 'Worker model' })
  const effort = detail.getByRole('combobox', { name: 'Reasoning effort' })
  const save = detail.getByRole('button', { name: 'Save', exact: true })
  await expect(model).toHaveText('GPT-5 · Studio')
  await expect(effort).toHaveText('High')
  await model.click()
  await expect(page.getByRole('option')).toHaveText(['GPT-5 · Studio', 'GPT-5 · Work · …4500'])
  await page.keyboard.press('Escape')
  await expect(model).toBeFocused()
  await pausePlan()
  await expect(detail.getByRole('alert')).toHaveText(
    'Execution account unavailable. Reconnect or select an account.',
  )
  await expect(model).not.toContainText('Work')
  await expect(effort).toHaveCount(0)
  await expect(save).toBeDisabled()
  await model.press('Enter')
  const alternate = page.getByRole('option', { name: 'GPT-5 · Work · …4500' })
  await expect(alternate).toHaveAttribute('aria-selected', 'false')
  await alternate.click()
  await expect(detail.getByRole('alert')).toHaveCount(0)
  await expect(effort).toHaveText('Medium')
  await expect(save).toBeEnabled()
  await assertCleanA11y(page)
  await save.click()
  await expect(detail).toHaveCount(0)
  expect(workerRequests).toHaveLength(1)
  expect(workerRequests[0].headers['idempotency-key']).toBeTruthy()
  expect(workerRequests[0].body).toEqual({
    version: 1,
    routing: {
      harness: 'codex',
      place: 'inherit',
      provider: null,
      source: KEY,
      model: 'gpt-5',
      effort: null,
    },
  })
  await page.reload()
  await page.getByRole('button', { name: 'Configure Implementer' }).click()
  await expect(model).toHaveText('GPT-5 · Work · …4500')
  await expect(effort).toHaveText('Medium')
  await detail.getByRole('combobox', { name: 'Harness' }).click()
  await page.getByRole('option', { name: 'Inherit task settings' }).click()
  await expect(model).toHaveCount(0)
  await expect(effort).toHaveCount(0)
  await save.click()
  await expect(detail).toHaveCount(0)
  expect(workerRequests[1].body).toEqual({
    version: 2,
    routing: { harness: 'inherit', place: 'inherit', provider: null, model: null, effort: null },
  })
  await page.reload()
  await page.getByRole('button', { name: 'Configure Implementer' }).click()
  await expect(detail.getByRole('combobox', { name: 'Harness' })).toHaveText('Inherit task settings')
  await expect(model).toHaveCount(0)
  await expect(effort).toHaveCount(0)
  await expect(save).toBeDisabled()
})

test('Worker settings refresh rejected credentials before a user explicitly selects a replacement', async ({
  page,
}) => {
  const { pausePlan, workerRequests } = await setupWorkspace(page)
  await page.goto('/?view=settings&section=workers&worker=implementer')
  const detail = page.locator('[data-slot="worker-builtin-detail"]')
  const model = detail.getByRole('combobox', { name: 'Worker model' })
  const save = detail.getByRole('button', { name: 'Save', exact: true })
  await expect(model).toHaveText('GPT-5 · Studio')
  await detail.getByRole('combobox', { name: 'Reasoning effort' }).click()
  await page.getByRole('option', { name: 'Low', exact: true }).click()
  await page.route(
    '**/factory/workers/implementer?workspaceId=' + WORKSPACE.id,
    async (route) => {
      expect(route.request().postDataJSON().routing.source).toEqual(PLAN)
      await pausePlan(false)
      return route.fulfill({
        status: 409,
        headers: { 'x-request-id': 'worker-account-removed' },
        json: { error: 'agentProfileModelUnavailable' },
      })
    },
    { times: 1 },
  )
  await save.click()
  await expect(detail.getByRole('button', { name: 'Copy request ID' })).toContainText(
    'worker-account-removed',
  )
  await expect(
    detail.getByText('Execution account unavailable. Reconnect or select an account.'),
  ).toBeVisible()
  await expect(save).toBeDisabled()
  await model.click()
  await expect(page.getByRole('option')).toHaveText(['GPT-5 · Work · …4500'])
  await page.getByRole('option').click()
  await expect(save).toBeEnabled()
  await save.click()
  await expect(detail).toHaveCount(0)
  expect(workerRequests.map((request) => request.body)).toEqual([
    {
      version: 1,
      routing: {
        harness: 'codex',
        source: KEY,
        model: 'gpt-5',
        effort: null,
        place: 'inherit',
        provider: null,
      },
    },
  ])
})

test('Custom Worker requires an explicit account after harness selection and clears effort on source changes', async ({
  page,
}) => {
  const { workerRequests } = await setupWorkspace(page)
  await page.goto('/?view=settings&section=workers')
  const open = page.getByRole('button', { name: 'Configure Docs Helper' })
  await open.click()
  const editor = page.locator('[data-slot="worker-editor"]')
  const model = editor.getByRole('combobox', { name: 'Worker model' })
  const effort = editor.getByRole('combobox', { name: 'Reasoning effort' })
  const save = editor.getByRole('button', { name: 'Save', exact: true })
  await editor.getByRole('combobox', { name: 'Harness' }).click()
  await page.getByRole('option', { name: 'Codex', exact: true }).click()
  await expect(model).toHaveText('Choose model')
  await expect(save).toBeDisabled()
  await editor.locator('input[name="workerName"]').press('Enter')
  await model.click()
  expect(workerRequests).toHaveLength(0)
  await page.getByRole('option', { name: 'GPT-5 · Studio' }).click()
  await effort.click()
  await page.getByRole('option', { name: 'High', exact: true }).click()
  await expect(effort).toHaveText('High')
  await model.click()
  await page.getByRole('option', { name: 'GPT-5 · Work · …4500' }).click()
  await expect(effort).toHaveText('Medium')
  await effort.click()
  await expect(page.getByRole('option')).toHaveText(['Default effort', 'Medium', 'High'])
  await page.getByRole('option', { name: 'High', exact: true }).click()
  await save.click()
  await expect(editor).toHaveCount(0)
  expect(workerRequests).toHaveLength(1)
  expect(workerRequests[0].body).toMatchObject({
    routing: {
      harness: 'codex',
      place: 'inherit',
      provider: null,
      source: KEY,
      model: 'gpt-5',
      effort: 'high',
    },
  })
  await open.click()
  await expect(model).toHaveText('GPT-5 · Work · …4500')
  await expect(effort).toHaveText('High')
})

test('Configure workers changes only the selected factory default for new Bot Chat tasks', async ({
  page,
}) => {
  await setupWorkspace(page)
  await page.goto('/?view=factory')
  await page.getByRole('button', { name: 'Configure workers' }).click()
  const section = page.locator('[data-slot="dispatch-default"]')
  await expect(section).toContainText('New tasks from ' + WORKSPACE.name)
  const picker = section.getByRole('combobox', { name: 'Default worker' })
  const save = section.getByRole('button', { name: 'Save default' })
  const choose = async (label: string, expected: string | null) => {
    await picker.click()
    await expect(page.getByRole('option', { name: 'Implementer', exact: true })).toHaveCount(0)
    await page.getByRole('option', { name: label, exact: true }).click()
    await expect(save).toBeEnabled()
    const request = page.waitForRequest(
      (r) => r.method() === 'PATCH' && new URL(r.url()).pathname.endsWith('/bots/' + BOT.id),
    )
    await save.click()
    const sent = await request
    expect(sent.headers()['idempotency-key']).toBeTruthy()
    expect(new URL(sent.url()).searchParams.get('workspaceId')).toBe(WORKSPACE.id)
    expect(sent.postDataJSON()).toEqual({ defaultProfileId: expected })
    await expect(picker).toBeEnabled()
    await expect(picker).toHaveText(label)
    await expect(save).toBeDisabled()
  }
  await expect(save).toBeDisabled()
  await choose('Docs Helper', EXISTING_CUSTOM_ID)
  await page.reload()
  await expect(picker).toHaveText('Docs Helper')
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(picker).toBeInViewport()
  await expect.poll(() => section.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1)
  await choose('Default profile', null)
  await page.reload()
  await expect(picker).toHaveText('Default profile')
})

test('Worker skill picker respects availability and sends an explicit empty list on removal', async ({
  page,
}) => {
  const { workerRequests } = await setupWorkspace(page)
  await page.goto('/?view=settings&section=workers')
  const panel = page.locator('[data-slot="workers-panel"]')
  const editor = panel.locator('[data-slot="worker-editor"]')
  const open = panel.getByRole('button', { name: 'Configure Docs Helper' })
  const save = editor.getByRole('button', { name: 'Save', exact: true })
  await open.click()
  const removeReview = editor.getByRole('button', { name: 'Remove skill Security review' })
  await expect(removeReview).toBeVisible()
  await editor.getByRole('combobox', { name: 'Add skill' }).click()
  await expect(page.getByRole('option', { name: /Disabled skill|Security review/ })).toHaveCount(0)
  await page.getByRole('option', { name: /Performance investigation/ }).click()
  await expect(editor).toContainText('Measure before changing')
  await removeReview.click()
  await save.click()
  await expect(editor).toHaveCount(0)
  expect(workerRequests[0]?.body).toMatchObject({ skills: ['performance-investigation'] })
  await open.click()
  await editor.getByRole('button', { name: 'Remove skill Performance investigation' }).click()
  await save.click()
  await expect(editor).toHaveCount(0)
  expect(workerRequests[1]?.body).toMatchObject({ skills: [] })
  await open.click()
  await expect(editor.locator('[data-slot="worker-skills"]')).toContainText('0/12')
})

test('saving one worker cannot close the next worker editor', async ({ page }) => {
  await setupWorkspace(page)
  let resume!: () => void
  const save = new Promise<void>((resolve) => {
    resume = resolve
  })
  await page.route('**/factory/workers/*', async (route) => {
    if (route.request().method() === 'PATCH') await save
    return route.fallback()
  })
  await page.goto('/?view=settings&section=workers')
  const panel = page.locator('[data-slot="workers-panel"]')
  await panel.getByRole('button', { name: 'Configure Docs Helper' }).click()
  const name = panel.locator('input[name="workerName"]')
  await name.fill('Edited helper')
  const started = page.waitForRequest((r) => r.method() === 'PATCH' && r.url().includes('/factory/workers/'))
  await panel.getByRole('button', { name: 'Save', exact: true }).click()
  await started
  await panel.getByRole('button', { name: 'New worker' }).click()
  await name.fill('Unsaved notes helper')
  resume()
  await expect(panel.getByText('Edited helper', { exact: true })).toBeVisible()
  await expect(name).toHaveValue('Unsaved notes helper')
})

test('Unified Workers Settings renders 3-column Worker cards grid with search, colored badges, built-in routing, skills-preserving PATCH, zero-CJK ConfirmActionModal, and Stripe headers', async ({
  page,
}) => {
  test.slow()
  const { workerRequests, consoleErrors, pageErrors } = await setupWorkspace(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/?view=settings&section=workers')

  const panel = page.locator('[data-slot="workers-panel"]')
  await expect(panel).toBeVisible()
  await expect(panel.getByRole('heading', { name: 'Workers', level: 1 })).toBeVisible()
  expect(await panel.innerText()).not.toMatch(/[\u4e00-\u9fff]/)

  // 3-column colored-icon Worker cards grid (3 cards on row 1 at 1440x900)
  const cards = panel.locator('[data-slot="worker-card"]')
  await expect(cards).toHaveCount(5)
  await expect(panel.locator('[data-slot="worker-icon-badge"]')).toHaveCount(5)
  const cardBoxes = await cards.evaluateAll((els) =>
    els.map((el) => {
      const r = el.getBoundingClientRect()
      return { x: Math.round(r.x), y: Math.round(r.y) }
    }),
  )
  const row1 = cardBoxes.filter((b) => Math.abs(b.y - cardBoxes[0].y) <= 2)
  expect(row1.length).toBe(3)
  expect(new Set(row1.map((b) => b.x)).size).toBe(3)
  await expect(panel.locator('[data-worker-id="triager"]')).toContainText('Builtin · Classifier')
  await expect(panel.locator('[data-worker-id="implementer"]')).toContainText('Codex · gpt-5')
  expect(await panel.locator('[data-worker-id="implementer"]').innerText()).not.toContain(
    'Builtin · Implementer',
  )
  await expect(panel.locator('[data-worker-id="reviewer"]')).toContainText('Builtin')
  expect(await panel.locator('[data-worker-id="reviewer"]').innerText()).not.toContain('Builtin · Reviewer')
  await expect(panel.locator(`[data-worker-id="${EXISTING_CUSTOM_ID}"]`)).toContainText(
    'Custom · Implementer',
  )

  // Live search filters Worker cards and clears cleanly
  const searchInput = panel.getByRole('searchbox', { name: 'Search workers' })
  await searchInput.fill('Docs')
  await expect(cards).toHaveCount(1)
  await expect(cards.first()).toContainText('Docs Helper')
  await expect(cards.first().locator('[data-slot="worker-mark"]').first()).toHaveAttribute(
    'data-icon',
    'lines',
  )
  await searchInput.fill('does-not-exist')
  await expect(panel).toContainText('No matching workers')
  await panel.getByRole('button', { name: 'Clear search' }).click()
  await expect(cards).toHaveCount(5)

  // Reviewer execution is editable, isolation is fixed.
  await panel.getByRole('button', { name: 'Configure Reviewer' }).click()
  const builtin = panel.locator('[data-slot="worker-builtin-detail"]')
  await expect(builtin).toContainText('Harness')
  await expect(builtin).toContainText('Isolated for independent review')
  await expect(builtin.getByRole('button', { name: 'Save' })).toBeDisabled()

  // Edit existing custom worker (PATCH) retains attached skills and passes a11y while card is selected
  await panel.getByRole('button', { name: 'Configure Docs Helper' }).click()
  await expect(panel.getByRole('button', { name: 'Collapse Docs Helper' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await assertCleanA11y(page)
  const editor = panel.locator('[data-slot="worker-editor"]')
  await expect(editor.getByRole('combobox', { name: 'Harness' })).toHaveText('Inherit task settings')
  await editor.locator('input[name="workerDescription"]').fill('Maintains docs & guides')
  await editor.getByRole('button', { name: 'Save' }).click()

  const patchReq = workerRequests.find((r) => r.method === 'PATCH')
  expect(patchReq?.body).toEqual({
    name: 'Docs Helper',
    description: 'Maintains docs & guides',
    mark: { icon: 'lines', color: 'teal' },
    instructions: 'Keep docs concise.',
    skills: ['official:security-review'],
    enabled: true,
    version: 2,
  })

  const savedMark = cards.filter({ hasText: 'Docs Helper' }).locator('[data-slot="worker-mark"]')
  await expect(savedMark).toHaveAttribute('data-icon', 'lines')
  await expect(savedMark).toHaveAttribute('data-color', 'teal')

  // Create a custom worker sends strictly content-only fields + Stripe headers
  await panel.getByRole('button', { name: 'New worker' }).click()
  await expect(editor.getByRole('combobox', { name: 'Harness' })).toHaveText('Inherit task settings')
  await expect(editor.getByRole('combobox', { name: 'Worker model' })).toHaveCount(0)
  await expect(editor.getByRole('combobox', { name: 'Reasoning effort' })).toHaveCount(0)
  await editor.locator('input[name="workerName"]').fill('Security Auditor')
  await editor.locator('input[name="workerDescription"]').fill('Audits boundaries')
  await editor.locator('textarea[name="workerInstructions"]').fill('Verify tenant isolation')
  await editor.getByRole('button', { name: 'Save' }).click()

  await expect(panel.getByText('Security Auditor')).toBeVisible()
  const postReq = workerRequests.find((r) => r.method === 'POST')
  expect(postReq?.headers['x-mikka-api-version']).toBe('1')
  expect(postReq?.headers['idempotency-key']).toBeTruthy()
  expect(postReq?.body).toEqual({
    name: 'Security Auditor',
    description: 'Audits boundaries',
    instructions: 'Verify tenant isolation',
    enabled: true,
  })

  // Archive custom worker uses alert ConfirmActionModal with ZERO leaked CJK
  await panel.getByRole('button', { name: 'Configure Security Auditor' }).click()
  await panel.getByRole('button', { name: 'Archive worker' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  expect(await dialog.innerText()).not.toMatch(/[\u4e00-\u9fff]/)
  await expect(dialog.getByRole('button', { name: 'Close' })).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeVisible()
  await dialog.getByRole('button', { name: 'Archive', exact: true }).click()

  await expect(panel.getByText('Security Auditor')).toHaveCount(0)
  const delReq = workerRequests.find((r) => r.method === 'DELETE')
  expect(delReq?.body).toEqual({ version: 1 })
  expect(delReq?.headers['idempotency-key']).toBeTruthy()

  await assertCleanA11y(page)
  await page.evaluate(() => document.documentElement.classList.add('dark'))
  await assertCleanA11y(page)
  await page.evaluate(() => document.documentElement.classList.remove('dark'))
  expect(consoleErrors).toEqual([])
  expect(pageErrors).toEqual([])
})

test('Blueprint view surfaces real Notice with copyable Request ID and Retry on HTTP 500', async ({
  page,
}) => {
  await setupWorkspace(page, { failBlueprints: true })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/?view=factory')

  const alert = page.locator('[data-slot="factory-blueprint-view"] [role="alert"]')
  await expect(alert).toBeVisible()
  await expect(alert).toContainText('ID: req_bp_fail_500')
  await expect(alert.getByRole('button', { name: 'Retry' })).toBeVisible()
})

test('a delayed built-in Worker save refreshes the list without closing the next draft', async ({ page }) => {
  await setupWorkspace(page)
  let resume!: () => void
  const held = new Promise<void>((resolve) => {
    resume = resolve
  })
  await page.route('**/factory/workers/implementer?*', async (route) => {
    await held
    return route.fallback()
  })
  await page.goto('/?view=settings&section=workers&worker=implementer')
  const panel = page.locator('[data-slot="workers-panel"]')
  const card = panel.locator('[data-worker-id="implementer"]')
  await panel.getByRole('combobox', { name: 'Harness' }).click()
  await page.getByRole('option', { name: 'Inherit task settings' }).click()
  const started = page.waitForRequest((r) => r.method() === 'PATCH' && r.url().includes('/factory/workers/'))
  await panel.getByRole('button', { name: 'Save', exact: true }).click()
  await started
  const name = panel.locator('input[name="workerName"]')
  try {
    await panel.getByRole('button', { name: 'Configure Docs Helper' }).click()
    await name.fill('Edited while saving')
  } finally {
    resume()
  }
  await expect(card).toContainText('Inherit task settings')
  await expect(name).toHaveValue('Edited while saving')
  await expect(page).toHaveURL(new RegExp('worker=' + EXISTING_CUSTOM_ID))
})

test('Worker edits survive a failed list refresh and clear on access denial', async ({ page }) => {
  const { workerRequests } = await setupWorkspace(page)
  await page.goto('/?view=settings&section=workers&worker=' + EXISTING_CUSTOM_ID)
  const panel = page.locator('[data-slot="workers-panel"]')
  const name = panel.locator('input[name="workerName"]')
  await name.fill('In progress')
  const archive = panel.getByRole('button', { name: 'Archive worker' })
  await archive.click()
  await expect(page.getByRole('dialog')).toBeVisible()
  const error = page.getByRole('alert').filter({ hasText: 'workers-refresh' })
  const retry = error.getByRole('button', { name: 'Retry' })
  const failRefresh = async (status: number) => {
    const path = '**/factory/workers?*'
    await page.route(path, (route) =>
      route.fulfill({ status, headers: { 'x-request-id': 'workers-refresh' } }),
    )
    await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')))
    await expect(error).toBeVisible()
    await page.unroute(path)
    await expect(page.getByRole('dialog')).toBeHidden()
    await expect(panel.getByRole('button', { name: 'Save', exact: true })).toBeHidden()
    await expect(archive).toBeHidden()
    await expect(panel.getByRole('button', { name: 'New worker' })).toBeDisabled()
  }
  await failRefresh(503)
  await retry.click()
  await expect(name).toBeVisible()
  await expect(name).toHaveValue('In progress')
  await expect(page.getByRole('dialog')).toBeHidden()
  await failRefresh(403)
  await expect(name).toHaveCount(0)
  await retry.click()
  await expect(name).toHaveValue('Docs Helper')
  expect(workerRequests).toEqual([])
})
