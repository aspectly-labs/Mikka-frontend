import { createInstance } from 'i18next'
import * as resources from './resources'
import type { automationEditor } from './automation-editor'

declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: 'common'
    keySeparator: false
    nsSeparator: false
    strictKeyChecks: true
    resources: Omit<typeof resources, 'planning'> & {
      planning: (typeof resources)['planning'] & typeof automationEditor
    }
  }
}

// English source strings are the keys. Only inflected forms need English overrides.
export const i18n = createInstance()
void i18n.init({
  lng: 'en',
  fallbackLng: 'en',
  supportedLngs: ['en', 'zh-CN'],
  load: 'currentOnly',
  ns: Object.keys(resources),
  defaultNS: 'common',
  keySeparator: false,
  nsSeparator: false,
  interpolation: { escapeValue: false },
  resources: {
    en: {
      factory: {
        '{{count, number}} tool calls_one': '{{count, number}} tool call',
        '{{count, number}} files_one': '{{count, number}} file',
        '{{count, number}} threads_one': '{{count, number}} thread',
        '{{count, number}} nested stages_one': '{{count, number}} nested stage',
        '{{count, number}} workers_one': '{{count, number}} worker',
      },
      personal: { '{{count, number}} linked accounts_one': '{{count, number}} linked account' },
      auth: {
        'You will sign out of all {{count, number}} accounts on {{server}}._one':
          'You will sign out of your account on {{server}}.',
      },
      planning: {
        '{{count, number}} items_one': '{{count, number}} item',
        '{{count, number}} attempts_one': '{{count, number}} attempt',
        '{{count, number}} linked repos_one': '{{count, number}} linked repo',
        '{{count, number}} requests_one': '{{count, number}} request',
      },
      settings: {
        '{{count, number}} repositories_one': '{{count, number}} repository',
        'Watching {{count, number}} channels_one': 'Watching {{count, number}} channel',
        '{{count, number}} threads_one': '{{count, number}} thread',
        '{{count, number}} executions_one': '{{count, number}} execution',
        '{{count, number}} installs_one': '{{count, number}} install',
        '{{count, number}} tools_one': '{{count, number}} tool',
        '{{count, number}} models_one': '{{count, number}} model',
        'Connection valid · {{count, number}} models_one': 'Connection valid · {{count, number}} model',
        'Detected {{protocol}} · {{count, number}} models_one':
          'Detected {{protocol}} · {{count, number}} model',
      },
      inspector: {
        '{{count, number}} unchanged lines_one': '{{count, number}} unchanged line',
        '{{count, number}} uncommitted changes_one': '{{count, number}} uncommitted change',
        '{{count, number}} files_one': '{{count, number}} file',
        'No local diff. View {{count, number}} files on GitHub._one':
          'No local diff. View {{count, number}} file on GitHub.',
        '{{count, number}} CI checks failing. Force merge?_one':
          '{{count, number}} CI check failing. Force merge?',
        '{{count, number}} items_one': '{{count, number}} item',
        'Revoked {{count, number}} share links_one': 'Revoked {{count, number}} share link',
        '{{count, number}} versions_one': '{{count, number}} version',
        '{{count, number}} rows_one': '{{count, number}} row',
        '{{count, number}} cols_one': '{{count, number}} col',
        '{{count, number}} lines_one': '{{count, number}} line',
        '{{count, number}} calls_one': '{{count, number}} call',
        '{{count, number}} commands_one': '{{count, number}} command',
        'Expand {{count, number}} unchanged lines_one': 'Expand {{count, number}} unchanged line',
        '{{count, number}} comments_one': '{{count, number}} comment',
      },
      threads: {
        '{{count, number}} tool calls failed_one': '{{count, number}} tool call failed',
        '{{count, number}} decisions waiting_one': '{{count, number}} decision waiting',
        '{{count, number}} conflicts_one': '{{count, number}} conflict',
      },
    },
    'zh-CN': { ...resources, planning: { ...resources.planning } },
  },
})

export function systemLanguage(tag: string) {
  const locale = new Intl.Locale(tag).maximize()
  return locale.language === 'zh' && locale.script === 'Hans' ? 'zh-CN' : 'en'
}

export const loadAutomationEditorI18n = () =>
  import('./automation-editor').then((m) =>
    i18n.addResourceBundle('zh-CN', 'planning', m.automationEditor, true, true),
  )
