import { i18n } from '@mikka/i18n'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, describeError, loadComposerApi, personMessageFiles } from './index'
import { composerApi, supportedChatFile } from './composer-api'
import { chatFileReference, formatTextWithMentions, withChatFiles } from './composer-shared'
import { queueChangeResult } from './thread'
import { foreman } from './thread-foreman'

const WORKSPACE_ID = '11111111-1111-4111-8111-111111111111'
const BOT_ID = '22222222-2222-4222-8222-222222222222'
const RUN_ID = '33333333-3333-4333-8333-333333333333'
const FILE_ID = '44444444-4444-4444-8444-444444444444'
const TASK_ID = '55555555-5555-4555-8555-555555555555'
const SIDE_ID = '66666666-6666-4666-8666-666666666666'

function jsonResponse(body: unknown, status = 200, requestId = 'req_test') {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'x-request-id': requestId },
  })
}

beforeEach(async () => {
  await i18n.changeLanguage('en')
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('composerApi mentions, dictation, attachments, and thread commands', () => {
  it('exposes composerApi lazily via loadComposerApi and parses mention search results', async () => {
    const fetchMock = vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = String(input)
      expect(url).toContain('/mikka/api/mentions?')
      expect(url).toContain(`workspaceId=${WORKSPACE_ID}`)
      expect(url).toContain('type=file')
      expect(url).toContain('q=Composer')
      const headers = (init?.headers ?? {}) as Record<string, string>
      expect(headers['X-Mikka-Api-Version']).toBe('1')
      return jsonResponse({
        type: 'file',
        items: [{ type: 'file', id: FILE_ID, offset: 0, title: 'src/Composer.tsx', detail: '2 files' }],
      })
    })
    vi.stubGlobal('fetch', fetchMock)

    const loaded = await loadComposerApi()
    const result = await loaded.composerApi.searchMentions(WORKSPACE_ID, 'file', 'Composer')
    expect(result).toEqual({
      type: 'file',
      items: [{ type: 'file', id: FILE_ID, offset: 0, title: 'src/Composer.tsx', detail: '2 files' }],
    })
  })

  it('rejects malformed mention responses at the Zod boundary', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ type: 'file', items: [{ type: 'unknown', id: 'x' }] })),
    )
    await expect(composerApi.searchMentions(WORKSPACE_ID, 'file', 'x')).rejects.toThrow()
  })

  it('lists live workspace files, creates file mentions with AbortSignal, and submits steer file mentions', async () => {
    const target = { kind: 'live' as const, workspaceId: WORKSPACE_ID, runId: RUN_ID, repoId: TASK_ID }
    const seen: { url: string; body?: unknown; signal?: AbortSignal | null; idempotencyKey?: string }[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL, init?: RequestInit) => {
        const url = String(input)
        const headers = (init?.headers ?? {}) as Record<string, string>
        const body = init?.body ? JSON.parse(String(init.body)) : undefined
        seen.push({ url, body, signal: init?.signal, idempotencyKey: headers['Idempotency-Key'] })
        if (url.includes('/workspace/files?')) {
          return jsonResponse({
            ok: true,
            identity: { workspaceId: WORKSPACE_ID, runId: RUN_ID, repoId: TASK_ID },
            entries: [
              { kind: 'directory', path: 'src' },
              { kind: 'file', path: 'src/App.tsx' },
            ],
          })
        }
        if (body?.action === 'create') {
          return jsonResponse({
            ok: true,
            mention: {
              id: FILE_ID,
              runId: RUN_ID,
              repoId: TASK_ID,
              files: [{ path: 'src/App.tsx' }],
              omitted: 0,
            },
          })
        }
        return jsonResponse({ ok: true, runId: RUN_ID, continued: false, messageId: SIDE_ID })
      }),
    )

    const listAbort = new AbortController()
    expect(await composerApi.workspaceFiles(target, 'App', listAbort.signal)).toEqual(['src/App.tsx'])
    expect(seen[0].url).toContain(`runs/${RUN_ID}/workspace/files?`)
    expect(seen[0].url).toContain('kind=search')
    expect(seen[0].url).toContain('query=App')

    const createAbort = new AbortController()
    expect(await composerApi.createFileMention(target, 'src/App.tsx', createAbort.signal)).toBe(FILE_ID)
    expect(seen[1].body).toEqual({
      action: 'create',
      workspaceId: WORKSPACE_ID,
      repoId: TASK_ID,
      selection: { kind: 'file', path: 'src/App.tsx' },
    })
    expect(seen[1].signal).toBeDefined()

    expect(await composerApi.submitFileMentions(target, [FILE_ID], 'Check @src/App.tsx', BOT_ID)).toEqual({
      ok: true,
      runId: RUN_ID,
      continued: false,
      messageId: SIDE_ID,
    })
    expect(seen[2].body).toEqual({
      action: 'submit',
      delivery: 'steer',
      workspaceId: WORKSPACE_ID,
      repoId: TASK_ID,
      ids: [FILE_ID],
      text: 'Check @src/App.tsx',
      requestId: BOT_ID,
    })
    expect(seen[2].idempotencyKey).toBe(BOT_ID)
  })

  it('searches repository files for New chat and idle threads with Zod parsing, unavailableReason, error propagation, and AbortSignal', async () => {
    const repoA = 'v2/github.com/aspectly-labs/Mikka'
    const repoB = 'v2/github.com/aspectly-labs/Mikka-frontend'
    const seen: { url: string; signal?: AbortSignal | null }[] = []
    const fetchMock = vi
      .fn()
      .mockImplementationOnce(async (input: string | URL, init?: RequestInit) => {
        seen.push({ url: String(input), signal: init?.signal })
        return jsonResponse({
          items: [
            {
              type: 'repo_file',
              id: `${repoA}::README.md`,
              repositoryKey: repoA,
              repository: 'aspectly-labs/Mikka',
              path: 'README.md',
            },
            {
              type: 'repo_file',
              id: `${repoB}::README.md`,
              repositoryKey: repoB,
              repository: 'aspectly-labs/Mikka-frontend',
              path: 'README.md',
            },
          ],
        })
      })
      .mockImplementationOnce(async (input: string | URL, init?: RequestInit) => {
        seen.push({ url: String(input), signal: init?.signal })
        return jsonResponse({ items: [], unavailableReason: 'github_not_connected' })
      })
      .mockImplementationOnce(async () => jsonResponse({ items: [{ type: 'wrong', id: 'bad' }] }))
      .mockImplementationOnce(async () =>
        jsonResponse({ error: { code: 'unavailable', message: 'Upstream down' } }, 500, 'req_repo_500'),
      )
    vi.stubGlobal('fetch', fetchMock)

    const ac1 = new AbortController()
    const envRes = await composerApi.searchRepositoryFiles(
      {
        kind: 'repo',
        workspaceId: WORKSPACE_ID,
        environmentId: TASK_ID,
        repositoryKeys: [repoA, repoB],
        repositoryKey: repoA,
      },
      'README',
      ac1.signal,
    )
    expect(envRes.items).toHaveLength(2)
    const envParams = new URL(seen[0].url, 'http://localhost').searchParams
    expect(envParams.get('workspaceId')).toBe(WORKSPACE_ID)
    expect(envParams.get('type')).toBe('repo_file')
    expect(envParams.get('q')).toBe('README')
    expect(envParams.get('environmentId')).toBe(TASK_ID)
    expect(envParams.get('repositoryKeys')).toBe(`${repoA},${repoB}`)
    expect(envParams.get('repositoryKey')).toBe(repoA)
    expect(envParams.get('limit')).toBe('25')
    expect(envParams.get('threadId')).toBeNull()
    expect(seen[0].signal).toBeDefined()

    const ac2 = new AbortController()
    const threadRes = await composerApi.searchRepositoryFiles(
      {
        kind: 'repo',
        workspaceId: WORKSPACE_ID,
        threadId: RUN_ID,
        environmentId: TASK_ID,
        repositoryKeys: [repoA],
      },
      'pkg',
      ac2.signal,
    )
    expect(threadRes).toEqual({ items: [], unavailableReason: 'github_not_connected' })
    const threadParams = new URL(seen[1].url, 'http://localhost').searchParams
    expect(threadParams.get('threadId')).toBe(RUN_ID)
    expect(threadParams.get('environmentId')).toBeNull()
    expect(threadParams.get('repositoryKeys')).toBeNull()

    await expect(
      composerApi.searchRepositoryFiles({ kind: 'repo', workspaceId: WORKSPACE_ID }, 'bad', ac2.signal),
    ).rejects.toThrow()

    await expect(
      composerApi.searchRepositoryFiles({ kind: 'repo', workspaceId: WORKSPACE_ID }, 'err', ac2.signal),
    ).rejects.toMatchObject({ status: 500, requestId: 'req_repo_500' })
  })

  it('shows encoded filenames on sent messages without turning ordinary text into downloads', () => {
    const file = { id: FILE_ID, name: '测试 #1.csv' }
    expect(personMessageFiles(withChatFiles('Review', [file]))).toEqual({
      files: [{ name: file.name, href: `/mikka/api/chat/attachments/${FILE_ID}?download` }],
      text: 'Review',
    })
    for (const text of [
      'Example: ' + chatFileReference(file),
      `[mikka-file:${FILE_ID}:%ZZ]`,
      '[mikka-file:../bad:bad]',
    ]) {
      expect(personMessageFiles(text)).toEqual({ files: [], text })
    }
  })

  it('uploads buffered and multi-part chunked chat attachments and deletes drafts', async () => {
    const calls: { url: string; method?: string; contentType?: string }[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL, init?: RequestInit) => {
        const url = String(input)
        const headers = (init?.headers ?? {}) as Record<string, string>
        calls.push({ url, method: init?.method, contentType: headers['Content-Type'] })
        if (url.includes('transport=direct')) {
          return jsonResponse({ id: FILE_ID, chunkSize: 4 })
        }
        if (url.includes(`id=${FILE_ID}&part=`)) {
          return jsonResponse({ id: FILE_ID, received: 4 })
        }
        if (url.endsWith('/chat/attachments') && init?.method === 'POST') {
          return jsonResponse({
            id: FILE_ID,
            name: 'notes.txt',
            mediaType: 'text/plain',
            size: 10,
          })
        }
        if (url.endsWith(`/chat/attachments/${FILE_ID}`) && init?.method === 'DELETE') {
          return jsonResponse({ removed: true })
        }
        throw new Error('Unexpected fetch: ' + url)
      }),
    )

    const file = new File(['0123456789'], 'notes.txt', { type: 'text/plain' })
    const uploaded = await composerApi.uploadChatAttachment({ kind: 'bot', id: BOT_ID }, file, 'idem-1')
    expect(uploaded).toEqual({
      id: FILE_ID,
      name: 'notes.txt',
      mediaType: 'text/plain',
      size: 10,
    })
    expect(calls.map((c) => c.url)).toEqual([
      '/mikka/api/chat/attachments?transport=direct',
      `/mikka/api/chat/attachments?id=${FILE_ID}&part=0`,
      `/mikka/api/chat/attachments?id=${FILE_ID}&part=1`,
      `/mikka/api/chat/attachments?id=${FILE_ID}&part=2`,
      '/mikka/api/chat/attachments',
    ])
    expect(calls[1].contentType).toBe('application/octet-stream')

    const deleted = await composerApi.deleteChatAttachment(FILE_ID)
    expect(deleted).toEqual({ removed: true })
  })

  it('supports direct R2 presigned PUT with allowlisted headers and rejects unsafe or cross-scheme loopback URLs', async () => {
    const calls: {
      url: string
      method?: string
      credentials?: RequestCredentials
      headers?: Record<string, string>
    }[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL, init?: RequestInit) => {
        const url = String(input)
        calls.push({
          url,
          method: init?.method,
          credentials: init?.credentials,
          headers: init?.headers as Record<string, string> | undefined,
        })
        if (url.includes('transport=direct')) {
          return jsonResponse({
            id: FILE_ID,
            uploadUrl: 'https://r2.example.test/upload/123',
            headers: {
              'content-type': 'application/octet-stream',
              'content-md5': 'abc123',
              'x-amz-checksum-sha256': 'deadbeef',
              authorization: 'Bearer leak-me',
              cookie: 'session=secret',
              'x-mikka-token': 'secret',
            },
          })
        }
        if (url === 'https://r2.example.test/upload/123') {
          return new Response(null, { status: 200 })
        }
        return jsonResponse({ id: FILE_ID, name: 'shot.png', mediaType: 'image/png', size: 4 })
      }),
    )

    const file = new File([new Uint8Array([1, 2, 3, 4])], 'shot.png', { type: 'image/png' })
    const uploaded = await composerApi.uploadChatAttachment({ kind: 'thread', id: RUN_ID }, file, 'idem-2')
    expect(uploaded.id).toBe(FILE_ID)
    expect(calls[1]).toEqual({
      url: 'https://r2.example.test/upload/123',
      method: 'PUT',
      credentials: 'omit',
      headers: {
        'content-type': 'application/octet-stream',
        'content-md5': 'abc123',
        'x-amz-checksum-sha256': 'deadbeef',
      },
    })

    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse({
          id: FILE_ID,
          uploadUrl: 'http://evil.example.test/upload',
          headers: {},
        }),
      ),
    )
    await expect(
      composerApi.uploadChatAttachment({ kind: 'thread', id: RUN_ID }, file),
    ).rejects.toMatchObject({
      status: 502,
      code: 'invalid_upload_url',
    })

    expect(fetch).toHaveBeenLastCalledWith(
      `/mikka/api/chat/attachments/${FILE_ID}`,
      expect.objectContaining({ method: 'DELETE' }),
    )

    vi.stubGlobal('window', { location: { protocol: 'https:', hostname: 'app.mikka.dev' } })
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse({
          id: FILE_ID,
          uploadUrl: 'http://127.0.0.1:8787/upload',
          headers: {},
        }),
      ),
    )
    await expect(
      composerApi.uploadChatAttachment({ kind: 'thread', id: RUN_ID }, file),
    ).rejects.toMatchObject({
      status: 502,
      code: 'invalid_upload_url',
    })
  })

  it('transcribes dictation audio via /api/tasks/dictation and localizes audioKeyRequired errors', async () => {
    let seenContentType = ''
    let seenIdempotency = ''
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL, init?: RequestInit) => {
        expect(String(input)).toBe('/mikka/api/tasks/dictation')
        const headers = (init?.headers ?? {}) as Record<string, string>
        seenContentType = headers['Content-Type']
        seenIdempotency = headers['Idempotency-Key']
        expect(headers['X-Mikka-Api-Version']).toBe('1')
        return jsonResponse({ text: 'Ship the composer upgrade' })
      }),
    )

    const audio = new Blob([new Uint8Array([1, 2, 3])], { type: 'audio/webm;codecs=opus' })
    const result = await composerApi.transcribeDictation(audio, 'dict-key-1')
    expect(result).toEqual({ text: 'Ship the composer upgrade' })
    expect(seenContentType).toBe('audio/webm')
    expect(seenIdempotency).toBe('dict-key-1')

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ error: 'audioKeyRequired' }, 409, 'req_dict_409')),
    )
    const err = await composerApi.transcribeDictation(audio).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect((err as ApiError).status).toBe(409)
    expect((err as ApiError).requestId).toBe('req_dict_409')
    expect(describeError(err)).toBe('Add an OpenAI API key in Model settings to use voice dictation.')
  })

  it('calls agents.getThreadCommands, agents.compactThread, and agents.btwIssueThreadMessage RPCs', async () => {
    const rpcActions: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_input: string | URL, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body)) as { action: string; args: unknown[] }
        rpcActions.push(body.action)
        if (body.action === 'agents.getThreadCommands') {
          return jsonResponse({
            version: 1,
            ok: true,
            result: {
              harness: 'claude_code',
              commands: [{ name: 'compact', description: 'Compact', _meta: { source: 'claude-code' } }],
              discovering: false,
            },
          })
        }
        if (body.action === 'agents.compactThread') {
          return jsonResponse({
            version: 1,
            ok: true,
            result: { requested: true, runId: RUN_ID, continued: true },
          })
        }
        return jsonResponse({
          version: 1,
          ok: true,
          result: { stored: true, sideThreadId: SIDE_ID },
        })
      }),
    )

    const cmds = await composerApi.threadCommands(TASK_ID, RUN_ID)
    expect(cmds.commands).toHaveLength(1)
    const compacted = await composerApi.compactThread(TASK_ID, RUN_ID, 'keep diff summary')
    expect(compacted).toEqual({ requested: true, runId: RUN_ID, continued: true })
    const side = await composerApi.btwThreadMessage(TASK_ID, RUN_ID, 'Which branch is checked out?')
    expect(side).toEqual({ stored: true, sideThreadId: SIDE_ID })
    expect(rpcActions).toEqual([
      'agents.getThreadCommands',
      'agents.compactThread',
      'agents.btwIssueThreadMessage',
    ])
  })

  it('formats chat file markers, validates filenames, parses queue edit results, and expands structured mentions', () => {
    const ref = chatFileReference({ id: FILE_ID, name: 'design spec.pdf' })
    expect(ref).toBe(`[mikka-file:${FILE_ID}:design%20spec.pdf]`)
    expect(withChatFiles('Please review', [{ id: FILE_ID, name: 'design spec.pdf' }])).toBe(
      `[mikka-file:${FILE_ID}:design%20spec.pdf]\n\nPlease review`,
    )
    expect(supportedChatFile('report.pdf')).toBe(true)
    expect(supportedChatFile('../secret')).toBe(false)
    expect(supportedChatFile('')).toBe(false)

    expect(queueChangeResult.parse({ status: 'edited' })).toEqual({ status: 'edited' })
    expect(queueChangeResult.parse({ status: 'invalid' })).toEqual({ status: 'invalid' })

    expect(
      formatTextWithMentions('@Eve', [{ kind: 'bot', id: BOT_ID, label: 'Eve', start: 0, end: 4 }]),
    ).toBe(`[[bot:${BOT_ID}]]`)
    const text = 'Check @ENG-42 and @Fix auth with @src/App.tsx and @PR #9'
    const formatted = formatTextWithMentions(text, [
      { kind: 'task', id: TASK_ID, label: 'ENG-42', start: 6, end: 13 },
      { kind: 'thread', id: RUN_ID, label: 'Fix auth', start: 18, end: 27 },
      { kind: 'file', id: 'src/App.tsx', label: 'src/App.tsx', start: 33, end: 45 },
      { kind: 'pr', id: 'https://github.com/org/repo/pull/9', label: 'PR #9', start: 50, end: 56 },
    ])
    expect(formatted).toBe(
      `Check [[issue:${TASK_ID}]] and [[run:${RUN_ID}]] with @src/App.tsx and https://github.com/org/repo/pull/9`,
    )
  })

  it('parses pinned repositoryKeys and normalizes repositories on foreman thread detail', () => {
    const repoA = 'v2/github.com/aspectly-labs/Mikka'
    const repoB = 'v2/github.com/aspectly-labs/Mikka-frontend'
    const base = { turnId: null, target: 'foreman' as const, model: null, turns: [] }
    expect(foreman.parse({ ...base, repositoryKeys: [repoA, repoB] }).repositoryKeys).toEqual([repoA, repoB])
    expect(
      foreman.parse({
        ...base,
        repositories: [
          { key: repoA, baseBranch: 'main' },
          { key: repoB, baseBranch: null },
        ],
      }).repositoryKeys,
    ).toEqual([repoA, repoB])
    expect(() => foreman.parse({ ...base, repositoryKeys: ['   '] })).toThrow()
  })
})
