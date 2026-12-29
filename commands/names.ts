import type { SpriteDocument } from '../core/workspace'
import type { Translate } from '../i18n'

export function documentName(document: SpriteDocument, t: Translate): string {
  return document.file?.name ?? document.suggestedName ?? t('document.untitled', { number: document.id })
}

export const baseName = (document: SpriteDocument, t: Translate): string =>
  documentName(document, t).replace(/\.[^.]+$/, '')
