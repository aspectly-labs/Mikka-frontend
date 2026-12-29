import { expect, test, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { createWave2FixtureState } from './fixtures'

test.use({ baseURL: process.env.PLAYWRIGHT_WEB_URL ?? 'http://127.0.0.1:4182' })

const USER_ID = '00000000-0000-4000-8000-000000000001'
const WORKSPACE = { id: '00000000-0000-4000-8000-000000000002', name: 'WorkArea WS', kind: 'personal' }
const BOT = { id: '00000000-0000-4000-8000-000000000003', name: 'Coordinator', coordinator: true as const }
const THREAD_ID = '00000000-0000-4000-8000-000000000004'
const RUN_ID = '00000000-0000-4000-8000-000000000005'
const TASK_ID = '00000000-0000-4000-8000-000000000041'
const FACTORY_TASK_ID = '00000000-0000-4000-8000-000000000051'
const ENV_ID = '00000000-0000-4000-8000-000000000090'
const ISO = '2026-12-28T16:30:00.000Z'
const ZONE = { timeZone: 'UTC', detected: 'UTC', source: 'auto' }

const DOC_ID = 'art-workarea-ingest-design'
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

async function mockWorkAreaWorkspace(page: Page) {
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
  await page.context().routeWebSocket(gateway + '**', () => {})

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
        text: '# Ingest Design\n\nStreaming pipeline handles backpressure cleanly.',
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
        text: [
          'Service,Region,Latency (ms),P99 (ms),Cost',
          'api,"San Francisco, CA",42.5,112.4,$12.40',
          'edge,"New York, US",9.25,24.8,$3.10',
          'worker,"Tokyo, JP",118,284.0,$28.00',
        ].join('\n'),
      },
    ],
  ])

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
      return route.fulfill({
        json: {
          factoryTaskId: FACTORY_TASK_ID,
          workspaceId: WORKSPACE.id,
          threadId: THREAD_ID,
          issueId: TASK_ID,
          title: 'Multi-tab WorkArea',
          stage: 'completed',
          userWorkStatus: 'completed',
          outcome: 'change',
          intent: 'code',
          profileId: 'default',
          revision: 1,
          updatedAt: ISO,
          handoff: null,
          acceptance: null,
          pullRequest: null,
        },
      })
    }
    if (path.endsWith(`/factory/tasks/${FACTORY_TASK_ID}/activity`) && method === 'GET') {
      return route.fulfill({
        json: {
          version: 1,
          observedAt: ISO,
          liveWorkspaceId: WORKSPACE.id,
          task: {
            factoryTaskId: FACTORY_TASK_ID,
            workspaceId: WORKSPACE.id,
            threadId: THREAD_ID,
            issueId: TASK_ID,
            title: 'Multi-tab WorkArea',
            stage: 'completed',
            userWorkStatus: 'completed',
            outcome: 'change',
            intent: 'code',
            profileId: 'default',
            revision: 1,
            updatedAt: ISO,
            handoff: null,
            acceptance: null,
            pullRequest: null,
            status: 'completed',
            createdAt: ISO,
            startedAt: ISO,
            endedAt: ISO,
            endedAtSource: 'accepted',
          },
          timeline: { attempts: [], computers: [], waits: [] },
          agents: [],
          artifacts: [],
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
      return route.fulfill({ json: { version: 1, ok: true, result: entry?.text ?? null } })
    }
    if (action === 'agents.getThreadChanges') {
      return route.fulfill({ json: { version: 1, ok: true, result: checkpointChanges } })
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
              status: 'waiting',
              stopping: false,
              ownedByCurrentUser: true,
              replyAvailable: true,
              detail: { name: 'Multi-tab WorkArea', agentName: 'Codex', botId: BOT.id },
              prompt: 'Inspect artifacts and files in-place',
            },
            chunks: [
              {
                at: { $mikka: 'date', value: ISO },
                chunk: { type: 'text', text: 'Ready to inspect artifacts and changed files.' },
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
                state: 'waiting',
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
          working: false,
          enabled: true,
          error: null,
          sources: {},
          artifacts: {},
        },
      },
      'coordinator.getBotCommands': { commands: [] },
      'execution-settings.getBotModelMenu': {
        current: { id: 'fixture', name: 'DeepSeek V4.1 Flash' },
        groups: [],
      },
    }
    return route.fulfill({ json: { version: 1, ok: true, result: responses[action] } })
  })
}

test('Multi-tab WorkArea: open/dedup/close, CSV filter/sort + Escape guard, FileTreeView Tree/List + Diff/Code, single Open in drawer, and WCAG 2.2 AA', async ({
  page,
}) => {
  const errors = attachErrorTracking(page)
  await mockWorkAreaWorkspace(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/?view=thread%3A' + THREAD_ID)

  const panel = page.locator('[data-slot="context-panel"]')
  await panel.getByRole('tablist', { name: '线程检查器' }).getByRole('tab', { name: /文件/ }).click()

  // FileTreeView nested folders default + Tree/List SegmentedControl toggle
  const filesList = panel.locator('[data-slot="thread-files-list"]')
  await expect(filesList).toBeVisible()
  await expect(filesList.locator('[data-slot="file-tree-folder"]').first()).toBeVisible()
  await panel.getByText('列表', { exact: true }).click()
  await expect(filesList.locator('[data-slot="file-tree-folder"]')).toHaveCount(0)
  await panel.getByText('树形', { exact: true }).click()
  await expect(filesList.locator('[data-slot="file-tree-folder"]').first()).toBeVisible()

  // Click a changed file -> opens in-place file tab with Diff | Code viewer toggle
  await filesList.getByRole('button', { name: /ContextPanel\.tsx/ }).click()
  const workAreaTabs = panel.locator('[data-slot="work-area-tabs"]')
  await expect(workAreaTabs).toBeVisible()
  await expect(workAreaTabs.locator('[data-slot="work-area-tab"]')).toHaveCount(2)
  await expect(panel.locator('[data-slot="work-area-file-preview"]')).toBeVisible()
  await panel.getByText('代码', { exact: true }).click()
  await expect(panel.locator('[data-slot="work-area-code-viewer"]')).toBeVisible()
  await expect(panel.locator('[data-slot="work-area-code-lang"]')).toHaveText('tsx')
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
  await expect(tableShell).toHaveAttribute('data-more-end', 'true')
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
  await expect(tableShell).toHaveAttribute('data-more-start', 'true')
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
  await page.goto('/?view=home')
  await expect(panel).toContainText('WorkArea Env')
  await expect(panel).toContainText('aspectly-labs/Mikka-frontend')
  await expect(panel).not.toContainText('v2/github/')

  // Mobile 390x844 overflow & WCAG check on CSV WorkArea tab
  await page.goto('/?view=thread%3A' + THREAD_ID)
  await page.setViewportSize({ width: 390, height: 844 })
  await page
    .getByRole('navigation', { name: '线程标签' })
    .getByRole('button', { name: '工具', exact: true })
    .click()
  await panel.getByRole('tablist', { name: '线程检查器' }).getByRole('tab', { name: /文件/ }).click()
  await panel.locator('[data-slot="thread-artifacts-list"] button').nth(1).click()
  await expect(csvViewer).toBeVisible()
  await assertAccessibleAndNoOverflow(page)

  errors.assertClean()
})
