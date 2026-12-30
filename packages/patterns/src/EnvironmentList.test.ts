import { i18n } from '@mikka/i18n'
import { describe, expect, it } from 'vitest'
import { QueryClient, QueryObserver } from '@tanstack/react-query'
import type { Detail, Environment } from '@mikka/client'
import {
  canSaveInstructions,
  countInstructionChars,
  DEFAULT_INSTRUCTIONS_MAX_CHARS,
  filterEnvironments,
  formatRepositoryLabel,
  formatSnapshotTimestamp,
  isInstructionsDirty,
  SNAPSHOT_TEMPLATE_OPTIONS,
  snapshotStateLabel,
} from './EnvironmentList'
import { refreshWorkspaceQueries, type TaskList, type WorkspaceLiveEvent } from './liveInvalidation'

const ENV_PROD: Environment = {
  id: '00000000-0000-4000-8000-000000000090',
  name: '生产构建环境',
  repositoryKeys: ['v2/github.com/aspectly-labs/Mikka', 'v2/github.com/aspectly-labs/Mikka-frontend'],
}

const ENV_STAGING: Environment = {
  id: '00000000-0000-4000-8000-000000000091',
  name: '预发验证环境',
  repositoryKeys: ['aspectly-labs/mikka-cloud'],
}

const ENV_EMPTY: Environment = {
  id: '00000000-0000-4000-8000-000000000092',
  name: '临时沙箱',
  repositoryKeys: [],
}

function makeThreadDetail(
  workspaceId: string,
  threadId: string,
  latestRunId: string,
  issueId: string,
): Detail {
  return {
    thread: {
      id: threadId,
      threadId,
      latestRunId,
      issueId,
      factoryTaskId: null,
      prompt: '检查环境构建',
      status: 'running',
      stopping: false,
      ownedByCurrentUser: true,
      replyAvailable: true,
      detail: { name: '环境测试线程' },
    },
    chunks: [],
    chunksAppend: false,
    chunkCursor: null,
    messages: [],
    historyPage: { chain: threadId, before: null, count: 0, latest: null, append: false },
    live: {
      runs: [{ id: latestRunId, workspaceId }],
      revisions: {},
    },
  }
}

describe('formatRepositoryLabel', () => {
  it('strips v2/<host>/ prefix from normalized repository keys', () => {
    expect(formatRepositoryLabel('v2/github.com/aspectly-labs/Mikka-frontend')).toBe(
      'aspectly-labs/Mikka-frontend',
    )
    expect(formatRepositoryLabel('v2/gitlab.example.com/org/team/service')).toBe('org/team/service')
  })

  it('preserves plain owner/repo keys and trims surrounding whitespace', () => {
    expect(formatRepositoryLabel('  aspectly-labs/mikka-cloud  ')).toBe('aspectly-labs/mikka-cloud')
    expect(formatRepositoryLabel('v2/invalid')).toBe('v2/invalid')
  })
})

describe('filterEnvironments', () => {
  const all = [ENV_PROD, ENV_STAGING, ENV_EMPTY]

  it('returns all environments when query is empty or whitespace', () => {
    expect(filterEnvironments(all, '')).toEqual(all)
    expect(filterEnvironments(all, '   ')).toEqual(all)
  })

  it('matches environment names case-insensitively', () => {
    expect(filterEnvironments(all, '预发')).toEqual([ENV_STAGING])
    expect(filterEnvironments(all, '临时')).toEqual([ENV_EMPTY])
  })

  it('matches both raw and formatted repository keys case-insensitively', () => {
    expect(filterEnvironments(all, 'MIKKA-FRONTEND')).toEqual([ENV_PROD])
    expect(filterEnvironments(all, 'v2/github.com/aspectly-labs/mikka')).toEqual([ENV_PROD])
    expect(filterEnvironments(all, 'mikka-cloud')).toEqual([ENV_STAGING])
  })

  it('returns an empty array when no environment matches', () => {
    expect(filterEnvironments(all, 'non-existent-repo')).toEqual([])
  })
})

describe('environment instructions helpers', () => {
  it('counts Unicode code points accurately for ASCII, CJK, and emoji', () => {
    expect(countInstructionChars('')).toBe(0)
    expect(countInstructionChars('pnpm test')).toBe(9)
    expect(countInstructionChars('必须先运行测试')).toBe(7)
    expect(countInstructionChars('🚀✅')).toBe(2)
  })

  it('tracks dirty state accurately against server value', () => {
    expect(isInstructionsDirty(null, 'initial')).toBe(false)
    expect(isInstructionsDirty('initial', 'initial')).toBe(false)
    expect(isInstructionsDirty('updated', 'initial')).toBe(true)
    expect(isInstructionsDirty('', 'initial')).toBe(true)
  })

  it('enforces editability, archived guard, dirty state, character cap, and pending lock', () => {
    const valid = {
      canEdit: true,
      archived: false,
      isDirty: true,
      charCount: 120,
      maxChars: DEFAULT_INSTRUCTIONS_MAX_CHARS,
      isPending: false,
    }
    expect(canSaveInstructions(valid)).toBe(true)
    expect(canSaveInstructions({ ...valid, charCount: DEFAULT_INSTRUCTIONS_MAX_CHARS })).toBe(true)
    expect(canSaveInstructions({ ...valid, charCount: DEFAULT_INSTRUCTIONS_MAX_CHARS + 1 })).toBe(false)
    expect(canSaveInstructions({ ...valid, isDirty: false })).toBe(false)
    expect(canSaveInstructions({ ...valid, canEdit: false })).toBe(false)
    expect(canSaveInstructions({ ...valid, archived: true })).toBe(false)
    expect(canSaveInstructions({ ...valid, isPending: true })).toBe(false)
  })
})

describe('snapshot display helpers', () => {
  it('exposes both Claude and Codex snapshot template options', () => {
    expect(SNAPSHOT_TEMPLATE_OPTIONS).toEqual([
      { value: 'claude', label: 'Claude' },
      { value: 'codex', label: 'Codex' },
    ])
  })

  it('maps every snapshot state and disabled flag in zh-CN and English', async () => {
    await i18n.changeLanguage('zh-CN')
    expect(snapshotStateLabel('ready', false)).toBe('未启用')
    expect(snapshotStateLabel(null, false)).toBe('未启用')
    expect(snapshotStateLabel(null, true)).toBe('未生成')
    expect(snapshotStateLabel(undefined, true)).toBe('未生成')
    expect(snapshotStateLabel('ready', true)).toBe('就绪')
    expect(snapshotStateLabel('building', true)).toBe('构建中')
    expect(snapshotStateLabel('outdated', true)).toBe('已过期')
    expect(snapshotStateLabel('failed', true)).toBe('构建失败')

    await i18n.changeLanguage('en')
    expect(snapshotStateLabel('ready', false)).toBe('Not enabled')
    expect(snapshotStateLabel(null, true)).toBe('Not built')
    expect(snapshotStateLabel('ready', true)).toBe('Ready')
    expect(snapshotStateLabel('building', true)).toBe('Building')
    expect(snapshotStateLabel('outdated', true)).toBe('Outdated')
    expect(snapshotStateLabel('failed', true)).toBe('Build failed')
  })

  it('formats boundary-validated ISO timestamps using active locale', async () => {
    await i18n.changeLanguage('zh-CN')
    expect(formatSnapshotTimestamp('2026-12-25T16:48:00Z')).toMatch(/\d{2}\/\d{2}/)
    await i18n.changeLanguage('en')
    expect(formatSnapshotTimestamp('2026-12-25T16:48:00Z')).toMatch(/\d{2}\/\d{2}/)
  })
})

describe('workspace live queries', () => {
  const scope = 'mikka:user-1:ws-1'
  const workspace = 'ws-1'
  const threadId = '00000000-0000-4000-8000-000000000101'
  const runId = '00000000-0000-4000-8000-000000000202'
  const otherThreadId = '00000000-0000-4000-8000-000000000303'
  const issueId = '00000000-0000-4000-8000-000000000404'
  const otherIssueId = '00000000-0000-4000-8000-000000000405'
  const scheduleId = '00000000-0000-4000-8000-000000000505'
  const detail = makeThreadDetail(workspace, threadId, runId, issueId)

  function check(queryKey: readonly unknown[], events: WorkspaceLiveEvent[], list?: TaskList) {
    const client = new QueryClient()
    client.setQueryData(queryKey, null)
    client.setQueryData([scope, 'thread', threadId], detail)
    client.setQueryData([scope, 'directory'], { pages: [{ items: [detail.thread] }] })
    client.setQueryData([scope, 'chat', 'bot'], {
      sources: { [issueId]: { kind: 'issue', title: 'Task' }, [runId]: { kind: 'run', name: 'Work' } },
      artifacts: { card: { id: 'card', title: 'Report', kind: 'markdown', latestVersion: 1 } },
    })
    if (list) client.setQueryData([scope, 'tasks', 'list', 'bot'], list)
    const stop = new QueryObserver(client, {
      queryKey: [scope, 'thread', threadId],
      queryFn: () => detail,
      staleTime: Infinity,
    }).subscribe(() => {})
    void refreshWorkspaceQueries(client, scope, workspace, events)
    const invalidated = client.getQueryState(queryKey)?.isInvalidated
    stop()
    client.clear()
    return invalidated
  }

  it('discards both pre-revocation snapshots and reads once when access returns', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const queryKey = [scope, 'thread', threadId]
    const reads: { signal: AbortSignal; resolve: (data: Detail) => void; reject: (error: Error) => void }[] =
      []
    const observer = new QueryObserver(client, {
      queryKey,
      queryFn: ({ signal }) =>
        new Promise<Detail>((resolve, reject) => reads.push({ signal, resolve, reject })),
    })
    const seen: Detail[] = []
    const stop = observer.subscribe(({ data }) => {
      if (data) seen.push(data)
    })
    const change = [{ kind: 'issue_document', id: issueId }]
    client.setQueryData([scope, 'directory', undefined], { pages: [{ items: [detail.thread] }] })
    await refreshWorkspaceQueries(client, 'other', workspace, change)
    await refreshWorkspaceQueries(client, scope, workspace, [
      { kind: 'issue_document', id: otherIssueId },
      { kind: 'device_list', id: threadId },
      { kind: 'thread', id: otherThreadId },
      { kind: 'issue_list', id: workspace },
    ])
    expect(reads).toHaveLength(1)
    const opened = refreshWorkspaceQueries(client, scope, workspace, [])
    const revoked = refreshWorkspaceQueries(client, scope, workspace, change)
    expect(reads.map((r) => r.signal.aborted)).toEqual([true, true, false])
    reads[2].reject(new Error('runNotFound'))
    reads[0].resolve(detail)
    reads[1].resolve(detail)
    await Promise.all([opened, revoked])
    expect(seen).toEqual([])
    const restored = refreshWorkspaceQueries(client, scope, workspace, change)
    expect(reads).toHaveLength(4)
    reads[3].resolve(detail)
    await restored
    expect(seen).toEqual([detail])
    observer.setOptions({ queryKey, enabled: false })
    await refreshWorkspaceQueries(client, scope, workspace, change)
    expect(client.getQueryData(queryKey)).toBeUndefined()
    expect(reads).toHaveLength(4)
    stop()
    client.clear()
  })

  it('refreshes scoped directories only for a known issue document', () => {
    const event = { kind: 'issue_document', id: issueId }
    expect(check([scope, 'directory'], [event])).toBe(true)
    expect(check([scope, 'directory'], [{ ...event, id: otherIssueId }])).toBe(false)
    expect(check(['other', 'directory'], [event])).toBe(false)
  })

  it.each(['factoryQuestions', 'factoryApproval', 'factoryFlow', 'factoryActivity'])(
    'never publishes a superseded first %s response',
    async (key) => {
      const client = new QueryClient()
      const reads: ((value: string) => void)[] = []
      const seen: string[] = []
      const stop = new QueryObserver(client, {
        queryKey: [scope, key, 'task'],
        queryFn: () => new Promise<string>((resolve) => reads.push(resolve)),
      }).subscribe(({ data }) => {
        if (data) seen.push(data)
      })
      const refresh = refreshWorkspaceQueries(client, scope, workspace, [
        { kind: 'factory_task', id: 'task' },
      ])
      expect(reads).toHaveLength(2)
      reads[1]('B')
      await refresh
      reads[0]('A')
      await Promise.resolve()
      expect(seen).toEqual(['B'])
      stop()
      client.clear()
    },
  )

  it('reauthorizes only task citations held in the current workspace', () => {
    const chat = [scope, 'chat', 'bot']
    for (const kind of ['issue_document', 'issue_members', 'issue_relations']) {
      expect(check(chat, [{ kind, id: issueId }])).toBe(true)
      expect(check(chat, [{ kind, id: otherIssueId }])).toBe(false)
      expect(check(chat, [{ kind, id: runId }])).toBe(false)
      expect(check(['other', 'chat', 'bot'], [{ kind, id: issueId }])).toBe(false)
    }
  })

  it('refreshes only chats holding the changed artifact in the active scope', () => {
    const chat = [scope, 'chat', 'bot']
    const event = { kind: 'artifact', id: 'card' }
    expect(check(chat, [event])).toBe(true)
    expect(check(['other', 'chat', 'bot'], [event])).toBe(false)
    expect(check(chat, [{ ...event, id: 'unrelated' }])).toBe(false)
    expect(check(chat, [{ ...event, id: 'constructor' }])).toBe(false)
  })

  it('requires every cached task page to cover every home and selected-workspace list event', () => {
    const query = [scope, 'tasks', 'list', 'bot']
    const events = [workspace, 'home'].map((id) => ({ kind: 'issue_list', id, rev: 2 }))
    const page = {
      workspaceId: workspace,
      reset: false,
      live: { revisions: { 'issue_list:ws-1': 2, 'issue_list:home': 3 } },
    }
    const list = { pages: [page, page], pageParams: [null, 'next'] }
    expect(check(query, events, list)).toBe(false)
    for (const partial of [
      { ...list, pages: [page] },
      { ...list, pages: [page, { ...page, reset: true }] },
      { ...list, pages: [page, { ...page, live: undefined }] },
      { ...list, pages: [{ ...page, workspaceId: 'other' }, page] },
      { ...list, pages: [{ ...page, live: { revisions: { 'issue_list:ws-1': 2 } } }, page] },
    ])
      expect(check(query, events, partial)).toBe(true)
    expect(check(query, events)).toBe(true)
    expect(check(query, [], list)).toBe(true)
    expect(check(query, [{ kind: 'issue_list', id: workspace }], list)).toBe(true)
    expect(check(query, [...events, { kind: 'workspace_settings', id: workspace }], list)).toBe(true)
    expect(check([scope, 'tasks', issueId], events, list)).toBe(true)
    expect(check(query, [{ kind: 'factory_task', id: issueId }], list)).toBe(true)
    expect(check([scope, 'states'], events, list)).toBe(true)
  })

  it('rejects queries belonging to a different workspace scope', () => {
    expect(check(['mikka:user-1:ws-other', 'environmentSnapshot', ENV_PROD.id, 'claude'], [])).toBe(false)
  })

  it('invalidates environmentSnapshot (both Claude and Codex) and environmentInstructions on matching live events', () => {
    for (const templateKind of ['claude', 'codex'] as const) {
      expect(
        check(
          [scope, 'environmentSnapshot', ENV_PROD.id, templateKind],
          [{ kind: 'workspace_settings', id: workspace }],
        ),
      ).toBe(true)
      expect(
        check(
          [scope, 'environmentSnapshot', ENV_PROD.id, templateKind],
          [{ kind: 'computer_state', id: runId }],
        ),
      ).toBe(true)
      expect(
        check([scope, 'environmentSnapshot', ENV_PROD.id, templateKind], [{ kind: 'bot_chat', id: runId }]),
      ).toBe(false)
    }

    expect(
      check([scope, 'environmentInstructions', ENV_PROD.id], [{ kind: 'workspace_settings', id: workspace }]),
    ).toBe(true)
    expect(
      check([scope, 'environmentInstructions', ENV_PROD.id], [{ kind: 'computer_state', id: runId }]),
    ).toBe(false)
  })

  it('invalidates threadChanges, threadGitStatus, and threadMachineDetail for matching thread/run/PR events', () => {
    for (const key of ['threadChanges', 'threadGitStatus'] as const) {
      expect(check([scope, key, threadId], [{ kind: 'thread', id: threadId }])).toBe(true)
      expect(check([scope, key, threadId], [{ kind: 'run', id: runId }])).toBe(true)
      expect(check([scope, key, threadId], [{ kind: 'pull_request_status', id: issueId }])).toBe(true)
      expect(check([scope, key, threadId], [{ kind: 'thread', id: otherThreadId }])).toBe(false)
      expect(check([scope, key, threadId], [{ kind: 'schedule_list', id: workspace }])).toBe(false)
    }
    expect(check([scope, 'threadMachineDetail', runId], [{ kind: 'run', id: runId }])).toBe(true)
    expect(check([scope, 'threadMachineDetail', runId], [{ kind: 'thread', id: threadId }])).toBe(true)
    expect(check([scope, 'threadMachineDetail', runId], [{ kind: 'pull_request_status', id: issueId }])).toBe(
      false,
    )
  })

  it('uses real Mikka LIVE_KINDS (not nonexistent issue kind) for tasks, taskPresentation, thread, and issueThreads', () => {
    expect(check([scope, 'tasks', issueId], [{ kind: 'issue_document', id: issueId }])).toBe(true)
    expect(check([scope, 'tasks', issueId], [{ kind: 'issue_members', id: issueId }])).toBe(true)
    expect(check([scope, 'tasks', issueId], [{ kind: 'issue_relations', id: issueId }])).toBe(true)
    expect(check([scope, 'tasks', issueId], [{ kind: 'issue', id: issueId }])).toBe(false)
    expect(check([scope, 'taskPresentation', issueId], [{ kind: 'issue_document', id: issueId }])).toBe(true)
    expect(check([scope, 'taskPresentation', issueId], [{ kind: 'issue', id: issueId }])).toBe(false)
    expect(check([scope, 'thread', threadId], [{ kind: 'issue_threads', id: issueId }])).toBe(true)
    expect(check([scope, 'thread', threadId], [{ kind: 'factory_issue', id: issueId }])).toBe(true)
    expect(check([scope, 'thread', threadId], [{ kind: 'factory_issue', id: otherIssueId }])).toBe(false)
    expect(check([scope, 'pulls', threadId], [{ kind: 'factory_issue', id: issueId }])).toBe(false)
    expect(check([scope, 'thread', threadId], [{ kind: 'issue', id: issueId }])).toBe(false)
    expect(check([scope, 'issueThreads', issueId], [{ kind: 'issue_threads', id: issueId }])).toBe(true)
    expect(check([scope, 'issueThreads', issueId], [{ kind: 'issue_threads', id: otherIssueId }])).toBe(false)
    expect(check([scope, 'issueThreads', issueId], [{ kind: 'run', id: runId }])).toBe(true)
    expect(check([scope, 'issueThreads', issueId], [{ kind: 'bot_chat', id: runId }])).toBe(false)
  })

  it('invalidates automationDetail and automationHistory on matching schedule/run events', () => {
    expect(check([scope, 'automationDetail', scheduleId], [{ kind: 'schedule_list', id: workspace }])).toBe(
      true,
    )
    expect(check([scope, 'automationDetail', scheduleId], [{ kind: 'task_run_list', id: workspace }])).toBe(
      false,
    )
    expect(check([scope, 'automationHistory', scheduleId], [{ kind: 'schedule_list', id: workspace }])).toBe(
      true,
    )
    expect(check([scope, 'automationHistory', scheduleId], [{ kind: 'task_run_list', id: workspace }])).toBe(
      true,
    )
    expect(check([scope, 'automationHistory', scheduleId], [{ kind: 'device_list', id: workspace }])).toBe(
      false,
    )
  })
})
