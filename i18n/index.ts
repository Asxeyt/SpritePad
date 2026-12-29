import { en } from './en'
import { tr, type MessageKey } from './tr'

export type { MessageKey }

export const LANGUAGES = { tr: 'Türkçe', en: 'English' } as const
export type Language = keyof typeof LANGUAGES

const messages: Record<Language, Record<MessageKey, string>> = { tr, en }

export type Translate = (key: MessageKey, params?: Record<string, string | number>) => string

export function translator(language: Language): Translate {
  return (key, params = {}) =>
    messages[language][key].replace(/\{(\w+)\}/g, (placeholder, name: string) =>
      name in params ? String(params[name]) : placeholder,
    )
}

export const isMessageKey = (value: string): value is MessageKey => Object.hasOwn(tr, value)

export function isLanguage(value: unknown): value is Language {
  return typeof value === 'string' && Object.hasOwn(LANGUAGES, value)
}

/** Kayıtlı bir seçim yoksa: sistem Türkçe ise Türkçe, değilse İngilizce. */
export function languageFromLocale(locale: string): Language {
  return locale.toLowerCase().split(/[-_]/)[0] === 'tr' ? 'tr' : 'en'
}
