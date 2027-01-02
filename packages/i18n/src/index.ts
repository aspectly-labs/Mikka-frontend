import { createInstance, type BackendModule } from 'i18next'
import { threads } from './threads'
import type * as lazyResources from './resources'
import type { automationEditor } from './automation-editor'
import type { inspectorPulls } from './inspector-pulls'
import type { settingsPlugins } from './settings-plugins'

declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: 'common'
    keySeparator: false
    nsSeparator: false
    strictKeyChecks: true
    resources: { threads: typeof threads } & Omit<
      typeof lazyResources,
      'inspector' | 'planning' | 'settings'
    > & {
        inspector: (typeof lazyResources)['inspector'] & typeof inspectorPulls
        planning: (typeof lazyResources)['planning'] & typeof automationEditor
        settings: (typeof lazyResources)['settings'] & typeof settingsPlugins
      }
  }
}

const EAGER_NAMESPACES = ['threads'] as const
const LAZY_CORE_NAMESPACES = [
  'auth',
  'common',
  'personal',
  'shell',
  'factory',
  'planning',
  'inspector',
  'settings',
] as const
const CORE_NAMESPACES = [...EAGER_NAMESPACES, ...LAZY_CORE_NAMESPACES] as const

export type CoreI18nNamespace = (typeof CORE_NAMESPACES)[number]
type LazyCoreNamespace = (typeof LAZY_CORE_NAMESPACES)[number]
type SupplementNamespace = 'automation-editor' | 'settings-plugins' | 'thread-inspector'
export type LazyI18nNamespace = CoreI18nNamespace | SupplementNamespace

type ResourceMap = Record<string, string>

const LAZY_CORE_SET = new Set<string>(LAZY_CORE_NAMESPACES)
const isLazyCoreNamespace = (ns: string): ns is LazyCoreNamespace => LAZY_CORE_SET.has(ns)

let zhCorePromise: Promise<typeof lazyResources> | null = null
const coreLoaded = new Set<LazyCoreNamespace>()
const supplements: Partial<Record<LazyCoreNamespace, ResourceMap>> = {}
const supplementLoads = new Map<SupplementNamespace, Promise<void>>()

function loadZhCore() {
  if (!zhCorePromise) {
    zhCorePromise = import('./resources').catch((error: unknown) => {
      zhCorePromise = null
      throw error
    })
  }
  return zhCorePromise
}

const zhBackend: BackendModule = {
  type: 'backend',
  init() {},
  read(language, namespace, callback) {
    if (language !== 'zh-CN' || !isLazyCoreNamespace(namespace)) {
      callback(null, {})
      return
    }
    loadZhCore().then(
      (bundle) => {
        coreLoaded.add(namespace)
        const extra = supplements[namespace]
        callback(null, extra ? { ...bundle[namespace], ...extra } : { ...bundle[namespace] })
      },
      (error: unknown) => callback(error as Error, null),
    )
  },
}

// English source strings are the keys. Only inflected forms need English overrides.
// Keep composer/thread zh-CN (threads) bundled so offline language switching works
// immediately; lazy-load all other zh-CN namespaces via zhBackend.
export const i18n = createInstance()
i18n.use(zhBackend)
void i18n.init({
  lng: 'en',
  fallbackLng: 'en',
  supportedLngs: ['en', 'zh-CN'],
  load: 'currentOnly',
  partialBundledLanguages: true,
  ns: [...CORE_NAMESPACES],
  defaultNS: 'common',
  keySeparator: false,
  nsSeparator: false,
  interpolation: { escapeValue: false },
  resources: {
    en: {
      common: {},
      shell: {},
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
    'zh-CN': {
      threads,
    },
  },
})

export function systemLanguage(tag: string) {
  const locale = new Intl.Locale(tag).maximize()
  return locale.language === 'zh' && locale.script === 'Hans' ? 'zh-CN' : 'en'
}

const SUPPLEMENT_LOADERS: Record<
  SupplementNamespace,
  { target: LazyCoreNamespace; load: () => Promise<ResourceMap> }
> = {
  'automation-editor': {
    target: 'planning',
    load: () => import('./automation-editor').then((m) => m.automationEditor),
  },
  'settings-plugins': {
    target: 'settings',
    load: () => import('./settings-plugins').then((m) => m.settingsPlugins),
  },
  'thread-inspector': {
    target: 'inspector',
    load: () => import('./inspector-pulls').then((m) => m.inspectorPulls),
  },
}

export function loadI18nNamespace(ns: LazyI18nNamespace): Promise<void> {
  if (ns in SUPPLEMENT_LOADERS) {
    const key = ns as SupplementNamespace
    const existing = supplementLoads.get(key)
    if (existing) return existing
    const { target, load } = SUPPLEMENT_LOADERS[key]
    const pending = load()
      .then((bundle) => {
        supplements[target] = bundle
        if (coreLoaded.has(target)) i18n.addResourceBundle('zh-CN', target, bundle, true, true)
      })
      .catch((error: unknown) => {
        supplementLoads.delete(key)
        throw error
      })
    supplementLoads.set(key, pending)
    return pending
  }
  if (!isLazyCoreNamespace(ns) || coreLoaded.has(ns)) return Promise.resolve()
  return i18n.reloadResources('zh-CN', [...LAZY_CORE_NAMESPACES])
}

export const loadAutomationEditorI18n = () => loadI18nNamespace('automation-editor')
