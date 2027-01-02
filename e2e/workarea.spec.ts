import { expect, test, type Page, type WebSocketRoute } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { createWave2FixtureState, deepSeekModel } from './fixtures'

test.use({ baseURL: process.env.PLAYWRIGHT_WEB_URL ?? 'http://127.0.0.1:4182' })

const USER_ID = '00000000-0000-4000-8000-000000000001'
const WORKSPACE = { id: '00000000-0000-4000-8000-000000000002', name: 'WorkArea WS', kind: 'personal' }
const BOT = {
  id: '00000000-0000-4000-8000-000000000003',
  name: 'Coordinator',
  factoryName: null,
  coordinator: true as const,
}
const THREAD_ID = '00000000-0000-4000-8000-000000000004'
const RUN_ID = '00000000-0000-4000-8000-000000000005'
const TASK_ID = '00000000-0000-4000-8000-000000000041'
const FACTORY_TASK_ID = '00000000-0000-4000-8000-000000000051'
const CAPTURE_ID = '00000000-0000-4000-8000-000000000052'
const ENV_ID = '00000000-0000-4000-8000-000000000090'
const ISO = '2026-12-28T16:30:00.000Z'
const ZONE = { timeZone: 'UTC', detected: 'UTC', source: 'auto' }

const DOC_ID = '00000000-0000-4000-8000-000000000091'
const CSV_ID = 'art-workarea-load-test'

function attachErrorTracking(page: Page) {
  const consoleErrors: string[] = []
  const pageErrors: string[] = []
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text())
  })
  page.on('pageerror', (err) => pageErrors.push(err.message))
  return {
    assertClean() {
      expect(consoleErrors, 'Expected zero console errors').toEqual([])
      expect(pageErrors, 'Expected zero uncaught page errors').toEqual([])
    },
  }
}

async function assertAccessibleAndNoOverflow(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
    .analyze()
  expect(
    violations.map((v) => [v.id, v.impact, v.nodes.map((n) => [n.html, n.failureSummary])]),
    'Expected zero WCAG 2.2 AA violations',
  ).toEqual([])
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }))
  expect(metrics.scrollWidth, 'Expected zero horizontal overflow').toBeLessThanOrEqual(metrics.clientWidth)
}

const TEAM_WORKSPACE = { id: '00000000-0000-4000-8000-000000000006', name: 'Team WS', kind: 'team' }

async function mockWorkAreaWorkspace(
  page: Page,
  changesState: 'none' | 'tooLarge' | 'ready' = 'ready',
  includeSteps = false,
  captureUrl?: string,
) {
  const attempts = (includeSteps ? [RUN_ID, '00000000-0000-4000-8000-000000000077'] : []).map(
    (runId, index) => ({
      id: 'attempt-' + index,
      runId,
      position: index + 1,
      role: 'implement',
      stage: 'implement',
      title: 'Check worker ' + index,
      status: 'passed',
      candidateId: null,
      revisionOf: null,
      artifactIds: [],
      plan: null,
      createdAt: ISO,
      startedAt: ISO,
      endedAt: ISO,
    }),
  )
  const agents = attempts.map(({ id, position, ...attempt }) => ({
    ...attempt,
    attemptId: id,
    agentId: 'agent-' + id,
    name: 'Worker ' + position,
    harness: 'codex',
    machine: null,
    model: null,
  }))
  const wave2 = createWave2FixtureState({
    userId: USER_ID,
    personalWorkspace: WORKSPACE,
    teamWorkspace: TEAM_WORKSPACE,
    coordinatorBot: BOT,
    environment: {
      id: ENV_ID,
      name: 'WorkArea Env',
      repositoryKeys: ['v2/github/aspectly-labs/Mikka-frontend'],
    },
    getCurrentWorkspace: () => WORKSPACE,
  })
  const gateway = 'ws://127.0.0.1:4196/mikka/v1/live/test/socket'
  const sockets = new Set<WebSocketRoute>()
  await page.context().routeWebSocket(gateway + '**', (socket) => {
    sockets.add(socket)
    socket.onClose(() => sockets.delete(socket))
  })
  async function notify(kind: 'workspace_settings' | 'bot_list') {
    await expect.poll(() => sockets.size).toBe(1)
    for (const socket of sockets) socket.send(JSON.stringify({ kind, id: WORKSPACE.id }))
  }

  const artifacts = new Map([
    [
      DOC_ID,
      {
        detail: {
          id: DOC_ID,
          kind: 'markdown' as const,
          title: 'ingest-design.md',
          latestVersion: 2,
          engine: 'native' as const,
          runId: RUN_ID,
          issueId: TASK_ID,
          issueKey: 'MKA-88',
          botId: BOT.id,
          shared: false,
          versions: [
            {
              version: 1,
              authorName: 'Codex',
              authorColor: null,
              authorShape: null,
              authorHarness: 'codex',
              createdAt: '2026-12-28T15:00:00.000Z',
            },
            {
              version: 2,
              authorName: 'Codex',
              authorColor: null,
              authorShape: null,
              authorHarness: 'codex',
              createdAt: ISO,
            },
          ],
        },
        texts: new Map([
          [1, '# Original design'],
          [2, '# Ingest Design\n\nStreaming pipeline handles backpressure cleanly.'],
        ]),
      },
    ],
    [
      CSV_ID,
      {
        detail: {
          id: CSV_ID,
          kind: 'markdown' as const,
          title: 'load-test.csv',
          latestVersion: 1,
          engine: 'native' as const,
          runId: RUN_ID,
          issueId: TASK_ID,
          issueKey: 'MKA-88',
          botId: BOT.id,
          shared: false,
          versions: [
            {
              version: 1,
              authorName: 'Codex',
              authorColor: null,
              authorShape: null,
              authorHarness: 'codex',
              createdAt: ISO,
            },
          ],
        },
        texts: new Map([
          [
            1,
            [
              'Service,Region,Latency (ms),P99 (ms),Cost',
              'api,"San Francisco, CA",42.5,112.4,$12.40',
              'edge,"New York, US",9.25,24.8,$3.10',
              'worker,"Tokyo, JP",118,284.0,$28.00',
            ].join('\n'),
          ],
        ]),
      },
    ],
  ])

  const flow = {
    version: 2,
    id: FACTORY_TASK_ID,
    issueId: TASK_ID,
    threadId: THREAD_ID,
    botId: BOT.id,
    revision: 1,
    stage: 'completed',
    stages: ['triage', 'implement', 'handoff', 'completed'],
    completion: 'accepted',
    workStatus: 'done',
  }

  const checkpointChanges = {
    state: 'ready' as const,
    changes: {
      additions: 2,
      deletions: 1,
      files: [
        {
          path: 'packages/patterns/src/ContextPanel.tsx',
          previousPath: null,
          status: 'modified' as const,
          binary: false,
          additions: 2,
          deletions: 1,
          blocks: [
            {
              kind: 'line' as const,
              line: { kind: 'context' as const, old: 1, new: 1, text: 'export function ContextPanel() {' },
            },
            {
              kind: 'line' as const,
              line: { kind: 'removed' as const, old: 2, new: null, text: '  return oldPanel()' },
            },
            {
              kind: 'line' as const,
              line: { kind: 'added' as const, old: null, new: 2, text: '  return workAreaPanel()' },
            },
            {
              kind: 'line' as const,
              line: { kind: 'context' as const, old: 3, new: 3, text: '}' },
            },
            { kind: 'unchanged' as const, count: 11 },
            {
              kind: 'line' as const,
              line: { kind: 'added' as const, old: null, new: 15, text: 'export const version = 2' },
            },
            { kind: 'unchanged' as const, count: 3 },
          ],
        },
      ],
    },
  }

  await page.route('**/mikka/api/**', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const path = url.pathname
    const method = request.method()

    if (path.endsWith('/workspace/switcher')) {
      return route.fulfill({
        json: {
          currentAccountId: USER_ID,
          workspace: WORKSPACE,
          accounts: [{ id: USER_ID, email: 'workarea@example.com', choices: [WORKSPACE] }],
        },
      })
    }
    if (path.endsWith('/live/ticket')) {
      return route.fulfill({
        json: { url: gateway, protocol: 'test', expiresAt: Date.now() + 60000 },
      })
    }
    if (path.endsWith('/conversations/read-state')) return route.fulfill({ json: { ok: true } })
    if (path.endsWith(`/threads/${RUN_ID}/files`) && method === 'GET') {
      return route.fulfill({
        json: {
          source: 'live',
          files: [
            { path: 'packages/patterns/src/ContextPanel.tsx', status: 'modified', committed: false },
            { path: 'packages/ui/src/tabs.tsx', status: 'added', committed: false },
          ],
        },
      })
    }
    if (path.endsWith(`/factory/tasks/${FACTORY_TASK_ID}/flow`) && method === 'GET') {
      return route.fulfill({ json: flow })
    }
    if (path.endsWith(`/factory/tasks/${FACTORY_TASK_ID}/activity`) && method === 'GET') {
      return route.fulfill({
        json: {
          version: 1,
          observedAt: ISO,
          liveWorkspaceId: WORKSPACE.id,
          task: {
            ...flow,
            status: 'passed',
            createdAt: ISO,
            startedAt: ISO,
            endedAt: ISO,
            endedAtSource: 'accepted',
          },
          timeline: { attempts, computers: [], waits: [] },
          agents,
          artifacts: captureUrl
            ? [
                {
                  id: CAPTURE_ID,
                  captureId: CAPTURE_ID,
                  runId: RUN_ID,
                  attemptId: null,
                  kind: 'image',
                  contentType: 'image/png',
                  source: 'local',
                  title: 'desktop-preview.png',
                  size: 43520,
                  durationMs: null,
                  createdAt: ISO,
                  url: captureUrl,
                  posterUrl: null,
                },
              ]
            : [],
          events: [],
        },
      })
    }

    if (await wave2.handleRest(route, path)) return
    if (method !== 'POST') return route.fulfill({ status: 404, json: { error: 'unhandled', path } })

    const { action, args } = request.postDataJSON() as { action: string; args: unknown[] }
    const rpcHandled = wave2.handleRpc(request, action, args)
    if (rpcHandled) {
      return route.fulfill({ json: { version: 1, ok: true, result: rpcHandled.result } })
    }
    if (action === 'artifacts.listRunArtifacts') {
      return route.fulfill({
        json: {
          version: 1,
          ok: true,
          result: Array.from(artifacts.values()).map(({ detail }) => ({
            id: detail.id,
            kind: detail.kind,
            title: detail.title,
            latestVersion: detail.latestVersion,
            engine: detail.engine,
            runId: RUN_ID,
            issueId: TASK_ID,
            botId: BOT.id,
            authorName: 'Codex',
            issueKey: detail.issueKey,
            updatedAt: ISO,
          })),
        },
      })
    }
    if (action === 'artifacts.getArtifact') {
      const entry = artifacts.get(String(args[0]))
      return route.fulfill({ json: { version: 1, ok: true, result: entry?.detail ?? null } })
    }
    if (action === 'artifacts.getArtifactText') {
      const entry = artifacts.get(String(args[0]))
      const text = entry?.texts.get(Number(args[1])) ?? null
      return route.fulfill({ json: { version: 1, ok: true, result: text } })
    }
    if (action === 'artifacts.saveArtifactVersion') {
      const [id, input] = args as [string, { expectedVersion: number; title: string; content: string }]
      const entry = artifacts.get(id)!
      if (input.expectedVersion !== entry.detail.latestVersion) {
        return route.fulfill({
          status: 409,
          json: {
            version: 1,
            ok: false,
            error: { code: 'artifactVersionConflict', message: 'stale expectedVersion' },
          },
        })
      }
      entry.detail.title = input.title
      const version = ++entry.detail.latestVersion
      entry.texts.set(version, input.content)
      entry.detail.versions.push({ ...entry.detail.versions[0], version })
      return route.fulfill({
        json: {
          version: 1,
          ok: true,
          result: {
            artifactId: id,
            version,
            title: input.title,
            kind: entry.detail.kind,
            authorName: 'Test user',
            authorHarness: null,
            createdAt: ISO,
            artifact: entry.detail,
          },
        },
      })
    }
    if (action === 'agents.getThreadChanges') {
      const result = changesState === 'ready' ? checkpointChanges : { state: changesState }
      return route.fulfill({ json: { version: 1, ok: true, result } })
    }
    if (action === 'agents.listThreadPulls') {
      return route.fulfill({ json: { version: 1, ok: true, result: [] } })
    }
    if (action === 'agents.getIssueThread') {
      return route.fulfill({
        json: {
          version: 1,
          ok: true,
          result: {
            thread: {
              id: RUN_ID,
              threadId: THREAD_ID,
              issueId: TASK_ID,
              factoryTaskId: FACTORY_TASK_ID,
              latestRunId: RUN_ID,
              status: 'succeeded',
              stopping: false,
              ownedByCurrentUser: true,
              replyAvailable: true,
              detail: { name: 'Multi-tab WorkArea', agentName: 'Codex', botId: BOT.id },
              prompt: 'Inspect artifacts and files in-place',
            },
            chunks: [
              {
                at: { $mikka: 'date', value: ISO },
                chunk: {
                  type: 'text',
                  text:
                    changesState === 'ready'
                      ? 'Ready to inspect artifacts and changed files.'
                      : '--- a/packages/patterns/src/ContextPanel.tsx\n+++ b/packages/patterns/src/ContextPanel.tsx\n@@ -1 +1 @@\n-before\n+fromMessage()',
                },
              },
            ],
            chunksAppend: false,
            chunkCursor: null,
            messages: [],
            historyPage: { count: 1, latest: null, before: null, append: false, chain: THREAD_ID },
          },
        },
      })
    }
    if (action === 'task-runs.listConversations') {
      return route.fulfill({
        json: {
          version: 1,
          ok: true,
          result: {
            items: [
              {
                kind: 'run',
                id: 'dir-wa-1',
                title: 'Multi-tab WorkArea',
                threadId: THREAD_ID,
                botId: BOT.id,
                state: 'idle',
                workStatus: 'done',
                unread: false,
                at: ISO,
                pinned: false,
                pulls: [],
              },
            ],
            cursor: null,
          },
        },
      })
    }

    const responses: Record<string, unknown> = {
      'agents.listDevices': [],
      'agents.listAgents': [],
      'preferences.reportTimeZone': ZONE,
      'preferences.getTimeZoneSetting': ZONE,
      'coordinator.syncCoordinatorChat': {
        chat: {
          botId: BOT.id,
          items: [],
          expectedQuestionId: null,
          working: false,
          enabled: true,
          error: null,
          sources: {},
          artifacts: { [DOC_ID]: artifacts.get(DOC_ID)?.detail },
        },
      },
      'coordinator.getBotCommands': { commands: [] },
      'execution-settings.getBotModelMenu': {
        current: deepSeekModel,
        groups: [],
      },
    }
    return route.fulfill({ json: { version: 1, ok: true, result: responses[action] } })
  })
  return {
    artifacts,
    refreshAccount: () => notify('workspace_settings'),
    refreshBots: () => notify('bot_list'),
  }
}

async function openThreadFiles(page: Page) {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/?view=thread%3A' + THREAD_ID)
  await page.getByRole('button', { name: '线程上下文', exact: true }).click()
  const panel = page.locator('[data-slot="context-panel"]')
  await panel.getByRole('tablist', { name: '线程检查器' }).getByRole('tab', { name: /文件/ }).click()
  return panel
}

test('Work Area loads screenshots through the selected installation and revokes the preview on exit', async ({
  page,
}) => {
  const media = '/mikka/api/factory/tasks/' + FACTORY_TASK_ID + '/media/' + CAPTURE_ID
  const other = 'https://other.example.invalid' + media
  await mockWorkAreaWorkspace(page, 'ready', false, other)
  // The connected server transport rewrites API fetches. Direct image requests bypass it.
  await page.addInitScript(() => {
    const send = window.fetch
    window.fetch = (input, options) =>
      send(typeof input === 'string' && input.startsWith('/mikka/api/') ? '/self' + input : input, options)
  })
  const requests: string[] = []
  page.on('request', (request) => {
    if (request.url().endsWith(media)) requests.push(request.url())
  })
  await page.route('**' + media, async (route) => {
    const request = route.request()
    expect(request.resourceType()).toBe('fetch')
    expect(request.headers()['x-mikka-api-version']).toBe('1')
    if (requests.length === 1) return route.fulfill({ status: 307, headers: { location: other } })
    return route.fulfill({
      contentType: 'image/png',
      body: Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
        'base64',
      ),
    })
  })
  await page.goto('/?view=thread%3A' + THREAD_ID)
  await page.getByRole('button', { name: '线程上下文', exact: true }).click()
  const panel = page.locator('[data-slot="context-panel"]')
  await panel.locator('[data-slot="overview-artifact-chips"] button').click()
  await expect(panel.getByRole('alert')).toBeVisible()
  await expect(panel.locator('[data-slot="work-area-image-viewer"]')).toHaveCount(0)
  await panel.getByRole('alert').getByRole('button', { name: '重试' }).click()
  const image = panel.getByRole('img', { name: 'desktop-preview.png' })
  await expect(image).toHaveAttribute('src', /^blob:/)
  await expect(image).toHaveAttribute('referrerpolicy', 'no-referrer')
  await expect(image).toHaveJSProperty('naturalWidth', 1)
  const src = await image.getAttribute('src')
  const open = panel.getByRole('button', { name: '打开原图' })
  await open.click()
  const original = page.getByRole('dialog', { name: 'desktop-preview.png' })
  await expect(original.getByRole('img')).toHaveAttribute('src', src!)
  await page.keyboard.press('Escape')
  await expect(original).toHaveCount(0)
  await expect(open).toBeFocused()
  await expect(image).toBeVisible()
  await expect(panel.locator('[data-slot="work-area-image-meta"]')).toContainText('image/png')
  await expect(panel.locator('[data-slot="work-area-image-meta"]')).toContainText('42.5 KB')
  const selected = new URL('/self' + media, page.url()).href
  expect(requests).toEqual([selected, selected])
  await page.keyboard.press('Escape')
  await expect(image).toHaveCount(0)
  await expect
    .poll(() =>
      page.evaluate(
        (url) =>
          fetch(url).then(
            () => true,
            () => false,
          ),
        src!,
      ),
    )
    .toBe(false)
})

test('Multi-tab WorkArea: open/dedup/close, CSV filter/sort + Escape guard, FileTreeView Tree/List + diff excerpts, single Open in drawer, and WCAG 2.2 AA', async ({
  page,
}) => {
  const errors = attachErrorTracking(page)
  await mockWorkAreaWorkspace(page)
  const panel = await openThreadFiles(page)

  // FileTreeView nested folders default + Tree/List SegmentedControl toggle
  const filesList = panel.locator('[data-slot="thread-files-list"]')
  await expect(filesList).toBeVisible()
  await expect(filesList.locator('[data-slot="file-tree-folder"]').first()).toBeVisible()
  await panel.getByText('列表', { exact: true }).click()
  await expect(filesList.locator('[data-slot="file-tree-folder"]')).toHaveCount(0)
  await panel.getByText('树形', { exact: true }).click()
  await expect(filesList.locator('[data-slot="file-tree-folder"]').first()).toBeVisible()

  // Click a changed file -> opens in-place file tab with Diff | Code excerpts toggle
  await filesList.getByRole('button', { name: /ContextPanel\.tsx/ }).click()
  const workAreaTabs = panel.locator('[data-slot="work-area-tabs"]')
  await expect(workAreaTabs).toBeVisible()
  await expect(workAreaTabs.locator('[data-slot="work-area-tab"]')).toHaveCount(2)
  await expect(panel.locator('[data-slot="work-area-file-preview"]')).toBeVisible()
  await expect(panel.locator('[data-slot="diff-viewer"]')).toHaveAttribute('data-diff-source', 'checkpoint')
  await panel.getByText('代码片段', { exact: true }).click()
  await expect(panel.locator('[data-slot="work-area-code-viewer"]')).toBeVisible()
  await expect(panel.locator('[data-slot="work-area-code-lang"]')).toHaveText('tsx')
  await expect(panel.locator('.work-area-code-ln')).toHaveText(['1', '2', '3', '15'])
  await expect(panel.locator('[data-slot="work-area-code-gap"]')).toHaveText(['已省略 11 行', '已省略 3 行'])
  await expect(panel.getByRole('button', { name: '复制内容' })).toHaveCount(0)
  await expect(panel).not.toContainText('oldPanel()')
  await assertAccessibleAndNoOverflow(page)

  // Return to Inspector via tab button, check kind badges (Markdown vs CSV), open ingest-design.md -> single unified header & single "Open in drawer" button
  await workAreaTabs.getByRole('button', { name: '检查器', exact: true }).click()
  const artifactButtons = panel.locator('[data-slot="thread-artifacts-list"] button')
  await expect(artifactButtons.first().locator('[data-slot="artifact-kind-badge"]')).toHaveText('Markdown')
  await expect(artifactButtons.nth(1).locator('[data-slot="artifact-kind-badge"]')).toHaveText('CSV')
  await artifactButtons.first().click()
  await expect(panel.locator('[data-slot="work-area-document-viewer"]')).toBeVisible()
  await expect(panel.locator('[data-slot="artifact-meta"]')).toHaveCount(0)
  const docHeader = panel.locator('[data-slot="work-area-viewer-header"]')
  await expect(docHeader.locator('[data-slot="artifact-kind-badge"]')).toHaveCount(1)
  await expect(docHeader.locator('[data-slot="artifact-kind-badge"]')).toHaveText('Markdown')
  await expect(docHeader).toContainText('MKA-88')
  await expect(docHeader.locator('[data-slot="work-area-viewer-subtitle"]')).not.toContainText('v2')
  await expect(panel.getByRole('button', { name: '在抽屉中打开', exact: true })).toHaveCount(1)

  // Open in drawer opens modal; Escape closes modal WITHOUT leaving WorkArea tab
  await panel.getByRole('button', { name: '在抽屉中打开', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'ingest-design.md' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(panel.locator('[data-slot="work-area-document-viewer"]')).toBeVisible()

  // Escape outside input/modal returns cleanly to Inspector while keeping open tabs
  await page.keyboard.press('Escape')
  await expect(panel.locator('[data-slot="thread-artifacts-list"]')).toBeVisible()
  await expect(workAreaTabs.locator('[data-slot="work-area-tab"]')).toHaveCount(3)

  // Reopen ingest-design.md deduplicates (still 3 tabs: Inspector + ContextPanel.tsx + ingest-design.md)
  await panel.locator('[data-slot="thread-artifacts-list"] button').first().click()
  await expect(workAreaTabs.locator('[data-slot="work-area-tab"]')).toHaveCount(3)

  // Open load-test.csv -> single deduplicated CSV/v1 header, pinned Inspector tab, symmetric tab overflow masks, CSV scroll fade cue, filter/sort
  await workAreaTabs.getByRole('button', { name: '检查器', exact: true }).click()
  await panel.locator('[data-slot="thread-artifacts-list"] button').nth(1).click()
  await expect(workAreaTabs.locator('[data-slot="work-area-tab"]')).toHaveCount(4)

  // Pinned Inspector tab sits outside scrolling tab strip behind hairline divider and never clips
  const tabStrip = workAreaTabs.locator('[data-slot="work-area-tab-strip"]')
  await expect(tabStrip.locator('[data-tab-kind="inspector"]')).toHaveCount(0)
  await expect(workAreaTabs.locator('[data-slot="work-area-tab-divider"]')).toBeVisible()
  const inspectorTab = workAreaTabs.locator('[data-tab-kind="inspector"]')
  await expect(inspectorTab).toBeVisible()
  const tabMetrics = await workAreaTabs.evaluate((nav) => {
    const navRect = nav.getBoundingClientRect()
    const inspRect = nav.querySelector('[data-tab-kind="inspector"]')!.getBoundingClientRect()
    const strip = nav.querySelector<HTMLElement>('[data-slot="work-area-tab-strip"]')!
    const labels = Array.from(nav.querySelectorAll('.work-area-tab-label')).map((el) => el.textContent ?? '')
    return {
      inspLeftInside: inspRect.left >= navRect.left,
      inspWidth: inspRect.width,
      stripOverflows: strip.scrollWidth > strip.clientWidth,
      stripScrollLeft: strip.scrollLeft,
      labels,
    }
  })
  expect(tabMetrics.inspLeftInside).toBe(true)
  expect(tabMetrics.inspWidth).toBeGreaterThan(50)
  expect(tabMetrics.labels.every((label) => !/\.…|…\.|\.{4}|……/.test(label))).toBe(true)
  if (tabMetrics.stripOverflows) {
    await expect
      .poll(() =>
        tabStrip.evaluate((el) => ({
          moreStart: el.hasAttribute('data-more-start'),
          moreEnd: el.hasAttribute('data-more-end'),
        })),
      )
      .toEqual({ moreStart: true, moreEnd: false })
    await tabStrip.evaluate((el) => {
      el.scrollLeft = 0
    })
    await expect
      .poll(() =>
        tabStrip.evaluate((el) => ({
          moreStart: el.hasAttribute('data-more-start'),
          moreEnd: el.hasAttribute('data-more-end'),
        })),
      )
      .toEqual({ moreStart: false, moreEnd: true })
  }

  // Verify single deduplicated CSV/v1 ViewerHeader (no stacked ArtifactMetaBar)
  await expect(panel.locator('[data-slot="artifact-meta"]')).toHaveCount(0)
  await expect(panel.locator('[data-slot="artifact-kind-badge"]')).toHaveCount(1)
  await expect(
    panel.locator('[data-slot="work-area-viewer-header"] [data-slot="artifact-kind-badge"]'),
  ).toHaveText('CSV')
  const csvHeaderText = await panel.locator('[data-slot="work-area-viewer-header"]').innerText()
  expect(csvHeaderText).toContain('MKA-88')
  expect(csvHeaderText.match(/\bv1\b/g)).toHaveLength(1)
  expect(csvHeaderText.match(/\bCSV\b/g)).toHaveLength(1)

  const csvViewer = panel.locator('[data-slot="work-area-csv-viewer"]')
  await expect(csvViewer).toBeVisible()
  await expect(csvViewer.locator('tbody tr')).toHaveCount(3)

  // Verify CSV table overflows horizontally inside the WorkArea pane and displays right-edge fade + scroll shadow cues
  const tableShell = csvViewer.locator('[data-slot="work-area-table-shell"]')
  const tableWrap = csvViewer.locator('[data-slot="work-area-table-wrap"]')
  const dims = await tableWrap.evaluate((el) => ({
    scrollWidth: el.scrollWidth,
    clientWidth: el.clientWidth,
  }))
  expect(dims.scrollWidth).toBeGreaterThan(dims.clientWidth)
  await expect(tableShell).toHaveAttribute('data-more-end')
  await expect(tableShell).not.toHaveAttribute('data-more-start')
  await expect
    .poll(() =>
      tableShell.evaluate((el) => ({
        beforeOpacity: Number.parseFloat(getComputedStyle(el, '::before').opacity),
        afterOpacity: Number.parseFloat(getComputedStyle(el, '::after').opacity),
      })),
    )
    .toEqual({ beforeOpacity: 0, afterOpacity: 1 })
  await expect
    .poll(() =>
      tableWrap.evaluate((el) => ({
        beforeOpacity: Number.parseFloat(getComputedStyle(el, '::before').opacity),
        afterOpacity: Number.parseFloat(getComputedStyle(el, '::after').opacity),
      })),
    )
    .toEqual({ beforeOpacity: 0, afterOpacity: 1 })

  // Scrolling to right end flips scroll fade & shadow cues from right edge to left edge
  await tableWrap.evaluate((el) => {
    el.scrollLeft = el.scrollWidth
  })
  await expect(tableShell).toHaveAttribute('data-more-start')
  await expect(tableShell).not.toHaveAttribute('data-more-end')
  await expect
    .poll(() =>
      tableShell.evaluate((el) => ({
        beforeOpacity: Number.parseFloat(getComputedStyle(el, '::before').opacity),
        afterOpacity: Number.parseFloat(getComputedStyle(el, '::after').opacity),
      })),
    )
    .toEqual({ beforeOpacity: 1, afterOpacity: 0 })
  await expect
    .poll(() =>
      tableWrap.evaluate((el) => ({
        beforeOpacity: Number.parseFloat(getComputedStyle(el, '::before').opacity),
        afterOpacity: Number.parseFloat(getComputedStyle(el, '::after').opacity),
      })),
    )
    .toEqual({ beforeOpacity: 1, afterOpacity: 0 })
  await tableWrap.evaluate((el) => {
    el.scrollLeft = 0
  })

  // Focus CSV search input and press Escape -> stays on CSV tab!
  const filterInput = csvViewer.getByRole('searchbox', { name: '筛选表格行' })
  await filterInput.fill('Tokyo')
  await expect(csvViewer.locator('tbody tr')).toHaveCount(1)
  await filterInput.press('Escape')
  await expect(csvViewer).toBeVisible()
  await filterInput.fill('')
  await expect(csvViewer.locator('tbody tr')).toHaveCount(3)

  // Click Latency (ms) header to sort ascending (9.25 -> 42.5 -> 118), then descending (118 -> 42.5 -> 9.25)
  const latencyHeader = csvViewer.locator('th').nth(2)
  await latencyHeader.getByRole('button').click()
  await expect(latencyHeader).toHaveAttribute('aria-sort', 'ascending')
  await expect(csvViewer.locator('tbody tr').first()).toContainText('edge')
  await latencyHeader.getByRole('button').click()
  await expect(latencyHeader).toHaveAttribute('aria-sort', 'descending')
  await expect(csvViewer.locator('tbody tr').first()).toContainText('worker')
  await assertAccessibleAndNoOverflow(page)

  // Close all open WorkArea tabs with × -> falls back to Inspector and hides tab strip
  await workAreaTabs.getByRole('button', { name: '关闭 load-test.csv', exact: true }).click()
  await workAreaTabs.getByRole('button', { name: '关闭 ingest-design.md', exact: true }).click()
  await workAreaTabs.getByRole('button', { name: '关闭 ContextPanel.tsx', exact: true }).click()
  await expect(workAreaTabs).toHaveCount(0)
  await expect(panel.locator('[data-slot="thread-files-list"]')).toBeVisible()

  // Bot chat view right-rail Environment card renders human-readable owner/repo (no raw v2/github/ leak)
  await page.goto('/?view=bot%3A' + BOT.id)
  await expect(panel).toContainText('WorkArea Env')
  await expect(panel).toContainText('aspectly-labs/Mikka-frontend')
  await expect(panel).not.toContainText('v2/github/')
  errors.assertClean()
})

test('Mobile WorkArea opens CSV in the inspector drawer with zero overflow and WCAG 2.2 AA', async ({
  page,
}) => {
  const errors = attachErrorTracking(page)
  await mockWorkAreaWorkspace(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/?view=thread%3A' + THREAD_ID)
  await page.getByRole('button', { name: '线程上下文', exact: true }).click()
  const panel = page.getByRole('dialog', { name: '线程检查器' })
  await expect(panel).toBeVisible()
  await panel.getByRole('tablist', { name: '线程检查器' }).getByRole('tab', { name: /文件/ }).click()
  await panel
    .locator('[data-slot="thread-artifacts-list"]')
    .getByRole('button', { name: /load-test/ })
    .click()
  const csvViewer = panel.locator('[data-slot="work-area-csv-viewer"]')
  await expect(csvViewer).toBeVisible()
  await expect(csvViewer.locator('tbody tr')).toHaveCount(3)
  await assertAccessibleAndNoOverflow(page)

  errors.assertClean()
})

test('Work Area keeps independent edits and sends the original base version after tab switches', async ({
  page,
}) => {
  const { artifacts } = await mockWorkAreaWorkspace(page)
  const panel = await openThreadFiles(page)
  const files = panel.locator('[data-slot="thread-artifacts-list"]')
  const tabs = panel.locator('[data-slot="work-area-tabs"]')
  const editor = panel.locator('[data-slot="artifact-editor"]')
  const title = editor.getByLabel('标题')
  const content = editor.getByLabel('Markdown 内容')
  await files.getByRole('button', { name: /ingest-design/ }).click()
  await panel.getByRole('button', { name: '编辑', exact: true }).click()
  await title.fill('plan.md')
  await content.fill('# Important local edits')
  await tabs.getByRole('button', { name: '检查器', exact: true }).click()
  await expect(editor).toHaveCount(0)
  await files.getByRole('button', { name: /load-test/ }).click()
  await panel.getByRole('button', { name: '编辑', exact: true }).click()
  await expect(content).toHaveValue(/^Service,Region/)
  await content.fill('Service,Region\napi,Osaka')
  const document = artifacts.get(DOC_ID)!
  document.detail.latestVersion = 3
  document.detail.versions.push({ ...document.detail.versions[0], version: 3 })
  document.texts.set(3, '# New server version')
  await tabs.getByRole('button', { name: 'ingest-design.md', exact: true }).click()
  await expect(title).toHaveValue('plan.md')
  await expect(content).toHaveValue('# Important local edits')
  await expect(editor).toContainText('编辑并保存为 v3')
  await expect(panel.locator('[data-slot="artifact-meta"]')).toContainText('v2')
  await tabs.getByRole('button', { name: 'load-test.csv', exact: true }).click()
  await expect(content).toHaveValue('Service,Region\napi,Osaka')
  await editor.getByRole('button', { name: '保存新版本' }).click()
  await expect(panel.locator('[data-slot="work-area-csv-viewer"]')).toContainText('Osaka')
  await tabs.getByRole('button', { name: 'ingest-design.md', exact: true }).click()
  const saving = page.waitForRequest(
    (request) =>
      request.url().endsWith('/rpc') && request.postDataJSON().action === 'artifacts.saveArtifactVersion',
  )
  await editor.getByRole('button', { name: '保存新版本' }).click()
  expect((await saving).postDataJSON().args).toEqual([
    DOC_ID,
    {
      expectedVersion: 2,
      title: 'plan.md',
      content: '# Important local edits',
    },
  ])
  await expect(editor.getByRole('button', { name: '加载最新版本' })).toBeVisible()
  await expect(content).toHaveValue('# Important local edits')
  await editor.getByRole('button', { name: '加载最新版本' }).click()
  await expect(panel.locator('[data-slot="artifact-markdown-preview"]')).toContainText('New server version')
})

async function startWorkspaceDraft(page: Page) {
  const panel = await openThreadFiles(page)
  const workspace = page.getByRole('navigation', { name: '工作区', exact: true })
  const tabs = page.locator('[data-slot="workspace-tab-bar"]')
  const thread = tabs.getByRole('button', { name: 'Multi-tab WorkArea', exact: true })
  const inbox = workspace.getByRole('button', { name: /^收件箱/ })
  const editor = page.locator('[data-slot="artifact-editor"]')
  const title = editor.getByLabel('标题')
  const content = editor.getByLabel('Markdown 内容')
  await panel.getByRole('button', { name: /ingest-design/ }).click()
  await panel.getByRole('button', { name: '编辑', exact: true }).click()
  await title.fill('draft-v2.md')
  await content.fill('# Changes in A')
  return { panel, tabs, thread, inbox, editor, title, content }
}

async function mockBotPull(page: Page) {
  const pull = {
    url: 'https://github.com/example/docs/pull/42',
    title: 'Review ingest changes',
    state: 'open',
  }
  const row = {
    kind: 'run',
    id: RUN_ID,
    threadId: THREAD_ID,
    title: 'Multi-tab WorkArea',
    botId: BOT.id,
    state: 'idle',
    unread: false,
    pulls: [pull],
  }
  await page.route('**/mikka/api/rpc', async (route) => {
    const { action, args } = route.request().postDataJSON()
    if (action === 'task-runs.listConversations' && args[0]?.pullState === 'open') {
      return route.fulfill({ json: { version: 1, ok: true, result: { items: [row], cursor: null } } })
    }
    if (action !== 'agents.listThreadPulls') return route.fallback()
    const result = [
      {
        ...pull,
        runId: RUN_ID,
        repo: 'example/docs',
        number: 42,
        headSha: 'a'.repeat(40),
        autoMerge: false,
        mergeIntentState: null,
      },
    ]
    return route.fulfill({ json: { version: 1, ok: true, result } })
  })
}

for (const previous of ['collapsed', 'draft', 'step']) {
  test(`Bot PR entry opens Overview once with a retained ${previous} inspector`, async ({ page }) => {
    await mockWorkAreaWorkspace(page, 'ready', true)
    await mockBotPull(page)
    const { panel, editor, title, content } = await startWorkspaceDraft(page)
    const toggle = page.getByRole('button', { name: '线程上下文', exact: true })
    const step = page.locator('[data-slot="worker-step-pane"]')
    const mobile = previous === 'step'
    if (previous === 'collapsed') {
      await toggle.click()
      await expect(panel).toHaveCount(0)
    } else if (previous === 'step') {
      await page.locator('[data-slot="worker-run-step"] [data-slot="button"]').first().click()
      await expect(step).toBeVisible()
    }
    await page
      .getByRole('navigation', { name: '工作区', exact: true })
      .getByRole('button', { name: 'Bot', exact: true })
      .click()
    const pull = panel.getByRole('button', { name: 'Review ingest changes' })
    await expect(pull).toBeVisible()
    if (mobile) {
      await page.setViewportSize({ width: 390, height: 844 })
      await expect(panel).toHaveCount(0)
      await toggle.click()
    }
    let reads = 0
    page.on('request', (request) => {
      if (request.url().endsWith('/rpc') && request.postDataJSON().action.startsWith('artifacts.getArtifact'))
        reads++
    })
    await pull.click()
    await expect(page).toHaveURL(/section=pulls/)
    await expect(panel.getByRole('button', { name: '检查通过后合并' })).toBeVisible()
    await expect(panel.getByRole('tab', { name: '总览' })).toHaveAttribute('aria-selected', 'true')
    await expect(panel.locator('[data-slot="work-area-tab-edit"]')).toHaveCount(1)
    await expect(editor).toHaveCount(0)
    await expect(step).toHaveCount(0)
    expect(reads).toBe(0)
    await panel.getByRole('button', { name: 'ingest-design.md', exact: true }).click()
    await expect(content).toHaveValue('# Changes in A')
    await expect(title).toHaveValue('draft-v2.md')
    if (mobile)
      await page
        .getByRole('dialog', { name: '线程检查器' })
        .getByRole('button', { name: '关闭', exact: true })
        .click()
    else await toggle.click()
    await expect(panel).toHaveCount(0)
    await toggle.click()
    await expect(content).toHaveValue('# Changes in A')
  })
}

async function openAddAccount(page: Page) {
  await page.route('**/mikka/api/desktop/config', (route) =>
    route.fulfill({ json: { emailEnabled: true, githubEnabled: false, googleEnabled: false } }),
  )
  await page.getByRole('button', { name: '切换工作区' }).click()
  await page.getByRole('menuitem', { name: '添加账号' }).click()
  await expect(page.getByRole('heading', { name: '添加账号' })).toBeVisible()
}

function warnsOnRefresh(page: Page) {
  return page.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true })))
}

test('Work Area restores an unsaved document after Back to current account', async ({ page }) => {
  const { artifacts } = await mockWorkAreaWorkspace(page)
  const { panel, tabs, title, content, editor } = await startWorkspaceDraft(page)
  await openAddAccount(page)
  await expect(tabs).toHaveCount(0)
  await expect(editor).toHaveCount(0)
  await expect.poll(() => warnsOnRefresh(page)).toBe(true)
  await page.getByRole('button', { name: '返回当前账号' }).click()
  await expect(content).toHaveValue('# Changes in A')
  await expect(title).toHaveValue('draft-v2.md')
  await expect(panel.locator('[data-slot="artifact-meta"]')).toContainText('v2')
  expect(artifacts.get(DOC_ID)!.detail.latestVersion).toBe(2)
})

const switcher = '**/mikka/api/workspace/switcher'

async function failAccountCheck(page: Page, status: number, refreshAccount: () => Promise<void>) {
  await page.route(switcher, (route) =>
    route.fulfill({ status, headers: { 'x-request-id': 'account-refresh' } }),
  )
  await refreshAccount()
  const error = page.getByRole('alert').filter({ hasText: 'account-refresh' })
  await expect(error).toBeVisible()
  await expect(page.locator('[data-slot="workspace-tab-bar"]')).toHaveCount(0)
  await expect(page.locator('[data-slot="artifact-editor"]')).toHaveCount(0)
  await expect(page.locator('body')).not.toContainText('ingest-design.md')
  await page.unroute(switcher)
  return error.getByRole('button', { name: '重试' })
}

test('Work Area restores a draft after account failure outlasts the thread cache', async ({ page }) => {
  await page.clock.install()
  const { refreshAccount } = await mockWorkAreaWorkspace(page)
  const { title, content } = await startWorkspaceDraft(page)
  const retry = await failAccountCheck(page, 503, refreshAccount)
  await page.clock.fastForward('06:00')
  await expect.poll(() => warnsOnRefresh(page)).toBe(true)
  await retry.click()
  await expect(content).toHaveValue('# Changes in A')
  await expect(title).toHaveValue('draft-v2.md')
  expect(
    await page.evaluate(() => JSON.stringify([localStorage, sessionStorage, history.state])),
  ).not.toMatch(/Changes in A|draft-v2/)
})

test('Work Area drops the draft when another account in the same workspace answers the retry', async ({
  page,
}) => {
  const { refreshAccount } = await mockWorkAreaWorkspace(page)
  const { editor } = await startWorkspaceDraft(page)
  const recheck = await failAccountCheck(page, 503, refreshAccount)
  const other = crypto.randomUUID()
  await page.route(switcher, (route) =>
    route.fulfill({
      json: {
        currentAccountId: other,
        workspace: WORKSPACE,
        accounts: [{ id: other, email: 'second@example.test', choices: [WORKSPACE] }],
      },
    }),
  )
  await recheck.click()
  await expect(page.getByRole('button', { name: /second@example.test/ })).toBeVisible()
  await expect(page).toHaveURL('/')
  await expect(editor).toHaveCount(0)
  await expect.poll(() => warnsOnRefresh(page)).toBe(false)
  await page.unroute(switcher)
  await refreshAccount()
  await expect(page.getByRole('button', { name: /workarea@example.com/ })).toBeVisible()
  await expect(editor).toHaveCount(0)
  await expect.poll(() => warnsOnRefresh(page)).toBe(false)
})

test('Work Area forgets edits on account denial even if the same workspace becomes available again', async ({
  page,
}) => {
  const { artifacts, refreshAccount } = await mockWorkAreaWorkspace(page)
  const { panel, content, editor } = await startWorkspaceDraft(page)
  const retry = await failAccountCheck(page, 403, refreshAccount)
  await expect.poll(() => warnsOnRefresh(page)).toBe(false)
  await retry.click()
  await panel.getByRole('tab', { name: /文件/ }).click()
  await panel.getByRole('button', { name: /ingest-design/ }).click()
  await expect(editor).toHaveCount(0)
  await panel.getByRole('button', { name: '编辑', exact: true }).click()
  await expect(content).toHaveValue(artifacts.get(DOC_ID)!.texts.get(2)!)
})

test('Work Area releases a pending save completed while Add account is open', async ({ page }) => {
  const { artifacts } = await mockWorkAreaWorkspace(page)
  const { editor, panel } = await startWorkspaceDraft(page)
  let release!: () => void
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/rpc', async (route) => {
    if (route.request().postDataJSON().action === 'artifacts.saveArtifactVersion') await held
    return route.fallback()
  })
  const saving = page.waitForRequest(
    (request) =>
      request.url().endsWith('/rpc') && request.postDataJSON().action === 'artifacts.saveArtifactVersion',
  )
  await editor.getByRole('button', { name: '保存新版本' }).click()
  await saving
  try {
    await openAddAccount(page)
    await expect(editor).toHaveCount(0)
    expect(await warnsOnRefresh(page)).toBe(true)
  } finally {
    release()
  }
  await expect.poll(() => warnsOnRefresh(page)).toBe(false)
  await page.getByRole('button', { name: '返回当前账号' }).click()
  await expect(panel.getByRole('tab', { name: '总览' })).toBeVisible()
  await expect(editor).toHaveCount(0)
  expect(artifacts.get(DOC_ID)!.texts.get(3)).toBe('# Changes in A')
})

test('Workspace tabs and browser history restore only the originating Work Area draft', async ({ page }) => {
  const { artifacts } = await mockWorkAreaWorkspace(page)
  const { panel, tabs, thread, inbox, editor, title, content } = await startWorkspaceDraft(page)
  await inbox.click()
  await expect(panel).toHaveCount(0)
  await expect(editor).toHaveCount(0)
  const document = artifacts.get(DOC_ID)!
  document.detail.latestVersion = 3
  document.detail.versions.push({ ...document.detail.versions[0], version: 3 })
  document.texts.set(3, '# Changed elsewhere')
  await thread.click()
  await expect(content).toHaveValue('# Changes in A')
  await expect(title).toHaveValue('draft-v2.md')
  await expect(thread).toBeFocused()
  await expect(panel.locator('[data-slot="artifact-meta"]')).toContainText('v2')
  await page.goBack()
  await expect(editor).toHaveCount(0)
  await page.goForward()
  await expect(content).toHaveValue('# Changes in A')

  await inbox.click()
  expect(await warnsOnRefresh(page)).toBe(true)
  const dialog = page.getByRole('dialog', { name: '放弃未保存的更改？' })
  await thread.click({ button: 'middle' })
  await expect(dialog).toContainText('ingest-design.md')
  const cancel = dialog.getByRole('button', { name: '取消' })
  await expect(cancel).toBeFocused()
  await cancel.click()
  await expect(dialog).toHaveCount(0)
  await thread.click()
  await expect(content).toHaveValue('# Changes in A')
  await expect(title).toHaveValue('draft-v2.md')
  const saving = page.waitForRequest(
    (request) =>
      request.url().endsWith('/rpc') && request.postDataJSON().action === 'artifacts.saveArtifactVersion',
  )
  await editor.getByRole('button', { name: '保存新版本' }).click()
  expect((await saving).postDataJSON().args[1].expectedVersion).toBe(2)
  await expect(editor.getByRole('button', { name: '加载最新版本' })).toBeVisible()
  await thread.click({ button: 'middle' })
  await dialog.getByRole('button', { name: '放弃更改并关闭' }).click()
  await expect(thread).toHaveCount(0)
  expect(await warnsOnRefresh(page)).toBe(false)
  const selected = tabs.getByRole('button', { name: '收件箱', exact: true })
  await expect(selected).toBeFocused()
  await selected.click({ button: 'right' })
  await page.getByRole('menuitem', { name: '重新打开关闭的标签页' }).click()
  await expect(panel.getByRole('tab', { name: '总览' })).toBeVisible()
  await expect(editor).toHaveCount(0)
  await panel.getByRole('tab', { name: /文件/ }).click()
  await panel.getByRole('button', { name: /ingest-design/ }).click()
  await expect(panel.locator('[data-slot="artifact-markdown-preview"]')).toContainText('Changed elsewhere')
})

test('Workspace tabs block Close others during a save and release the draft when it succeeds', async ({
  page,
}) => {
  const { artifacts } = await mockWorkAreaWorkspace(page)
  const { tabs, thread, inbox, panel, editor } = await startWorkspaceDraft(page)
  let release!: () => void
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  let reads = 0
  await page.route('**/rpc', async (route) => {
    const { action } = route.request().postDataJSON()
    if (action.startsWith('artifacts.getArtifact')) reads++
    if (action === 'artifacts.saveArtifactVersion') await held
    await route.fallback()
  })
  const saving = page.waitForRequest(
    (request) =>
      request.url().endsWith('/rpc') && request.postDataJSON().action === 'artifacts.saveArtifactVersion',
  )
  await editor.getByRole('button', { name: '保存新版本' }).click()
  await saving
  const status = page.locator('[data-slot="work-area-saving"]')
  try {
    await inbox.click()
    await expect(panel).toHaveCount(0)
    await tabs.getByRole('button', { name: '收件箱', exact: true }).click({ button: 'right' })
    await page.getByRole('menuitem', { name: '关闭其他标签页' }).click()
    await expect(status).toHaveText('保存中…')
    await expect(thread).toBeVisible()
    await expect(page.getByRole('dialog')).toHaveCount(0)
  } finally {
    release()
  }
  await expect(status).toHaveCount(0)
  expect(artifacts.get(DOC_ID)!.texts.get(3)).toBe('# Changes in A')
  expect(reads).toBe(0)
  await thread.click()
  await expect(panel.getByRole('tab', { name: '总览' })).toBeVisible()
  await expect(editor).toHaveCount(0)
  await panel.getByRole('tab', { name: /文件/ }).click()
  await panel.getByRole('button', { name: /draft-v2/ }).click()
  await expect(panel.locator('[data-slot="artifact-markdown-preview"]')).toContainText('Changes in A')
})

test('Workspace tabs clear a draft on revoked write access and report the failing request', async ({
  page,
}) => {
  const { artifacts } = await mockWorkAreaWorkspace(page)
  const { panel, inbox, thread, editor } = await startWorkspaceDraft(page)
  await page.route('**/rpc', async (route) => {
    if (route.request().postDataJSON().action !== 'artifacts.saveArtifactVersion') return route.fallback()
    return route.fulfill({ status: 403, headers: { 'x-request-id': 'write-access-denied' } })
  })
  await editor.getByRole('button', { name: '保存新版本' }).click()
  await expect(panel.getByRole('alert')).toContainText('write-access-denied')
  await expect(editor).toHaveCount(0)
  await expect(panel.locator('[data-slot="work-area-tab-edit"]')).toHaveCount(0)
  await inbox.click()
  await expect(panel).toHaveCount(0)
  await thread.click()
  await expect(panel.getByRole('tab', { name: '总览' })).toBeVisible()
  await expect(editor).toHaveCount(0)
  expect(artifacts.get(DOC_ID)!.detail.latestVersion).toBe(2)
})

test('Workspace tabs wait for fresh thread access and forget a revoked draft', async ({ page }) => {
  const { artifacts } = await mockWorkAreaWorkspace(page)
  const { panel, inbox, thread, editor, content } = await startWorkspaceDraft(page)
  await inbox.click()
  await expect(editor).toHaveCount(0)
  let release!: () => void
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  let reads = 0
  let denied = true
  await page.route('**/rpc', async (route) => {
    const { action } = route.request().postDataJSON()
    if (action.startsWith('artifacts.getArtifact')) reads++
    if (action !== 'agents.getIssueThread' || !denied) return route.fallback()
    await held
    return route.fulfill({ status: 403, headers: { 'x-request-id': 'thread-access-denied' } })
  })
  const checking = page.waitForRequest(
    (request) => request.url().endsWith('/rpc') && request.postDataJSON().action === 'agents.getIssueThread',
  )
  await thread.click()
  await checking
  try {
    await expect(panel).toBeVisible()
    await expect(editor).toHaveCount(0)
    await expect(panel.locator('[data-slot="work-area-tabs"]')).toHaveCount(0)
  } finally {
    release()
  }
  await expect(page.getByRole('alert').first()).toContainText('thread-access-denied')
  expect(reads).toBe(0)
  denied = false
  await inbox.click()
  await expect(panel).toHaveCount(0)
  await page.goBack()
  await expect(panel.getByRole('tab', { name: '总览' })).toBeVisible()
  await expect(panel.locator('[data-slot="work-area-tabs"]')).toHaveCount(0)
  await panel.getByRole('tab', { name: /文件/ }).click()
  await panel.getByRole('button', { name: /ingest-design/ }).click()
  await panel.getByRole('button', { name: '编辑', exact: true }).click()
  await expect(content).toHaveValue(artifacts.get(DOC_ID)!.texts.get(2)!)
})

test('Workspace retains the main pane and keyboard sizing across responsive navigation', async ({ page }) => {
  const errors = attachErrorTracking(page)
  const warnings: string[] = []
  page.on('console', (message) => {
    if (message.type() === 'warning') warnings.push(message.text())
  })
  await mockWorkAreaWorkspace(page)
  await openThreadFiles(page)
  const composer = page.getByRole('textbox', { name: '消息' })
  await composer.fill('Unsent draft')
  const main = await page.getByRole('main').elementHandle()
  if (!main) throw new Error('Missing workspace main pane')
  const divider = page.getByRole('separator', { name: '调整导航宽度' })
  const position = () => divider.evaluate((node) => Math.round(node.getBoundingClientRect().x))
  const start = await position()
  await divider.press('ArrowRight')
  await expect.poll(position).toBe(start + 8)
  const details = page.getByRole('separator', { name: '调整详情宽度' })
  await details.press('ArrowLeft')
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(divider).toHaveCount(0)
  await expect(composer).toHaveValue('Unsent draft')
  await page.setViewportSize({ width: 1440, height: 900 })
  await expect.poll(position).toBe(start + 8)
  await expect(composer).toHaveValue('Unsent draft')
  await expect(details).toHaveAttribute('aria-valuenow', '60')
  errors.assertClean()
  expect(await main.evaluate((node) => node.isConnected)).toBe(true)
  expect(warnings.filter((warning) => /controlling.*layout/i.test(warning))).toEqual([])
})

test('Work Area rechecks access and keeps the same draft across collapse and responsive layouts', async ({
  page,
}) => {
  const errors = attachErrorTracking(page)
  const { artifacts } = await mockWorkAreaWorkspace(page)
  const panel = await openThreadFiles(page)
  const toggle = page.getByRole('button', { name: '线程上下文', exact: true })
  const editor = page.locator('[data-slot="artifact-editor"]')
  const title = editor.getByLabel('标题')
  const content = editor.getByLabel('Markdown 内容')
  await panel.getByRole('button', { name: /ingest-design/ }).click()
  await panel.getByRole('button', { name: '编辑', exact: true }).click()
  await title.fill('draft.md')
  await content.fill('# Desktop edits')
  await toggle.click()
  await expect(panel).toHaveCount(0)
  await expect(editor).toHaveCount(0)
  const reads: string[] = []
  page.on('request', (request) => {
    if (!request.url().endsWith('/rpc')) return
    const { action } = request.postDataJSON()
    if (action.startsWith('artifacts.getArtifact')) reads.push(action)
  })
  await page.evaluate(() => window.document.dispatchEvent(new Event('visibilitychange')))
  await page.keyboard.press('Escape')
  await toggle.click()
  await expect(content).toHaveValue('# Desktop edits')
  await expect(title).toHaveValue('draft.md')
  expect(reads).toEqual(['artifacts.getArtifact', 'artifacts.getArtifactText'])

  await page.setViewportSize({ width: 390, height: 844 })
  await expect(panel).toHaveCount(0)
  await toggle.click()
  const inspector = page.getByRole('dialog', { name: '线程检查器' })
  await expect(inspector).toBeVisible()
  await expect(content).toHaveValue('# Desktop edits')
  await content.fill('# Edits from mobile')
  await inspector.getByRole('button', { name: '关闭', exact: true }).click()
  await expect(editor).toHaveCount(0)
  await toggle.click()
  await expect(content).toHaveValue('# Edits from mobile')
  await page.setViewportSize({ width: 1440, height: 900 })
  await expect(inspector).toHaveCount(0)
  await expect(content).toHaveValue('# Edits from mobile')
  await expect(title).toHaveValue('draft.md')
  await toggle.click()
  await expect(panel).toHaveCount(0)
  const document = artifacts.get(DOC_ID)!
  artifacts.delete(DOC_ID)
  await toggle.click()
  await expect(panel).toContainText('未找到该产物')
  await expect(editor).toHaveCount(0)
  await toggle.click()
  artifacts.set(DOC_ID, document)
  await toggle.click()
  await expect(panel.locator('[data-slot="artifact-markdown-preview"]')).toContainText('Ingest Design')
  await panel.getByRole('button', { name: '编辑', exact: true }).click()
  await expect(content).toHaveValue(document.texts.get(2)!)
  errors.assertClean()
})

test('Expanding an artifact preserves its version and shares a single editor with the panel', async ({
  page,
}) => {
  const errors = attachErrorTracking(page)
  await mockWorkAreaWorkspace(page)
  const panel = await openThreadFiles(page)
  const drawer = page.getByRole('dialog')
  const expand = panel.getByRole('button', { name: '在抽屉中打开' })
  const editor = page.locator('[data-slot="artifact-editor"]')
  await panel.getByRole('button', { name: /ingest-design/ }).click()
  await panel.getByRole('combobox', { name: '切换产物版本' }).click()
  await page.getByRole('option', { name: /v1/ }).click()
  await expect(panel.locator('[data-slot="artifact-markdown-preview"]')).toContainText('Original design')
  await expand.click()
  await expect(drawer.locator('[data-slot="artifact-meta"]')).toContainText('v1')
  await expect(drawer.locator('[data-slot="artifact-markdown-preview"]')).toContainText('Original design')
  await drawer.getByRole('button', { name: '切换至最新版编辑' }).click()
  await expect(drawer.locator('[data-slot="artifact-markdown-preview"]')).toContainText('Ingest Design')
  await page.keyboard.press('Escape')
  await expect(drawer).toHaveCount(0)
  await expect(expand).toBeFocused()
  await expect(panel.locator('[data-slot="artifact-markdown-preview"]')).toContainText('Ingest Design')

  await panel.getByRole('button', { name: '编辑', exact: true }).click()
  await editor.getByLabel('标题').fill('updated.md')
  await editor.getByLabel('Markdown 内容').fill('# In the panel')
  await expand.click()
  await expect(editor).toHaveCount(1)
  await expect(drawer.getByLabel('标题')).toHaveValue('updated.md')
  await expect(drawer.getByLabel('Markdown 内容')).toHaveValue('# In the panel')
  await expect(drawer.getByRole('button', { name: '刷新产物' })).toBeDisabled()
  await drawer.getByLabel('Markdown 内容').fill('# In the drawer')
  await drawer.getByRole('button', { name: '关闭', exact: true }).click()
  await expect(editor).toHaveCount(1)
  await expect(panel.getByLabel('Markdown 内容')).toHaveValue('# In the drawer')
  await expand.click()
  await drawer.getByRole('button', { name: '保存新版本' }).click()
  await expect(drawer.locator('[data-slot="artifact-meta"]')).toContainText('v3')
  await page.keyboard.press('Escape')
  await expect(editor).toHaveCount(0)
  await expect(panel.locator('[data-slot="artifact-markdown-preview"]')).toContainText('In the drawer')
  errors.assertClean()
})

test('Single close and Delete ask before discarding edits, including empty content', async ({ page }) => {
  const errors = attachErrorTracking(page)
  const { artifacts } = await mockWorkAreaWorkspace(page)
  const panel = await openThreadFiles(page)
  const tabs = panel.locator('[data-slot="work-area-tabs"]')
  const tab = tabs.getByRole('button', { name: 'ingest-design.md', exact: true })
  const close = tabs.getByRole('button', { name: '关闭 ingest-design.md' })
  const dialog = page.getByRole('dialog', { name: '放弃未保存的更改？' })
  const file = panel.getByRole('button', { name: /ingest-design/ })
  await file.click()
  await panel.getByRole('button', { name: '编辑', exact: true }).click()
  await panel.getByLabel('标题').fill('renamed.md')
  await tab.press('Delete')
  await expect(dialog).toContainText('ingest-design.md')
  await expect(dialog.getByRole('button', { name: '取消' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(tab).toBeFocused()
  await expect(panel.getByLabel('标题')).toHaveValue('renamed.md')
  await panel.getByLabel('标题').fill('ingest-design.md')
  await expect(tabs.locator('[data-slot="work-area-tab-edit"]')).toHaveCount(0)
  await panel.getByLabel('Markdown 内容').fill('')
  await close.click()
  await dialog.getByRole('button', { name: '放弃更改并关闭' }).click()
  await expect(tabs).toHaveCount(0)
  await expect(panel.getByRole('tab', { name: /文件/ })).toBeFocused()
  await file.click()
  await panel.getByRole('button', { name: '编辑', exact: true }).click()
  await expect(panel.getByLabel('Markdown 内容')).toHaveValue(artifacts.get(DOC_ID)!.texts.get(2)!)
  await close.click()
  await expect(tabs).toHaveCount(0)
  errors.assertClean()
})

test('Close others and Close all list only the drafts that will be discarded', async ({ page }) => {
  const errors = attachErrorTracking(page)
  const { artifacts } = await mockWorkAreaWorkspace(page)
  const panel = await openThreadFiles(page)
  const tabs = panel.locator('[data-slot="work-area-tabs"]')
  const inspector = tabs.getByRole('button', { name: '检查器', exact: true })
  const files = panel.locator('[data-slot="thread-artifacts-list"]')
  const dialog = page.getByRole('dialog', { name: '放弃未保存的更改？' })
  const more = tabs.getByRole('button', { name: '更多标签页' })
  const closeAll = page.getByRole('menuitem', { name: '关闭全部标签页' })
  const discard = dialog.getByRole('button', { name: '放弃更改并关闭' })
  const content = panel.getByLabel('Markdown 内容')
  async function editFile(name: RegExp, value: string) {
    await files.getByRole('button', { name }).click()
    await panel.getByRole('button', { name: '编辑', exact: true }).click()
    await content.fill(value)
  }

  await editFile(/ingest-design/, '# First draft')
  await inspector.click()
  await editFile(/load-test/, 'Service,Region')
  await more.click()
  await page.getByRole('menuitem', { name: '关闭其他标签页' }).click()
  await expect(dialog.getByRole('listitem')).toHaveText(['ingest-design.md'])
  await discard.click()
  await expect(tabs.locator('[data-slot="work-area-tab-edit"]')).toHaveCount(1)
  await expect(content).toHaveValue('Service,Region')
  await inspector.click()
  await editFile(/ingest-design/, '# Second draft')
  await inspector.click()
  await more.click()
  await closeAll.click()
  await expect(dialog.getByRole('listitem')).toHaveText(['load-test.csv', 'ingest-design.md'])
  await dialog.getByRole('button', { name: '取消' }).click()
  await tabs.getByRole('button', { name: 'ingest-design.md', exact: true }).click()
  await expect(content).toHaveValue('# Second draft')
  await more.click()
  await closeAll.click()
  await discard.click()
  await expect(tabs).toHaveCount(0)
  await expect(panel.locator('[data-slot="artifact-editor"]')).toHaveCount(0)
  expect(artifacts.get(DOC_ID)!.detail.latestVersion).toBe(2)
  expect(artifacts.get(CSV_ID)!.detail.latestVersion).toBe(1)
  errors.assertClean()
})

test('A pending save cannot be closed and clears its dirty status on success', async ({ page }) => {
  await mockWorkAreaWorkspace(page)
  const panel = await openThreadFiles(page)
  const tabs = panel.locator('[data-slot="work-area-tabs"]')
  const close = tabs.getByRole('button', { name: '关闭 ingest-design.md' })
  let release!: () => void
  const saving = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/rpc', async (route) => {
    if (route.request().postDataJSON().action === 'artifacts.saveArtifactVersion') await saving
    await route.fallback()
  })
  await panel.getByRole('button', { name: /ingest-design/ }).click()
  await panel.getByRole('button', { name: '编辑', exact: true }).click()
  await panel.getByLabel('Markdown 内容').fill('# Keep the save')
  await panel.getByRole('button', { name: '保存新版本' }).click()
  try {
    await expect(close).toBeDisabled()
    await tabs.getByRole('button', { name: 'ingest-design.md', exact: true }).press('Delete')
    await expect(tabs.getByRole('status')).toHaveText('保存中…')
    await tabs.getByRole('button', { name: '检查器', exact: true }).click()
    await tabs.getByRole('button', { name: '更多标签页' }).click()
    await expect(page.getByRole('menuitem', { name: '关闭全部标签页' })).toBeDisabled()
    await page.keyboard.press('Escape')
  } finally {
    release()
  }
  await expect(close).toBeEnabled()
  await expect(tabs.locator('[data-slot="work-area-tab-edit"]')).toHaveCount(0)
  await close.click()
  await expect(tabs).toHaveCount(0)
  await panel.getByRole('button', { name: /ingest-design/ }).click()
  await expect(panel.locator('[data-slot="artifact-markdown-preview"]')).toContainText('Keep the save')
})

test('Worker step drawer has one close button and Back only when opened from the inspector', async ({
  page,
}) => {
  const errors = attachErrorTracking(page)
  await mockWorkAreaWorkspace(page, 'ready', true)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/?view=thread%3A' + THREAD_ID)
  const step = page.locator('[data-slot="worker-run-step"] [data-slot="button"]').first()
  const drawer = page.getByRole('dialog', { name: '线程检查器' })
  const close = drawer.getByRole('button', { name: '关闭', exact: true })
  const back = drawer.getByRole('button', { name: '返回线程检查器' })
  const detail = page.locator('[data-slot="worker-step-pane"]')
  await step.click()
  await expect(detail).toBeVisible()
  await expect(close).toHaveCount(1)
  await expect(back).toHaveCount(0)
  await close.press('Enter')
  await expect(drawer).toHaveCount(0)

  await page.getByRole('button', { name: '线程上下文', exact: true }).click()
  await drawer.locator('[data-slot="agent-lanes-trail"] [data-slot="collapsible-trigger"]').click()
  await drawer.locator('[data-slot="agent-lane"] button').first().click()
  await expect(detail).toBeVisible()
  await expect(close).toHaveCount(1)
  await back.press('Enter')
  await expect(drawer.getByRole('tab', { name: '总览' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(drawer).toHaveCount(0)
  await page.setViewportSize({ width: 1440, height: 900 })
  await step.click()
  await expect(detail).toBeVisible()
  await detail.getByRole('button', { name: '关闭', exact: true }).click()
  await expect(detail).toHaveCount(0)

  // A desktop step carried into a narrow viewport has no previous mobile inspector.
  await page.getByRole('button', { name: '线程上下文', exact: true }).click()
  await step.click()
  await expect(detail).toBeVisible()
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(close).toHaveCount(1)
  await expect(back).toHaveCount(0)
  await close.press('Enter')
  await expect(drawer).toHaveCount(0)
  errors.assertClean()
})

test('Work Area drops a draft when the artifact is no longer accessible', async ({ page }) => {
  const { artifacts } = await mockWorkAreaWorkspace(page)
  const panel = await openThreadFiles(page)
  await panel.getByRole('button', { name: /ingest-design/ }).click()
  await panel.getByRole('button', { name: '编辑', exact: true }).click()
  await panel.getByLabel('Markdown 内容').fill('# private draft')
  const tabs = panel.locator('[data-slot="work-area-tabs"]')
  const inspector = tabs.getByRole('button', { name: '检查器', exact: true })
  const documentTab = tabs.getByRole('button', { name: 'ingest-design.md', exact: true })
  await inspector.click()
  const document = artifacts.get(DOC_ID)!
  artifacts.delete(DOC_ID)
  await documentTab.click()
  await expect(panel).toContainText('未找到该产物')
  await expect(panel.locator('[data-slot="artifact-editor"]')).toHaveCount(0)
  artifacts.set(DOC_ID, document)
  await inspector.click()
  await documentTab.click()
  await expect(panel.locator('[data-slot="artifact-markdown-preview"]')).toContainText('Ingest Design')
  await panel.getByRole('button', { name: '编辑', exact: true }).click()
  await expect(panel.getByLabel('Markdown 内容')).toHaveValue(document.texts.get(2)!)
})

for (const state of ['none', 'tooLarge'] as const) {
  test(`Work Area respects ${state} checkpoint results for files mentioned in the transcript`, async ({
    page,
  }) => {
    await mockWorkAreaWorkspace(page, state)
    const panel = await openThreadFiles(page)
    await panel.getByRole('button', { name: /ContextPanel\.tsx/ }).click()
    await expect(panel).toContainText(state === 'tooLarge' ? '这次改动过大' : '此文件暂无可预览的文本变更')
    await expect(panel.locator('[data-slot="diff-viewer"]')).toHaveCount(0)
    await expect(panel).not.toContainText('fromMessage()')
    await panel.getByRole('button', { name: '在变更标签页查看' }).click()
    if (state === 'tooLarge') {
      await expect(panel.locator('[data-slot="diff-too-large"]')).toBeVisible()
      await expect(panel.locator('[data-slot="diff-viewer"]')).toHaveCount(0)
    } else {
      await expect(panel).toContainText('当前检查点暂无变更')
      await expect(panel.locator('[data-slot="diff-viewer"]')).toHaveCount(0)
      await expect(panel).not.toContainText('fromMessage()')
    }
  })
}

test('Bot quotes the selected text from the visible revision without replacing the draft', async ({
  page,
}) => {
  const { artifacts } = await mockWorkAreaWorkspace(page)
  Object.assign(artifacts.get(DOC_ID)!.detail, { live: { ownerId: USER_ID, workspaceId: WORKSPACE.id } })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/?view=home')
  const draft = page.getByRole('textbox', { name: '消息', exact: true })
  await draft.fill('再检查一次')
  const panel = page.locator('[data-slot="context-panel"]')
  await panel.getByRole('button', { name: /ingest-design/ }).click()
  await panel.getByRole('combobox', { name: '切换产物版本' }).click()
  await page.getByRole('option', { name: /v1/ }).click()
  await expect(panel.locator('[data-slot="artifact-markdown-preview"]')).toContainText('Original design')
  await panel.getByRole('button', { name: '引用到聊天' }).click()
  const text = page.getByRole('textbox', { name: '所选文本' })
  await expect(text).toHaveValue('# Original design')
  await text.click()
  await text.evaluate((field: HTMLTextAreaElement) => field.setSelectionRange(2, 11, 'forward'))
  await text.press('Shift+ArrowLeft')
  await expect(page.getByRole('dialog').getByRole('status')).toHaveText('8 / 2000')
  await page.getByRole('button', { name: '添加引用' }).click()
  const preview = page.locator('[data-slot="composer"] blockquote')
  await expect(preview).toContainText('引用 v1')
  await expect(preview.getByText('Original', { exact: true })).toBeVisible()
  await expect(draft).toHaveValue('再检查一次')
  await page.getByRole('button', { name: '移除引用' }).click()
  await expect(preview).toHaveCount(0)
  await expect(draft).toHaveValue('再检查一次')
})

test('Bot home retains a Markdown draft through a failed Bot refresh and drops it on denial', async ({
  page,
}) => {
  const { artifacts, refreshBots } = await mockWorkAreaWorkspace(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/?view=home')
  const panel = page.locator('[data-slot="context-panel"]')
  const content = panel.getByLabel('Markdown 内容')
  const edit = async () => {
    await panel.getByRole('button', { name: /ingest-design/ }).click()
    await panel.getByRole('button', { name: '编辑', exact: true }).click()
  }
  await edit()
  await content.fill('# Unsaved Bot draft')
  const error = page.getByRole('alert').filter({ hasText: 'bots-refresh' })
  const retry = error.getByRole('button', { name: '重试' })
  const failRefresh = async (status: number) => {
    await page.route('**/rpc', (route) => {
      if (route.request().postDataJSON().action !== 'bots.listBotsForWorkspace') return route.fallback()
      return route.fulfill({ status, headers: { 'x-request-id': 'bots-refresh' } })
    })
    await refreshBots()
    await expect(error).toBeVisible()
    await page.unroute('**/rpc')
    await expect(content).toBeHidden()
    await expect(page.locator('[data-slot="composer"]')).toBeHidden()
  }
  await failRefresh(503)
  await expect.poll(() => warnsOnRefresh(page)).toBe(true)
  await retry.click()
  await expect(content).toHaveValue('# Unsaved Bot draft')
  await failRefresh(403)
  await expect.poll(() => warnsOnRefresh(page)).toBe(false)
  await retry.click()
  await edit()
  await expect(content).toHaveValue(artifacts.get(DOC_ID)!.texts.get(2)!)
})

test('Branch from here creates a branched thread from Foreman and Worker replies with retry-stable and edit-rotated Idempotency-Key', async ({
  page,
}) => {
  await mockWorkAreaWorkspace(page)
  const FOREMAN_TURN_ID = '00000000-0000-4000-8000-000000000081'
  const BRANCH_1_ID = '00000000-0000-4000-8000-000000000082'
  const BRANCH_2_ID = '00000000-0000-4000-8000-000000000083'
  const branchCalls: { url: string; key: string; body: unknown }[] = []

  await page.route('**/mikka/api/threads/*/branch', async (route) => {
    const req = route.request()
    const key = req.headers()['idempotency-key'] ?? ''
    const body = req.postDataJSON()
    branchCalls.push({ url: new URL(req.url()).pathname, key, body })
    if (branchCalls.length <= 2) {
      return route.fulfill({
        status: 500,
        headers: { 'x-request-id': 'req-branch-500' },
        json: { error: { code: 'unavailable', message: 'Temporary failure' } },
      })
    }
    const nextThreadId = branchCalls.length === 3 ? BRANCH_1_ID : BRANCH_2_ID
    return route.fulfill({
      status: 201,
      headers: { 'x-request-id': 'req-branch-ok' },
      json: {
        threadId: nextThreadId,
        duplicate: false,
        sourceThreadId: THREAD_ID,
        inheritedEntries: 3,
        truncated: false,
      },
    })
  })

  await page.route('**/rpc', async (route) => {
    const payload = route.request().postDataJSON() as { action?: string; args?: unknown[] }
    if (payload.action !== 'agents.getIssueThread') return route.fallback()
    const requestedId = String(payload.args?.[0] ?? THREAD_ID)
    if (requestedId === BRANCH_1_ID || requestedId === BRANCH_2_ID) {
      return route.fulfill({
        json: {
          version: 1,
          ok: true,
          result: {
            thread: {
              id: requestedId,
              threadId: requestedId,
              issueId: null,
              factoryTaskId: null,
              latestRunId: null,
              status: 'succeeded',
              stopping: false,
              ownedByCurrentUser: true,
              replyAvailable: true,
              detail: { name: 'Branched thread', agentName: 'Mikka', botId: BOT.id },
              prompt: requestedId === BRANCH_1_ID ? 'Explore streaming v2' : 'Try Redis instead',
            },
            chunks: [],
            chunksAppend: false,
            chunkCursor: null,
            messages: [],
            historyPage: { count: 0, latest: null, before: null, append: false, chain: requestedId },
          },
        },
      })
    }
    return route.fulfill({
      json: {
        version: 1,
        ok: true,
        result: {
          thread: {
            id: RUN_ID,
            threadId: THREAD_ID,
            issueId: TASK_ID,
            factoryTaskId: FACTORY_TASK_ID,
            latestRunId: RUN_ID,
            status: 'succeeded',
            stopping: false,
            ownedByCurrentUser: true,
            replyAvailable: true,
            detail: { name: 'Branch source thread', agentName: 'Codex', botId: BOT.id },
            prompt: 'Evaluate queue design',
          },
          foreman: {
            target: 'foreman',
            turnId: FOREMAN_TURN_ID,
            model: null,
            turns: [
              {
                id: FOREMAN_TURN_ID,
                message: 'Compare SQLite vs Postgres queue',
                response: 'Foreman recommendation: use Postgres skip locked.',
                outcome: 'answer',
                at: '2026-12-28T16:30:01.000Z',
                finishedAt: '2026-12-28T16:30:02.000Z',
              },
            ],
          },
          chunks: [
            {
              at: { $mikka: 'date', value: '2026-12-28T16:30:05.000Z' },
              chunk: {
                type: 'text',
                id: RUN_ID + ':0',
                text: 'Worker implementation summary: added Postgres queue.',
              },
            },
          ],
          chunksAppend: false,
          chunkCursor: null,
          messages: [],
          historyPage: { count: 1, latest: null, before: null, append: false, chain: THREAD_ID },
        },
      },
    })
  })

  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/?view=thread%3A' + THREAD_ID)

  // 1. Branch from Foreman assistant reply: verify retry preserves Idempotency-Key and edit rotates it
  const foremanTurn = page
    .locator('article[data-slot="message-turn"]')
    .filter({ hasText: 'Foreman recommendation: use Postgres skip locked.' })
  await foremanTurn.getByRole('button', { name: '从此处分支' }).click()
  const dialog = page.getByRole('dialog', { name: '从此处分支' })
  await expect(dialog).toBeVisible()
  await expect(dialog.locator('[data-slot="branch-thread-excerpt"]')).toContainText('Foreman recommendation')
  const input = dialog.getByPlaceholder('从这里继续…')
  await input.fill('Explore streaming branch')
  await dialog.getByRole('button', { name: '创建分支' }).click()

  const alert = dialog.getByRole('alert')
  await expect(alert).toContainText('req-branch-500')
  await alert.getByRole('button', { name: '重试' }).click()
  await expect.poll(() => branchCalls.length).toBe(2)
  expect(branchCalls[0].key).toBeTruthy()
  expect(branchCalls[1].key).toBe(branchCalls[0].key)
  expect(branchCalls[1].body).toEqual({
    anchor: { kind: 'foreman_turn', attemptId: FOREMAN_TURN_ID },
    message: 'Explore streaming branch',
  })

  await input.fill('Explore streaming v2')
  await input.press('ControlOrMeta+Enter')
  await expect(dialog).toBeHidden()
  await expect(page).toHaveURL(new RegExp(`view=thread%3A${BRANCH_1_ID}`))
  expect(branchCalls).toHaveLength(3)
  expect(branchCalls[2].url).toBe(`/mikka/api/threads/${THREAD_ID}/branch`)
  expect(branchCalls[2].key).not.toBe(branchCalls[1].key)
  expect(branchCalls[2].body).toEqual({
    anchor: { kind: 'foreman_turn', attemptId: FOREMAN_TURN_ID },
    message: 'Explore streaming v2',
  })

  // 2. Branch from Worker assistant reply: verify worker_run anchor and navigation
  await page.goto('/?view=thread%3A' + THREAD_ID)
  const workerTurn = page
    .locator('article[data-slot="message-turn"]')
    .filter({ hasText: 'Worker implementation summary: added Postgres queue.' })
  await workerTurn.getByRole('button', { name: '从此处分支' }).click()
  await expect(dialog).toBeVisible()
  await expect(dialog.locator('[data-slot="branch-thread-excerpt"]')).toContainText(
    'Worker implementation summary',
  )
  await dialog.getByPlaceholder('从这里继续…').fill('Try Redis instead')
  await dialog.getByRole('button', { name: '创建分支' }).click()
  await expect(dialog).toBeHidden()
  await expect(page).toHaveURL(new RegExp(`view=thread%3A${BRANCH_2_ID}`))
  expect(branchCalls).toHaveLength(4)
  expect(branchCalls[3].url).toBe(`/mikka/api/threads/${THREAD_ID}/branch`)
  expect(branchCalls[3].body).toEqual({
    anchor: { kind: 'worker_run', runId: RUN_ID },
    message: 'Try Redis instead',
  })
})
