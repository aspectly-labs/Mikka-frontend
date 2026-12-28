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
      entry: 'research',
      stages: [
        {
          id: 'research',
          name: 'Research',
          workerId: 'researcher',
          skippable: true,
          to: [{ to: 'work', when: 'Context gathered and task is ready to enter work scope' }],
        },
        {
          id: 'triage',
          name: 'Triage',
          internalStage: 'clarify',
          workerId: 'triager',
          scopeId: 'work',
          skippable: true,
          to: [
            { to: 'implement', when: 'Answer outcome skips specification', rule: { outcomeIn: ['answer'] } },
            { to: 'implement', when: 'Direct request needs no specification', rule: { needsSpec: false } },
            { to: 'spec', when: 'Engineering work requires a specification' },
          ],
        },
        {
          id: 'spec',
          name: 'Spec',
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
          internalStage: 'execute',
          workerId: 'implementer',
          scopeId: 'work',
          to: [
            { to: 'completed', when: 'Answer outcome completes directly', rule: { outcomeIn: ['answer'] } },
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
          internalStage: 'review',
          workerId: 'reviewer',
          scopeId: 'work',
          skippable: true,
          to: [
            { to: 'completed', when: 'Answer outcome terminates', rule: { outcomeIn: ['answer'] } },
            { to: 'handoff', when: 'Independent review completed and ready for human handoff' },
          ],
        },
        {
          id: 'handoff',
          name: 'Handoff',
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
          entry: 'triage',
          stageIds: ['triage', 'spec', 'implement', 'review'],
          to: [{ to: 'handoff', when: 'Work scope completed' }],
        },
      ],
      gates: [
        { id: 'spec_approval', kind: 'spec_approval', name: 'Spec approval', stageId: 'spec' },
        { id: 'human_review', kind: 'human_review', name: 'Human review', stageId: 'handoff' },
      ],
      digest: 'a'.repeat(64),
      yaml: 'specVersion: 0.2.0\nid: core\nname: Core Factory\nentry: research\n',
    },
  ],
  stageCounts: {
    research: { active: 1, waiting: 0, failed: 0, total: 1 },
    triage: { active: 0, waiting: 0, failed: 0, total: 0 },
    spec: { active: 0, waiting: 1, failed: 0, total: 1 },
    implement: { active: 2, waiting: 0, failed: 0, total: 2 },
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
      id: 'researcher',
      name: 'Researcher',
      description: 'Gathers context before entering work.',
      kind: 'builtin',
      capabilityRole: 'analyst',
      stageIds: ['research'],
      conversationMode: 'isolated',
      routing: { harness: 'inherit', place: 'inherit', provider: null, model: null, effort: null },
      instructions: 'Inspect repo context.',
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
      skills: ['builtin:security-audit'],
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
  const serious = violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')
  expect(serious).toEqual([])
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
  )
  expect(overflow).toBe(true)
}

test('Factory Blueprint Visualizer renders Diagram, active highlight, single-row sidebar dock, Definition YAML, and Inspector cleanly', async ({
  page,
}) => {
  const { consoleErrors, pageErrors } = await setupWorkspace(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/?view=factory')

  const view = page.locator('[data-slot="factory-blueprint-view"]')
  await expect(view).toBeVisible()
  await expect(view.getByText('Core Factory')).toBeVisible()
  await expect(view.getByText('v0.2.0')).toBeVisible()
  await expect(view.locator('[data-slot="blueprint-scope"]')).toBeVisible()
  await expect(view.locator('[data-slot="blueprint-human-review-bar"]')).toContainText(
    '2 require human review',
  )

  // Sidebar utility dock stays strictly on 1 single horizontal row (zero wrap)
  const dockYs = await page
    .locator('[data-slot="sidebar-utility-dock"] button')
    .evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().top)))
  expect(dockYs.length).toBe(7)
  expect(new Set(dockYs).size).toBe(1)

  // English mode: zero CJK characters leaked inside the Blueprint view
  expect(await view.innerText()).not.toMatch(/[\u4e00-\u9fff]/)

  // Triage has 2 rules targeting 'implement' — diagram card deduplicates target chips
  const triageTargets = await view.locator('[data-stage-id="triage"]').innerText()
  expect(triageTargets.match(/\bimplement\b/g)).toHaveLength(1)

  // Click Implement stage -> selected card gets data-selected="true" and passes WCAG 2.2 AA contrast in Diagram mode
  await view.locator('[data-stage-id="implement"] button').click()
  await expect(view.locator('[data-stage-id="implement"]')).toHaveAttribute('data-selected', 'true')
  await assertCleanA11y(page)
  const inspector = view.locator('[data-slot="blueprint-stage-config"]')
  await expect(inspector).toContainText('Implementer')
  await inspector.getByRole('button', { name: 'Review' }).click()
  await expect(view.locator('[data-stage-id="review"]')).toHaveAttribute('data-selected', 'true')
  await expect(inspector).toContainText('Reviewer')

  // Switch back to Implement and check Executions tab shows stage title + non-color status text
  await view.locator('[data-stage-id="implement"] button').click()
  await view.getByRole('tab', { name: /Executions/ }).click()
  const execs = view.locator('[data-slot="blueprint-stage-executions"]')
  await expect(execs).toContainText('Implement')
  await expect(execs).toContainText('In progress')
  await expect(execs).toContainText('Implement blueprint diagram')

  // Switch to Definition YAML mode
  await view.getByRole('radio', { name: 'Definition' }).click()
  const def = view.locator('[data-slot="blueprint-definition"]')
  await expect(def).toContainText('core.yaml')
  await expect(def).toContainText('specVersion: 0.2.0')

  await assertCleanA11y(page)
  expect(consoleErrors).toEqual([])
  expect(pageErrors).toEqual([])
})

test('Unified Workers Settings enforces builtin read-only, skills-preserving PATCH, zero-CJK ConfirmActionModal, and Stripe headers', async ({
  page,
}) => {
  const { workerRequests, consoleErrors, pageErrors } = await setupWorkspace(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/?view=settings&section=workers')

  const panel = page.locator('[data-slot="workers-panel"]')
  await expect(panel).toBeVisible()
  await expect(panel.getByRole('heading', { name: 'Core stage workers' })).toBeVisible()
  await expect(panel.getByRole('heading', { name: 'Custom workers' })).toBeVisible()
  expect(await panel.innerText()).not.toMatch(/[\u4e00-\u9fff]/)

  // Builtin Reviewer opens read-only detail without Save button
  await panel.getByRole('button', { name: 'View Reviewer' }).click()
  const builtin = panel.locator('[data-slot="worker-builtin-detail"]')
  await expect(builtin).toContainText('Builtin · Read-only')
  await expect(builtin).toContainText('Isolated for independent review')
  await expect(builtin.getByRole('button', { name: 'Save' })).toHaveCount(0)

  // Edit existing custom worker (PATCH) retains attached skills
  await panel.getByRole('button', { name: 'Configure Docs Helper' }).click()
  await expect(panel.getByRole('button', { name: 'Collapse Docs Helper' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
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
    skills: ['builtin:security-audit'],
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
