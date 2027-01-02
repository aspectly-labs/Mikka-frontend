import {
  createContext,
  useContext,
  useLayoutEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { isDesktop, type Account } from '@mikka/client'
import { I18nextProvider, setDefaults, useTranslation } from 'react-i18next'
import { i18n, loadI18nNamespace, systemLanguage } from '@mikka/i18n'
import { Picker } from '@mikka/ui'
import { ChevronDown, Languages } from 'lucide-react'
import { preferenceOwner, readStored, writeStored } from './usePersonalPreferences'

setDefaults({ bindI18nStore: 'added' })

const languages = ['system', 'en', 'zh-CN'] as const
type Mode = (typeof languages)[number]
const Preference = createContext<[Mode, (mode: Mode) => void] | null>(null)

export function LanguageProvider({ children }: { children: ReactNode }) {
  const client = useQueryClient()
  const account = useSyncExternalStore(
    (notify) =>
      client.getQueryCache().subscribe((event) => {
        if ((event.type === 'updated' || event.type === 'removed') && event.query.queryKey[0] === 'account')
          notify()
      }),
    () => client.getQueryState<Account | null>(['account']),
  )
  const owner = account?.data?.currentAccountId
  // An unpaired desktop can still show sign-in while its bridge is unavailable.
  const key = !owner && isDesktop() ? undefined : 'mikka:language:' + preferenceOwner(owner)
  const readLanguage = () => ({ key, mode: readStored(key, languages, 'system') })
  const [preference, setPreference] = useState(readLanguage)
  if (account?.status !== 'pending' && preference.key !== key) setPreference(readLanguage())
  const { mode } = preference
  const initialTarget = mode === 'system' ? systemLanguage(navigator.language) : mode
  const [ready, setReady] = useState(() => i18n.resolvedLanguage === initialTarget)
  function change(next: Mode) {
    setPreference({ key, mode: next })
    if (key) writeStored(key, next)
  }
  useLayoutEffect(() => {
    let active = true
    function apply() {
      const language = mode === 'system' ? systemLanguage(navigator.language) : mode
      document.documentElement.lang = language
      if (i18n.resolvedLanguage === language) {
        if (active) setReady(true)
        return
      }
      void i18n
        .changeLanguage(language)
        .then(() =>
          language === 'zh-CN' && navigator.onLine !== false ? loadI18nNamespace('settings') : undefined,
        )
        .finally(() => {
          if (active) setReady(true)
        })
    }
    function onOnline() {
      if (i18n.resolvedLanguage === 'zh-CN') void loadI18nNamespace('settings')
    }
    apply()
    window.addEventListener('online', onOnline)
    if (mode !== 'system') {
      return () => {
        active = false
        window.removeEventListener('online', onOnline)
      }
    }
    window.addEventListener('languagechange', apply)
    return () => {
      active = false
      window.removeEventListener('online', onOnline)
      window.removeEventListener('languagechange', apply)
    }
  }, [mode])
  return (
    <I18nextProvider i18n={i18n}>
      <Preference value={[mode, change]}>{ready ? children : null}</Preference>
    </I18nextProvider>
  )
}

export function LanguagePicker() {
  const { t } = useTranslation()
  const [mode, setMode] = useContext(Preference)!
  const labels = { system: t('System'), en: 'English', 'zh-CN': '简体中文' }
  return (
    <Picker
      label={t('Language')}
      value={mode}
      items={languages.map((id) => ({ id, label: labels[id] }))}
      change={(id) => setMode(id as Mode)}
    >
      <Languages />
      {labels[mode]}
      <ChevronDown />
    </Picker>
  )
}
