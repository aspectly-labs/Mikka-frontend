import { createInstance } from 'i18next'
import * as resources from './resources'

declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: 'common'
    keySeparator: false
    nsSeparator: false
    strictKeyChecks: true
    resources: typeof resources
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
        '{{count, number}} require human review_one': '{{count, number}} requires human review',
        '{{count, number}} runs_one': '{{count, number}} run',
        '{{count, number}} stages_one': '{{count, number}} stage',
        '{{count, number}} nested stages_one': '{{count, number}} nested stage',
      },
      personal: { '{{count, number}} linked accounts_one': '{{count, number}} linked account' },
      auth: {
        'You will sign out of all {{count, number}} accounts on {{server}}._one':
          'You will sign out of your account on {{server}}.',
      },
    },
    'zh-CN': resources,
  },
})

export function systemLanguage(tag: string) {
  const locale = new Intl.Locale(tag).maximize()
  return locale.language === 'zh' && locale.script === 'Hans' ? 'zh-CN' : 'en'
}
