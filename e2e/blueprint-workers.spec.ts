import { expect, test, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { createWave2FixtureState } from './fixtures'

test.use({ baseURL: process.env.E2E_WEB_URL || 'http://127.0.0.1:4182', locale: 'en-US' })

const USER_ID = '00000000-0000-4000-8000-000000000001'
const WORKSPACE = { id: '00000000-0000-4000-8000-000000000002', name: 'Aspectly Labs', kind: 'personal' }
const TEAM_WORKSPACE = { id: '00000000-0000-4000-8000-000000000006', name: 'Platform Team', kind: 'team' }
const BOT = { id: '00000000-0000-4000-8000-000000000003', name: 'Coordinator', coordinator: true as const }
const THREAD_ID = '00000000-0000-4000-8000-000000000004'
const TASK_ID = '00000000-0000-4000-8000-000000000022'
const ISSUE_ID = '00000000-0000-4000-8000-000000000021'
const EXISTING_CUSTOM_ID = '00000000-0000-4000-8000-000000000098'
const NEW_CUSTOM_ID = '00000000-0000-4000-8000-000000000099'
const ISO = '2026-12-28T22:30:00.000Z'

const SAMPLE_BLUEPRINTS = {
  version: 1,
  specVersion: '0.2.0',
  activeBlueprintId: 'core',
  blueprints: [
    {
      specVersion: '0.2.0',
      id: 'core',
      name: 'Core Factory',
      description: 'Unified Warp Factory lifecycle with visited-only stage skipping and human gates.',
      entry: 'work',
      stages: [
        {
          id: 'triage',
          name: 'Triage',
          description:
            'Clarify missing information or permissions, or answer straightforward questions directly.',
          internalStage: 'clarify',
          workerId: 'triager',
          scopeId: 'work',
          skippable: true,
          to: [
            {
              to: 'completed',
              when: 'Question answered directly without code changes',
              rule: { outcomeIn: ['answer'], directAnswer: true },
            },
            { to: 'implement', when: 'Answer outcome skips planning', rule: { outcomeIn: ['answer'] } },
            {
              to: 'implement',
              when: 'Direct request needs no plan',
              rule: { outcomeNotIn: ['answer'], needsSpec: false },
            },
            { to: 'spec', when: 'Engineering work requires a plan' },
          ],
        },
        {
          id: 'spec',
          name: 'Plan',
          description: 'Author a concrete plan and acceptance criteria.',
          internalStage: 'spec',
          workerId: 'planner',
          gate: 'spec_approval',
          scopeId: 'work',
          skippable: true,
          to: [
            {
              to: 'implement',
              when: 'Answer outcome skips specification approval',
              rule: { outcomeIn: ['answer'] },
            },
            { to: 'implement', when: 'Specification approved and ready to implement' },
          ],
        },
        {
          id: 'implement',
          name: 'Implement',
          description: 'Execute the requested change or produce the answer.',
          internalStage: 'execute',
          workerId: 'implementer',
          scopeId: 'work',
          to: [
            {
              to: 'completed',
              when: 'Answer outcome completes directly without review or handoff',
              rule: { outcomeIn: ['answer'] },
            },
            {
              to: 'completed',
              when: 'A direct thread delivered its result without an approval request',
              rule: { outcomeIn: ['deliverable'], directDelivery: true },
            },
            {
              to: 'handoff',
              when: 'Repair after an earlier independent review goes straight to handoff',
              rule: { outcomeNotIn: ['answer'], reviewed: true },
            },
            {
              to: 'review',
              when: 'Candidate ready for independent review',
              rule: { outcomeNotIn: ['answer'], reviewed: false },
            },
          ],
        },
        {
          id: 'review',
          name: 'Review',
          description: 'Independently verify acceptance criteria on the immutable candidate.',
          internalStage: 'review',
          workerId: 'reviewer',
          scopeId: 'work',
          skippable: true,
          to: [
            {
              to: 'completed',
              when: 'Answer outcome terminates without handoff',
              rule: { outcomeIn: ['answer'] },
            },
            {
              to: 'implement',
              when: 'Independent review requested changes',
              rule: { repair: true },
            },
            { to: 'handoff', when: 'Independent review completed and ready for human handoff' },
          ],
        },
        {
          id: 'handoff',
          name: 'Handoff',
          description: 'Human review, approval, and publication or acceptance of the candidate.',
          internalStage: 'approval',
          internalStages: ['approval', 'publish', 'monitor'],
          gate: 'human_review',
          skippable: true,
          to: [
            { to: 'completed', when: 'Answer outcome skips human handoff', rule: { outcomeIn: ['answer'] } },
            { to: 'completed', when: 'Human approved and changes published or accepted' },
          ],
        },
      ],
      scopes: [
        {
          id: 'work',
          name: 'Work',
          description: 'Iterative triage, planning, implementation, and independent review loop.',
          entry: 'triage',
          stageIds: ['triage', 'spec', 'implement', 'review'],
          to: [
            {
              to: 'completed',
              when: 'Question answered directly without human handoff',
              rule: { outcomeIn: ['answer'] },
            },
            {
              to: 'completed',
              when: 'A direct thread delivered its result without an approval request',
              rule: { outcomeIn: ['deliverable'], directDelivery: true },
            },
            { to: 'handoff', when: 'Work scope completed with a candidate for human review' },
          ],
        },
      ],
      gates: [
        { id: 'spec_approval', kind: 'spec_approval', name: 'Spec approval', stageId: 'spec' },
        { id: 'human_review', kind: 'human_review', name: 'Human review', stageId: 'handoff' },
      ],
      digest: 'a'.repeat(64),
      yaml: 'specVersion: 0.2.0\nid: core\nname: Core Factory\nentry: work\n',
    },
  ],
  stageCounts: {
    triage: { active: 0, waiting: 0, failed: 0, total: 0 },
    spec: { active: 0, waiting: 1, failed: 0, total: 1 },
    implement: { active: 2, waiting: 1, failed: 1, total: 4 },
    review: { active: 1, waiting: 0, failed: 0, total: 1 },
    handoff: { active: 0, waiting: 2, failed: 0, total: 2 },
  },
  recentRuns: [
    {
      id: TASK_ID,
      issueId: ISSUE_ID,
      threadId: THREAD_ID,
      title: 'Implement blueprint diagram',
      stage: 'implement',
      internalStage: 'execute',
      status: 'running',
      workStatus: 'working',
      workerId: 'implementer',
      updatedAt: ISO,
    },
  ],
  humanReviewCount: 2,
}

type MockWorker = {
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
      routing: { harness: 'codex', place: 'cloud', provider: null, model: null, effort: 'high' },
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
  await context.routeWebSocket('**/live/**', () => {})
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
          routing: { harness: 'inherit', place: 'inherit', provider: null, model: null, effort: null },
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

  return { workerRequests, consoleErrors, pageErrors }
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
  await expect(view.getByText('v0.2.0').first()).toBeVisible()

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
  await expect(flow.locator('[data-stage-id="implement"]')).toContainText('4 threads')
  await expect(flow.locator('[data-stage-id="handoff"]')).toContainText('2 threads')
  await expect(
    flow.locator('[data-stage-id="implement"] [data-slot="blueprint-run-tiles"] [data-tile-status="active"]'),
  ).toHaveCount(2)
  // Stage cards omit duplicate builtin worker names
  expect(await flow.locator('[data-stage-id="implement"]').innerText()).not.toContain('Implementer')
  await expect(view.locator('[data-slot="blueprint-human-review-bar"]')).toContainText('Needs you · 2')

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
  await expect(overviewTransitions.getByRole('button')).toHaveCount(20)
  await expect(overviewTransitions.locator('[data-route-id="work:1"]')).toContainText(
    'A direct thread delivered',
  )
  await expect(overviewTransitions.locator('[data-route-id="work:2"]')).toContainText('Work scope completed')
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
    scopeDetails.locator('[data-slot="blueprint-scope-transitions"] button[title*="Specification approved"]'),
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
  await expect(inspector).toContainText('Codex · Persistent')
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
  await expect(
    page.getByRole('button', { name: BOT.name, exact: true }).and(page.locator('[aria-pressed]')),
  ).toHaveAttribute('aria-pressed', 'true')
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
  const detail = view.getByRole('complementary', { name: 'Transition details' })
  await expect(detail.locator('[data-slot="blueprint-conditions"]')).toContainText('Direct delivery')
  const priority = detail.locator('[data-slot="blueprint-priority"]')
  await expect(priority.getByRole('button')).toHaveCount(4)
  await expect(priority.locator('[aria-current="true"]')).toHaveAttribute('data-route-id', 'implement:1')
  await priority.locator('[data-route-id="implement:3"]').click()
  await expect(detail).toContainText('Awaiting first review')
  await expect(view.locator('[data-stage-id="review"]')).toHaveAttribute('data-selected', 'true')
  await page.keyboard.press('Escape')
  await expect(routes.locator('[data-route-id="implement:3"]')).toBeFocused()
  await view.locator('[data-stage-id="review"] button').click()
  await routes.locator('[data-route-id="review:1"]').click()
  await expect(detail).toContainText('Changes requested')
  await expect(detail.getByRole('heading', { name: 'Review → Implement' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(routes.locator('[data-route-id="review:1"]')).toBeFocused()
  await page.setViewportSize({ width: 390, height: 844 })
  await view.getByRole('button', { name: 'Show details' }).click()
  await routes.locator('[data-route-id="review:2"]').click()
  await expect(detail).toContainText('If no earlier rule matches')
  await expect(detail.getByRole('button', { name: 'Handoff', exact: true })).toBeInViewport()
  await detail.getByRole('button', { name: 'Handoff', exact: true }).click()
  await expect(view.locator('[data-slot="blueprint-stage-config"]')).toContainText('Human review')
  await expect(view.locator('[data-slot="blueprint-inspector-overlay"]')).toBeVisible()
  await assertCleanA11y(page)
})

test('a stage opens its actual worker and returns to the blueprint', async ({ page }) => {
  await setupWorkspace(page)
  await page.goto('/?view=factory')
  await page.locator('[data-stage-id="implement"] button').click()
  const stage = page.locator('[data-slot="blueprint-stage-config"]')
  await expect(stage.locator('img[data-provider="codex"]')).toBeVisible()
  await stage.getByRole('button', { name: 'View details' }).click()
  await expect(page).toHaveURL(/section=workers&worker=implementer/)
  const detail = page.locator('[data-slot="worker-builtin-detail"]')
  await expect(detail.getByRole('heading', { name: 'Implementer', exact: true })).toBeInViewport()
  await expect(detail.locator('img[data-provider="codex"]')).toBeVisible()
  await expect(detail).toContainText('Read-only')
  await page.goBack()
  await expect(page.locator('[data-slot="factory-blueprint-view"]')).toBeVisible()
})

test('Configure workers changes only the selected factory default for new Bot Chat tasks', async ({
  page,
}) => {
  await setupWorkspace(page)
  await page.goto('/?view=factory')
  await page.getByRole('button', { name: 'Configure workers' }).click()
  const section = page.locator('[data-slot="dispatch-default"]')
  await expect(section).toContainText('New tasks from Coordinator')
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

test('Unified Workers Settings renders 3-column Worker cards grid with search, colored badges, builtin read-only, skills-preserving PATCH, zero-CJK ConfirmActionModal, and Stripe headers', async ({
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
  await expect(panel.locator('[data-worker-id="implementer"]')).toContainText('Builtin')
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
  await searchInput.fill('does-not-exist')
  await expect(panel).toContainText('No matching workers')
  await panel.getByRole('button', { name: 'Clear search' }).click()
  await expect(cards).toHaveCount(5)

  // Builtin Reviewer opens read-only detail without Save button
  await panel.getByRole('button', { name: 'View Reviewer' }).click()
  const builtin = panel.locator('[data-slot="worker-builtin-detail"]')
  await expect(builtin).toContainText('Builtin · Read-only')
  await expect(builtin).toContainText('Isolated for independent review')
  await expect(builtin.getByRole('button', { name: 'Save' })).toHaveCount(0)

  // Edit existing custom worker (PATCH) retains attached skills and passes a11y while card is selected
  await panel.getByRole('button', { name: 'Configure Docs Helper' }).click()
  await expect(panel.getByRole('button', { name: 'Collapse Docs Helper' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await assertCleanA11y(page)
  const editor = panel.locator('[data-slot="worker-editor"]')
  await expect(editor.locator('[data-slot="worker-routing-readonly"]')).toContainText('Context mode')
  await expect(editor.locator('[data-slot="worker-routing-readonly"]')).toContainText(
    'Inherited · Content-only',
  )
  await editor.locator('input[name="workerDescription"]').fill('Maintains docs & guides')
  await editor.getByRole('button', { name: 'Save' }).click()

  const patchReq = workerRequests.find((r) => r.method === 'PATCH')
  expect(patchReq?.body).toEqual({
    name: 'Docs Helper',
    description: 'Maintains docs & guides',
    instructions: 'Keep docs concise.',
    skills: ['official:security-review'],
    enabled: true,
    version: 2,
  })

  // Create a custom worker sends strictly content-only fields + Stripe headers
  await panel.getByRole('button', { name: 'New worker' }).click()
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
