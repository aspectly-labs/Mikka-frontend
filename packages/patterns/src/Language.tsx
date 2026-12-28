import { createContext, useContext, useLayoutEffect, useState, type ReactNode } from 'react'
import { I18nextProvider, useTranslation } from 'react-i18next'
import { i18n, systemLanguage } from '@mikka/i18n'
import { Picker } from '@mikka/ui'
import { ChevronDown, Languages } from 'lucide-react'
import { readStored, writeStored } from './usePersonalPreferences'

const key = 'mikka:language'
const languages = ['system', 'en', 'zh-CN'] as const
type Mode = (typeof languages)[number]
const Preference = createContext<[Mode, (mode: Mode) => void] | null>(null)

export function LanguageProvider({ children }: { children: ReactNode }) {
  const state = useState(() => readStored(key, languages, 'system'))
  const [mode] = state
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
      <Preference value={state}>{children}</Preference>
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
      change={(id) => {
        setMode(id as Mode)
        writeStored(key, id)
      }}
    >
      <Languages />
      {labels[mode]}
      <ChevronDown />
    </Picker>
  )
}
