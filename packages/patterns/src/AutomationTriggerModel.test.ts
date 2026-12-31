import { i18n } from '@mikka/i18n'
import { beforeAll, describe, expect, it } from 'vitest'
import type { Schedule } from '@mikka/client'
import {
  applyTriggerDraft,
  buildNewAutomationDefinition,
  createDefaultAdvancedDraft,
  createDefaultTriggerDraft,
  createEventDraft,
  definitionToAdvancedDraft,
  definitionToTriggerDraft,
  extractTriggerConfigFields,
  formatGithubRepository,
  humanizeSlug,
  isAdvancedDraftValid,
  isTriggerDraftDirty,
  isTriggerDraftValid,
  resolveIntervalStart,
  serializeAutomationDefinition,
  toGithubRepositoryKey,
} from './AutomationTriggerModel'
import { templateDraftPreset, type AutomationTemplateId } from './AutomationTemplates'
import { formatAutomationTrigger } from './AutomationsTable'

const BOT_ID = '00000000-0000-4000-8000-000000000003'
const ENV_ID = '00000000-0000-4000-8000-000000000090'
const THREAD_ID = '00000000-0000-4000-8000-000000000004'

function baseDef(overrides: Partial<Schedule['definition']> = {}): Schedule['definition'] {
  return {
    title: 'Nightly check',
    timezone: 'UTC',
    description: 'Keep unrelated fields',
    timing: { kind: 'daily', time: '09:00', fold: 'later', gap: 'skip' },
    task: { kind: 'dispatch_task', botId: BOT_ID, prompt: 'Run checks' },
    environmentId: ENV_ID,
    singleThreadId: THREAD_ID,
    eachRun: 'existing_thread',
    maxConcurrent: 2,
    maxRunsPerDay: 20,
    misfire: 'skip',
    maxLatenessMinutes: 60,
    notify: { slack: { channel: 'C12345', locale: 'en', quiet: true } },
    ...overrides,
  }
}

beforeAll(async () => {
  await i18n.changeLanguage('en')
})

describe('AutomationTriggerModel strict serialization, round-trip, and validation', () => {
  it('round-trips daily, interval, cron, once, webhook, and all four event sources without dropping valid fields', () => {
    const original = baseDef({
      eachRun: 'new_task',
      singleThreadId: undefined,
      webhook: { batchMinutes: 10, runWhen: 'Payload contains alert' },
      events: [
        {
          source: 'github',
          event: 'pull_request_opened',
          repositories: ['v2/github.com/aspectly-labs/mikka-frontend'],
          branches: ['main', 'release/*'],
          labels: ['urgent'],
          pullAuthors: ['alice'],
          runWhen: 'Touches auth',
        },
        {
          source: 'linear',
          event: 'issue_label_added',
          teams: ['team-1'],
          labels: ['bug'],
          runWhen: 'Priority is urgent',
        },
        {
          source: 'slack',
          event: 'reaction_added',
          channels: ['C12345'],
          authors: ['U999'],
          reactions: ['fire'],
          runWhen: 'Contains link',
        },
        {
          source: 'composio',
          toolkit: 'gmail',
          trigger: 'GMAIL_NEW_GMAIL_MESSAGE',
          accountId: 'acc_1',
          config: { label: 'INBOX', includeSpam: false },
          runWhen: 'Invoice attached',
        },
      ],
    })
    const draft = definitionToTriggerDraft(original)
    expect(isTriggerDraftDirty(original, draft)).toBe(false)
    expect(isTriggerDraftValid(draft)).toBe(true)

    const applied = applyTriggerDraft(original, draft)
    expect(applied).toEqual(original)
    expect(applied.notify).toEqual(original.notify)
    expect(applied.maxConcurrent).toBe(2)
    expect(applied.maxRunsPerDay).toBe(20)
    expect(applied.description).toBe('Keep unrelated fields')
  })

  it('strips legacy unsupported keys (model, machineSize, runs, task.agent) to satisfy backend .strict() schema', () => {
    const legacy = {
      ...baseDef({ eachRun: 'same_task', singleThreadId: undefined, maxConcurrent: 3 }),
      model: { id: 'claude-opus-4-6', effort: 'high' },
      machineSize: 'large',
      runs: { pin: true },
      task: {
        kind: 'dispatch_task',
        botId: BOT_ID,
        prompt: 'Legacy prompt',
        agent: 'codex',
        destination: { kind: 'cloud' },
      },
    } as unknown as Schedule['definition']

    const serialized = serializeAutomationDefinition({
      base: legacy,
      title: 'Updated title',
      description: 'Updated description',
      prompt: 'Updated prompt',
      timezone: 'UTC',
      environmentId: ENV_ID,
      triggers: {
        ...definitionToTriggerDraft(legacy),
        events: [
          {
            ...createEventDraft('github'),
            event: 'issue_opened',
            repositories: ['v2/github.com/aspectly-labs/mikka'],
            pullAuthors: 'should-be-stripped',
          },
        ],
      },
      advanced: definitionToAdvancedDraft(legacy),
      locale: 'en',
    })

    expect('model' in serialized).toBe(false)
    expect('machineSize' in serialized).toBe(false)
    expect('runs' in serialized).toBe(false)
    expect(serialized.task).toEqual({ kind: 'dispatch_task', botId: BOT_ID, prompt: 'Updated prompt' })
    // Event triggers lock eachRun to new_task and strip pullAuthors for non-PR events
    expect(serialized.eachRun).toBe('new_task')
    expect(serialized.events?.[0]).toEqual({
      source: 'github',
      event: 'issue_opened',
      repositories: ['v2/github.com/aspectly-labs/mikka'],
    })

    // same_task without external triggers drops maxConcurrent > 1
    const sameTaskOut = serializeAutomationDefinition({
      base: legacy,
      title: 'Same thread',
      description: '',
      prompt: 'Reuse thread',
      timezone: 'UTC',
      triggers: createDefaultTriggerDraft(),
      advanced: { ...createDefaultAdvancedDraft(), eachRun: 'same_task', maxConcurrent: '3' },
      locale: 'en',
    })
    expect(sameTaskOut.eachRun).toBe('same_task')
    expect('maxConcurrent' in sameTaskOut).toBe(false)
  })

  it('preserves interval start and once ISO timestamp when untouched and updates cleanly when changed', () => {
    const intervalDef = baseDef({
      timing: { kind: 'interval', start: '2026-12-20T08:00:00.000Z', minutes: 30 },
    })
    const intervalDraft = definitionToTriggerDraft(intervalDef)
    expect(isTriggerDraftDirty(intervalDef, intervalDraft)).toBe(false)
    expect(applyTriggerDraft(intervalDef, intervalDraft).timing).toEqual(intervalDef.timing)
    const updatedInterval = applyTriggerDraft(intervalDef, { ...intervalDraft, minutes: '15' })
    expect(updatedInterval.timing).toEqual({
      kind: 'interval',
      start: '2026-12-20T08:00:00.000Z',
      minutes: 15,
    })

    const cronDef = baseDef({ timing: { kind: 'cron', expression: '0 9 * * 1-5' } })
    const cronDraft = definitionToTriggerDraft(cronDef)
    expect(isTriggerDraftDirty(cronDef, cronDraft)).toBe(false)
    expect(applyTriggerDraft(cronDef, { ...cronDraft, expression: '*/15 * * * *' }).timing).toEqual({
      kind: 'cron',
      expression: '*/15 * * * *',
    })

    const onceDef = baseDef({ timing: { kind: 'once', at: '2026-12-31T18:30:00.000Z' } })
    const onceDraft = definitionToTriggerDraft(onceDef)
    expect(isTriggerDraftDirty(onceDef, onceDraft)).toBe(false)
    expect(applyTriggerDraft(onceDef, onceDraft).timing).toEqual(onceDef.timing)
  })

  it('normalizes existing_thread to new_task when enabling webhook or event triggers and strips empty fields', () => {
    const def = baseDef()
    const draft = definitionToTriggerDraft(def)
    const withWebhook = applyTriggerDraft(def, {
      ...draft,
      webhook: { enabled: true, batchMinutes: '0', runWhen: '   ' },
    })
    expect(withWebhook.webhook).toEqual({ batchMinutes: 0 })
    expect('runWhen' in (withWebhook.webhook ?? {})).toBe(false)
    expect(withWebhook.eachRun).toBe('new_task')
    expect(withWebhook.singleThreadId).toBeUndefined()
    expect(withWebhook.notify).toEqual(def.notify)
  })

  it('builds exact default manual definition and validates timing, webhook, event, and advanced constraints', () => {
    const defaultDef = buildNewAutomationDefinition({
      title: '  Nightly docs  ',
      prompt: '  Review changelog  ',
      botId: BOT_ID,
      environmentId: ENV_ID,
      timezone: 'UTC',
      triggers: createDefaultTriggerDraft(),
    })
    expect(defaultDef).toEqual({
      title: 'Nightly docs',
      timezone: 'UTC',
      timing: { kind: 'manual' },
      task: { kind: 'dispatch_task', botId: BOT_ID, prompt: 'Review changelog' },
      environmentId: ENV_ID,
      eachRun: 'new_task',
      misfire: 'skip',
      maxLatenessMinutes: 60,
    })

    const base = createDefaultTriggerDraft()
    expect(isTriggerDraftValid(base)).toBe(true)
    expect(isTriggerDraftValid({ ...base, timingKind: 'daily', time: '25:00' })).toBe(false)
    expect(isTriggerDraftValid({ ...base, timingKind: 'interval', minutes: '0' })).toBe(false)
    expect(isTriggerDraftValid({ ...base, timingKind: 'cron', expression: '0 9 *' })).toBe(false)
    expect(isTriggerDraftValid({ ...base, timingKind: 'once', at: '' })).toBe(false)
    expect(
      isTriggerDraftValid({ ...base, webhook: { enabled: true, batchMinutes: '61', runWhen: '' } }),
    ).toBe(false)
    expect(isTriggerDraftValid({ ...base, events: [createEventDraft('github')] })).toBe(false)
    expect(
      isTriggerDraftValid({
        ...base,
        events: [{ ...createEventDraft('github'), repositories: ['v2/github.com/org/repo'] }],
      }),
    ).toBe(true)
    // pullAuthors strips leading @ and rejects invalid GitHub logins on PR events
    expect(
      isTriggerDraftValid({
        ...base,
        events: [
          {
            ...createEventDraft('github'),
            event: 'pull_request_opened',
            repositories: ['v2/github.com/org/repo'],
            pullAuthors: '@alice, bob-1',
          },
        ],
      }),
    ).toBe(true)
    expect(
      isTriggerDraftValid({
        ...base,
        events: [
          {
            ...createEventDraft('github'),
            event: 'pull_request_opened',
            repositories: ['v2/github.com/org/repo'],
            pullAuthors: 'not a valid login!',
          },
        ],
      }),
    ).toBe(false)
    const serializedAuthors = applyTriggerDraft(baseDef({ events: undefined }), {
      ...base,
      events: [
        {
          ...createEventDraft('github'),
          event: 'pull_request_opened',
          repositories: ['v2/github.com/org/repo'],
          pullAuthors: '@alice, @bob',
        },
      ],
    })
    expect(serializedAuthors.events?.[0]).toMatchObject({ pullAuthors: ['alice', 'bob'] })

    // Switching from daily to interval produces a stable future start ISO (never <= now)
    const beforeMs = Date.now()
    const switchedInterval = applyTriggerDraft(baseDef({ timing: { kind: 'daily', time: '09:00' } }), {
      ...base,
      timingKind: 'interval',
      minutes: '15',
      intervalStart: '2027-01-01T00:15:00.000Z',
    })
    expect(switchedInterval.timing).toEqual({
      kind: 'interval',
      start: '2027-01-01T00:15:00.000Z',
      minutes: 15,
    })
    const autoFuture = applyTriggerDraft(baseDef({ timing: { kind: 'manual' } }), {
      ...base,
      timingKind: 'interval',
      minutes: '15',
      intervalStart: '',
    })
    expect(Date.parse(String(autoFuture.timing.start))).toBeGreaterThan(beforeMs)

    // resolveIntervalStart preserves persisted anchor, refreshes expired starts, and updates edited new starts
    const nowMs = Date.parse('2026-12-31T12:00:00.000Z')
    const persisted = '2026-12-01T00:00:00.000Z'
    expect(resolveIntervalStart(persisted, 30, persisted, true, nowMs)).toBe(persisted)
    expect(resolveIntervalStart(persisted, 30, persisted, false, nowMs)).toBe(persisted)
    expect(resolveIntervalStart('2026-12-31T11:55:00.000Z', 15, undefined, false, nowMs)).toBe(
      '2026-12-31T12:15:00.000Z',
    )
    expect(resolveIntervalStart('2026-12-31T12:30:00.000Z', 15, undefined, false, nowMs)).toBe(
      '2026-12-31T12:30:00.000Z',
    )
    expect(resolveIntervalStart('2026-12-31T12:30:00.000Z', 15, undefined, true, nowMs)).toBe(
      '2026-12-31T12:15:00.000Z',
    )

    // Required Composio config fields (including non-empty arrays and stripped nulls)
    expect(
      isTriggerDraftValid(
        {
          ...base,
          events: [{ ...createEventDraft('composio'), toolkit: 'gmail', trigger: 'GMAIL_NEW' }],
        },
        new Map([['GMAIL_NEW', ['label']]]),
      ),
    ).toBe(false)
    expect(
      isTriggerDraftValid(
        {
          ...base,
          events: [
            {
              ...createEventDraft('composio'),
              toolkit: 'gmail',
              trigger: 'GMAIL_NEW',
              config: { labels: [] },
            },
          ],
        },
        new Map([['GMAIL_NEW', ['labels']]]),
      ),
    ).toBe(false)
    const composioClean = applyTriggerDraft(baseDef({ events: undefined }), {
      ...base,
      events: [
        {
          ...createEventDraft('composio'),
          toolkit: 'gmail',
          trigger: 'GMAIL_NEW',
          config: { label: 'INBOX', empty: null, tags: ['a'], emptyList: [] },
        },
      ],
    })
    expect(composioClean.events?.[0]?.config).toEqual({ label: 'INBOX', tags: ['a'] })

    const adv = createDefaultAdvancedDraft()
    expect(isAdvancedDraftValid(adv)).toBe(true)
    expect(isAdvancedDraftValid({ ...adv, maxConcurrent: '5', maxRunsPerDay: '500' })).toBe(true)
    expect(isAdvancedDraftValid({ ...adv, maxConcurrent: '6' })).toBe(false)
    expect(isAdvancedDraftValid({ ...adv, maxConcurrent: '6' }, true)).toBe(true)
    expect(isAdvancedDraftValid({ ...adv, maxRunsPerDay: '501' })).toBe(false)
    expect(isAdvancedDraftValid({ ...adv, maxConcurrent: '0' })).toBe(false)
  })

  it('extracts schema-driven config fields, normalizes repo keys, formats triggers, and builds template presets', () => {
    expect(toGithubRepositoryKey('Aspectly-Labs/Mikka-Frontend')).toBe(
      'v2/github.com/aspectly-labs/mikka-frontend',
    )
    expect(formatGithubRepository('v2/github.com/aspectly-labs/mikka-frontend')).toBe(
      'aspectly-labs/mikka-frontend',
    )
    expect(humanizeSlug('GMAIL_NEW_GMAIL_MESSAGE', 'gmail')).toBe('New message')

    expect(
      extractTriggerConfigFields({
        type: 'object',
        required: ['label'],
        properties: {
          label: { type: 'string', title: 'Label' },
          limit: { type: 'integer' },
          include_spam: { type: 'boolean' },
          mode: { type: 'string', enum: ['fast', 'full'] },
          tags: { type: 'array', items: { type: 'string' } },
        },
      }),
    ).toEqual([
      { key: 'label', label: 'Label', kind: 'string', required: true },
      { key: 'limit', label: 'Limit', kind: 'number', required: false },
      { key: 'include_spam', label: 'Include spam', kind: 'boolean', required: false },
      { key: 'mode', label: 'Mode', kind: 'enum', options: ['fast', 'full'], required: false },
      { key: 'tags', label: 'Tags', kind: 'array', required: false },
    ])

    expect(
      formatAutomationTrigger({
        ...baseDef(),
        timing: { kind: 'daily', time: '09:00', fold: 'earlier', gap: 'skip' },
        webhook: { batchMinutes: 5 },
      }),
    ).toBe('Daily 09:00 + Webhook')
    expect(
      formatAutomationTrigger({
        ...baseDef(),
        timing: { kind: 'manual' },
        events: [{ source: 'composio', toolkit: 'gmail', trigger: 'GMAIL_NEW_GMAIL_MESSAGE' }],
      }),
    ).toBe('Gmail: New message')

    const templateIds: AutomationTemplateId[] = [
      'pr_review',
      'ci_fixer',
      'linear_to_pr',
      'slack_triage',
      'webhook_triage',
      'daily_digest',
    ]
    for (const id of templateIds) {
      const enPreset = templateDraftPreset(id, 'en')
      const zhPreset = templateDraftPreset(id, 'zh-CN')
      expect(enPreset.title.length).toBeGreaterThan(0)
      expect(enPreset.prompt.length).toBeGreaterThan(0)
      expect(zhPreset.title.length).toBeGreaterThan(0)
      expect(zhPreset.prompt).not.toContain('会话')
    }
    expect(templateDraftPreset('webhook_triage', 'en').triggers.webhook).toEqual({
      enabled: true,
      batchMinutes: '5',
      runWhen: '',
    })
    expect(templateDraftPreset('daily_digest', 'en').triggers.timingKind).toBe('daily')
  })
})
