import { displayShortcut } from '../../commands/shortcuts'
import type { Translate } from '../../i18n'
import { isModifierKey, keyNameOf, type CanvasKey } from '../../settings/canvas-keys'
import { useSettings, useUi } from './store'

/** Şu an basılı tuşlar. Bırakılırken adı değişebilen tuşlar için klavyedeki yerine göre tutulur. */
const held = new Map<string, string>()

export const keyName = (event: KeyboardEvent): string | null =>
  keyNameOf(
    {
      key: event.key, code: event.code, ctrlKey: event.ctrlKey, metaKey: event.metaKey, altKey: event.altKey, shiftKey: event.shiftKey,
      altGraph: event.getModifierState('AltGraph'),
    },
    useUi.getState().isMac,
  )

/** Program odakta değilken basılmış olabilecek Shift gibi tuşlar için olayın kendisine bakılır. */
export function isHeld(id: CanvasKey, event: Pick<MouseEvent, 'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey'>): boolean {
  const name = useSettings.getState().canvasKeys[id]
  const { isMac } = useUi.getState()
  switch (name) {
    case '': return false
    case 'Shift': return event.shiftKey
    case 'Alt': return event.altKey
    case 'CmdOrCtrl': return isMac ? event.metaKey : event.ctrlKey
    case 'Ctrl': return isMac && event.ctrlKey
    default: return [...held.values()].includes(name)
  }
}

export function displayKey(name: string, isMac: boolean, t: Translate): string {
  if (name === '') return '–'
  if (name === 'Space') return t('key.space')
  if (name === 'Escape') return 'Esc'
  // Belirteç tuşları kısayolların içindeki gibi görünür.
  return isModifierKey(name) ? displayShortcut(`${name}+A`, isMac).replace(/\+?A$/, '') : displayShortcut(name, isMac)
}

export function trackHeldKeys(): void {
  window.addEventListener('keydown', (event) => {
    const name = keyName(event)
    if (name) held.set(event.code, name)
  }, { capture: true })
  window.addEventListener('keyup', (event) => {
    held.delete(event.code)
    // Mac, Cmd basılıyken bırakılan diğer tuşları bildirmez.
    if (event.key === 'Meta') held.clear()
  }, { capture: true })
  window.addEventListener('blur', () => held.clear())
}
