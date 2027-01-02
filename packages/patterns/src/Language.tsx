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
import { I18nextProvider, useTranslation } from 'react-i18next'
import { i18n, systemLanguage } from '@mikka/i18n'
import { Picker } from '@mikka/ui'
import { ChevronDown, Languages } from 'lucide-react'
import { preferenceOwner, readStored, writeStored } from './usePersonalPreferences'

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
  function change(next: Mode) {
    setPreference({ key, mode: next })
    if (key) writeStored(key, next)
  }
  useLayoutEffect(() => {
    function apply() {
      const language = mode === 'system' ? systemLanguage(navigator.language) : mode
      document.documentElement.lang = language
      void i18n.changeLanguage(language)
    }
    apply()
    if (mode !== 'system') return
    window.addEventListener('languagechange', apply)
    return () => window.removeEventListener('languagechange', apply)
  }, [mode])
  return (
    <I18nextProvider i18n={i18n}>
      <Preference value={[mode, change]}>{children}</Preference>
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
