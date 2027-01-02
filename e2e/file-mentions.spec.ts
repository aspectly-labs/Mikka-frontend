import { expect, test } from '@playwright/test'
import { createWave2FixtureState, deepSeekModel } from './fixtures'

test.use({ baseURL: process.env.PLAYWRIGHT_WEB_URL ?? 'http://127.0.0.1:4182' })

const USER_ID = '00000000-0000-4000-8000-000000000001'
const WORKSPACE = { id: '00000000-0000-4000-8000-000000000002', name: 'FileMentions WS', kind: 'personal' }
const TEAM_WORKSPACE = { id: '00000000-0000-4000-8000-000000000006', name: 'Team WS', kind: 'team' }
const BOT = {
  id: '00000000-0000-4000-8000-000000000003',
  name: 'Coordinator',
  factoryName: null,
  coordinator: true as const,
}
const ENV_ID = '00000000-0000-4000-8000-000000000090'
const THREAD_ID = '00000000-0000-4000-8000-000000000004'
const NEW_THREAD_ID = '00000000-0000-4000-8000-000000000044'
const TURN_ID = '00000000-0000-4000-8000-000000000081'
const REPO_A = 'v2/github.com/aspectly-labs/mikka'
const REPO_B = 'v2/github.com/aspectly-labs/mikka-frontend'
const ISO = '2026-12-28T16:30:00.000Z'
const ZONE = { timeZone: 'UTC', detected: 'UTC', source: 'auto' }

test('New chat and idle Foreman follow-up support @file repo autocomplete and send referencedFiles', async ({
  page,
}) => {
  const wave2 = createWave2FixtureState({
    userId: USER_ID,
    personalWorkspace: WORKSPACE,
    teamWorkspace: TEAM_WORKSPACE,
    coordinatorBot: BOT,
    environment: {
      id: ENV_ID,
      name: 'Multi-Repo Env',
      repositoryKeys: [REPO_A, REPO_B],
      configuredRepositoryKeys: [REPO_A, REPO_B],
    },
    getCurrentWorkspace: () => WORKSPACE,
  })
  const gateway = 'ws://127.0.0.1:4197/mikka/v1/live/test/socket'
  await page.context().routeWebSocket(gateway + '**', () => {})

  const repoMentionQueries: Record<string, string>[] = []
  const startedPayloads: Record<string, unknown>[] = []
  const replyPayloads: Record<string, unknown>[] = []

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
          accounts: [{ id: USER_ID, email: 'mentions@example.com', choices: [WORKSPACE] }],
        },
      })
    }
    if (path.endsWith('/live/ticket')) {
      return route.fulfill({ json: { url: gateway, protocol: 'test', expiresAt: Date.now() + 60000 } })
    }
    if (path.endsWith('/conversations/read-state')) return route.fulfill({ json: { ok: true } })
    if (path.endsWith('/mentions') && method === 'GET') {
      const type = url.searchParams.get('type')
      if (type === 'repo_file') {
        repoMentionQueries.push(Object.fromEntries(url.searchParams.entries()))
        const q = (url.searchParams.get('q') ?? '').toLowerCase()
        const all = [
          {
            type: 'repo_file',
            id: `${REPO_A}::README.md`,
            repositoryKey: REPO_A,
            repository: 'aspectly-labs/Mikka',
            path: 'README.md',
          },
          {
            type: 'repo_file',
            id: `${REPO_B}::README.md`,
            repositoryKey: REPO_B,
            repository: 'aspectly-labs/Mikka-frontend',
            path: 'README.md',
          },
          {
            type: 'repo_file',
            id: `${REPO_A}::src/auth.ts`,
            repositoryKey: REPO_A,
            repository: 'aspectly-labs/Mikka',
            path: 'src/auth.ts',
          },
        ]
        return route.fulfill({
          json: {
            items: all.filter(
              (item) =>
                !q || item.path.toLowerCase().includes(q) || item.repository.toLowerCase().includes(q),
            ),
          },
        })
      }
      return route.fulfill({ json: { type: type ?? 'thread', items: [] } })
    }

    if (await wave2.handleRest(route, path)) return
    if (method !== 'POST') return route.fulfill({ status: 404, json: { error: 'unhandled', path } })

    const { action, args } = request.postDataJSON() as { action: string; args: unknown[] }
    const rpcHandled = wave2.handleRpc(request, action, args)
    if (rpcHandled) return route.fulfill({ json: { version: 1, ok: true, result: rpcHandled.result } })

    if (action === 'agents.startThread') {
      startedPayloads.push(args[0] as Record<string, unknown>)
      return route.fulfill({
        json: { version: 1, ok: true, result: { threadId: NEW_THREAD_ID, duplicate: false } },
      })
    }
    if (action === 'agents.replyToThread') {
      replyPayloads.push(args[0] as Record<string, unknown>)
      return route.fulfill({
        json: { version: 1, ok: true, result: { sent: true, threadId: THREAD_ID, duplicate: false } },
      })
    }
    if (action === 'agents.getIssueThread') {
      const requestedId = String(args[1] ?? THREAD_ID)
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
              detail: { name: 'Idle Foreman thread', agentName: 'Mikka', botId: BOT.id },
              prompt: 'Initial question',
            },
            foreman: {
              target: 'foreman',
              turnId: TURN_ID,
              model: deepSeekModel.modelId,
              choice: { id: deepSeekModel.id },
              repositoryKeys: [REPO_A, REPO_B],
              turns: [
                {
                  id: TURN_ID,
                  message: 'Initial question',
                  response: 'Initial answer',
                  outcome: 'answer',
                  at: ISO,
                  finishedAt: ISO,
                },
              ],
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

    const responses: Record<string, unknown> = {
      'agents.listDevices': [],
      'agents.listAgents': [],
      'agents.listThreadPulls': [],
      'preferences.reportTimeZone': ZONE,
      'preferences.getTimeZoneSetting': ZONE,
      'task-runs.listConversations': { items: [], cursor: null },
      'coordinator.getBotCommands': { commands: [] },
      'execution-settings.getBotModelMenu': {
        current: deepSeekModel,
        groups: [{ id: 'deepseek', label: 'DeepSeek', options: [deepSeekModel] }],
      },
    }
    return route.fulfill({ json: { version: 1, ok: true, result: responses[action] } })
  })

  await page.setViewportSize({ width: 1440, height: 900 })

  // 1. New chat multi-repo @file autocomplete & first send
  await page.goto('/?view=new')
  const newChatInput = page.getByRole('textbox', { name: '消息' })
  await newChatInput.click()
  await newChatInput.pressSequentially('Review @README')

  const frontendChoice = page.getByRole('option').filter({ hasText: 'aspectly-labs/Mikka-frontend' })
  await expect(frontendChoice).toBeVisible()
  await expect(page.getByRole('option').filter({ hasText: 'aspectly-labs/Mikka' })).toHaveCount(2)
  await expect(frontendChoice).not.toContainText('仅限即时发送')
  await frontendChoice.click()

  await expect(page.getByRole('status').filter({ hasText: 'README.md' })).toBeVisible()
  await page.getByRole('button', { name: '发送' }).click()

  await expect.poll(() => startedPayloads.length).toBe(1)
  expect(
    repoMentionQueries.some((q) => q.environmentId === ENV_ID && q.repositoryKeys?.includes(REPO_B)),
  ).toBe(true)
  expect(startedPayloads[0]).toMatchObject({
    environmentId: ENV_ID,
    referencedFiles: [{ repositoryKey: REPO_B, path: 'README.md' }],
  })

  // 2. Idle Foreman follow-up @file autocomplete & reply
  await page.goto('/?view=thread%3A' + THREAD_ID)
  const threadInput = page.getByRole('textbox', { name: '消息' })
  await threadInput.click()
  await threadInput.pressSequentially('Check @auth')

  const authChoice = page.getByRole('option').filter({ hasText: 'src/auth.ts' })
  await expect(authChoice).toBeVisible()
  await expect(authChoice).toContainText('aspectly-labs/Mikka')
  await expect(authChoice).not.toContainText('仅限即时发送')
  await authChoice.click()

  await page.getByRole('button', { name: '发送' }).click()
  await expect.poll(() => replyPayloads.length).toBe(1)
  expect(repoMentionQueries.some((q) => q.threadId === THREAD_ID && !q.environmentId)).toBe(true)
  expect(replyPayloads[0]).toMatchObject({
    threadId: THREAD_ID,
    expectedTurnId: TURN_ID,
    referencedFiles: [{ repositoryKey: REPO_A, path: 'src/auth.ts' }],
  })
})
