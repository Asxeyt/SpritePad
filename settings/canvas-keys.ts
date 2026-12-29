import { isShortcut, shortcutFromKey, type KeyInput } from '../commands/shortcuts'

/**
 * Komut olmayan tuşlar: çizerken basılı tutulanlar ve tuvalde süren işi yönetenler. Tek bir tuş adıdır;
 * boş yazı, tuşun kaldırıldığını gösterir. CmdOrCtrl, Mac'te Cmd, Windows'ta Ctrl'dür.
 */
export const DEFAULT_CANVAS_KEYS = {
  pan: 'Space',
  pick: 'Alt',
  constrain: 'Shift',
  fromCenter: 'CmdOrCtrl',
  addSelection: 'Shift',
  subtractSelection: 'Alt',
  copyMove: 'Alt',
  zoomWheel: 'CmdOrCtrl',
  sidewaysWheel: 'Shift',
  extendRange: 'Shift',
  copyCel: 'Alt',
  confirm: 'Enter',
  cancel: 'Escape',
  nudgeLeft: 'Left',
  nudgeRight: 'Right',
  nudgeUp: 'Up',
  nudgeDown: 'Down',
  nudgeFast: 'Shift',
} as const satisfies Record<string, string>

export type CanvasKey = keyof typeof DEFAULT_CANVAS_KEYS
export type CanvasKeys = { readonly [Key in CanvasKey]: string }
export const CANVAS_KEYS = Object.keys(DEFAULT_CANVAS_KEYS) as CanvasKey[]

const MODIFIER_KEYS: readonly string[] = ['CmdOrCtrl', 'Ctrl', 'Alt', 'Shift']
export const isModifierKey = (name: string): boolean => MODIFIER_KEYS.includes(name)
/** Sürükleyip bırakırken tarayıcı yalnızca bu tuşları bildirir. */
export const needsModifier = (id: CanvasKey): boolean => id === 'copyCel'

const isKeyName = (value: unknown): value is string =>
  typeof value === 'string' && (value === '' || value === 'Space' || value === 'Escape' || isModifierKey(value) || (isShortcut(value) && !value.includes('+')))

export function parseCanvasKeys(value: unknown): CanvasKeys | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const given = value as Record<string, unknown>
  return Object.fromEntries(CANVAS_KEYS.map((id) => {
    const name = given[id]
    return [id, isKeyName(name) && (!needsModifier(id) || name === '' || isModifierKey(name)) ? name : DEFAULT_CANVAS_KEYS[id]]
  })) as CanvasKeys
}

/** Basılan tuşun adı; diğer basılı tuşlara bakmaz. Tanınmayan tuşta null. */
export function keyNameOf(input: KeyInput, isMac: boolean): string | null {
  switch (input.key) {
    case 'Shift': case 'Alt': return input.key
    case 'AltGraph': return 'Alt'
    case 'Meta': return isMac ? 'CmdOrCtrl' : null
    case 'Control': return isMac ? 'Ctrl' : 'CmdOrCtrl'
    case ' ': return 'Space'
    case 'Escape': return 'Escape'
    default: return shortcutFromKey({ ...input, ctrlKey: false, metaKey: false, shiftKey: false }, isMac)?.split('+').at(-1) ?? null
  }
}
