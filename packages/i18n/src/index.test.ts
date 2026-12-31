import { expect, it } from 'vitest'
import { i18n, loadAutomationEditorI18n, systemLanguage } from './index'
import { automationEditor } from './automation-editor'
import * as resources from './resources'

it('resolves Simplified Chinese and falls back to English for unsupported languages', () => {
  for (const tag of ['zh', 'zh-CN', 'zh-SG', 'zh-Hans']) expect(systemLanguage(tag)).toBe('zh-CN')
  for (const tag of ['en-US', 'zh-Hant', 'zh-TW', 'fr']) expect(systemLanguage(tag)).toBe('en')
})

it('keeps source keys and translations in sync', () => {
  const placeholders = (value: string) => value.match(/{{[^}]+}}/g)?.sort()
  for (const group of [...Object.values(resources), automationEditor]) {
    for (const [source, translated] of Object.entries(group)) {
      expect(translated.trim()).not.toBe('')
      expect(placeholders(translated), source).toEqual(placeholders(source))
    }
  }
})

it('formats plurals and numbers and leaves React in charge of escaping user text', () => {
  const linked = (count: number, lng: string) =>
    i18n.t('{{count, number}} linked accounts', { ns: 'personal', count, lng })
  expect(linked(1, 'en')).toBe('1 linked account')
  expect(linked(2400, 'en')).toBe('2,400 linked accounts')
  expect(linked(2, 'zh-CN')).toBe('已关联 2 个账号')
  expect(linked(2, 'fr')).toBe('2 linked accounts')
  const server = '<A & B>'
  expect(
    i18n.t('You will sign out of all {{count, number}} accounts on {{server}}.', {
      ns: 'auth',
      server,
      count: 2,
      lng: 'zh-CN',
    }),
  ).toBe('将退出 <A & B> 上的全部 2 个账号。')
  expect(i18n.t('{{count, number}} linked repos', { ns: 'planning', count: 1, lng: 'en' })).toBe(
    '1 linked repo',
  )
  expect(i18n.t('{{count, number}} files', { ns: 'inspector', count: 1, lng: 'en' })).toBe('1 file')
  expect(i18n.t('{{count, number}} repositories', { ns: 'settings', count: 1, lng: 'en' })).toBe(
    '1 repository',
  )
})

it('merges lazy automation-editor translations into zh-CN planning namespace', async () => {
  await loadAutomationEditorI18n()
  expect(i18n.t('Create automation', { ns: 'planning', lng: 'zh-CN' })).toBe('创建自动化')
  expect(i18n.t('History', { ns: 'planning', lng: 'zh-CN' })).toBe('运行历史')
  expect(i18n.t('{{count, number}} requests', { ns: 'planning', count: 1, lng: 'en' })).toBe('1 request')
})
