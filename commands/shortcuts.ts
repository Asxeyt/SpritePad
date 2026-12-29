/**
 * Kısayollar 'CmdOrCtrl+Shift+Z' biçiminde metin olarak tutulur. CmdOrCtrl, Mac'te Cmd,
 * Windows'ta Ctrl'dür; 'Ctrl' yalnızca Mac'teki ayrı Control tuşudur. '+' tuşu 'Plus' yazılır.
 */
const MODIFIERS = ['CmdOrCtrl', 'Ctrl', 'Alt', 'Shift'] as const

const NAMED_KEYS: Record<string, string> = {
  '+': 'Plus',
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  Tab: 'Tab',
  Enter: 'Enter',
  Backspace: 'Backspace',
  Delete: 'Delete',
  Home: 'Home',
  End: 'End',
  PageUp: 'PageUp',
  PageDown: 'PageDown',
}
const KEY_NAMES = new Set(Object.values(NAMED_KEYS))
const isFunctionKey = (key: string): boolean => /^F([1-9]|1\d|2[0-4])$/.test(key)

/** Tarayıcının KeyboardEvent'inden gereken alanlar. */
export interface KeyInput {
  readonly key: string
  readonly code: string
  readonly ctrlKey: boolean
  readonly metaKey: boolean
  readonly altKey: boolean
  readonly shiftKey: boolean
  /** Windows'ta AltGr basılıyken Ctrl ve Alt da basılı görünür. */
  readonly altGraph: boolean
}

/** Basılan tuşu kısayol metnine çevirir. Tek başına Shift gibi kısayol olamayanlarda null döner. */
export function shortcutFromKey(input: KeyInput, isMac: boolean): string | null {
  let command = isMac ? input.metaKey : input.ctrlKey
  const control = isMac && input.ctrlKey
  let alt = input.altKey
  let shift = input.shiftKey
  let key: string

  if (Object.hasOwn(NAMED_KEYS, input.key) || isFunctionKey(input.key)) {
    key = NAMED_KEYS[input.key] ?? input.key
    if (key === 'Plus') alt = shift = false
  } else if ([...input.key].length !== 1 || input.key === ' ') {
    return null
  } else if (/^[a-zıİ]$/i.test(input.key)) {
    // Türkçe klavyedeki ı ve i tuşlarının ikisi de I sayılır.
    key = input.key === 'İ' ? 'I' : input.key.toUpperCase()
  } else if (/^[0-9]$/.test(input.key)) {
    key = input.key
  } else if (alt && /^(Key[A-Z]|Digit\d)$/.test(input.code) && !/^[\x21-\x7e]$/.test(input.key)) {
    // Mac'te Option+harf 'å' gibi işaretler üretir; basılan tuş esas alınır.
    key = input.code.slice(-1)
  } else {
    // İşaretler klavyeye göre Shift veya AltGr ister; işaretin kendisi yeterlidir.
    key = input.key.toUpperCase()
    if (/^[\x21-\x7e]$/.test(key)) alt = shift = false
  }
  if (input.altGraph) {
    command = false
    alt = false
  }

  const held = { CmdOrCtrl: command, Ctrl: control, Alt: alt, Shift: shift }
  return [...MODIFIERS.filter((name) => held[name]), key].join('+')
}

export function isShortcut(value: unknown): value is string {
  if (typeof value !== 'string') return false
  const parts = value.split('+')
  const key = parts.pop()!
  const ordered = MODIFIERS.filter((name) => parts.includes(name))
  if (ordered.join('+') !== parts.join('+')) return false
  return KEY_NAMES.has(key) || isFunctionKey(key) || (/^\S$/u.test(key) && key === key.toUpperCase())
}

/** Ekranda gösterilecek biçim: Mac'te ⇧⌘Z, Windows'ta Ctrl+Shift+Z. */
export function displayShortcut(shortcut: string, isMac: boolean): string {
  const symbols: Record<string, string> = { Plus: '+', Up: '↑', Down: '↓', Left: '←', Right: '→' }
  const parts = shortcut.split('+')
  const key = symbols[parts.at(-1)!] ?? parts.at(-1)!
  const held = parts.slice(0, -1)
  if (!isMac) return [...held.map((name) => (name === 'CmdOrCtrl' ? 'Ctrl' : name)), key].join('+')
  const marks = [['Ctrl', '⌃'], ['Alt', '⌥'], ['Shift', '⇧'], ['CmdOrCtrl', '⌘']]
  return marks.map(([name, mark]) => (held.includes(name) ? mark : '')).join('') + key
}

/**
 * Menüde gösterilecek Electron kısayolu. Mac'te menü, tek harfli kısayolları yazı yazarken
 * de yakalayabildiği için onlar verilmez.
 */
export function menuAccelerator(shortcut: string | undefined, isMac: boolean): string | undefined {
  if (!shortcut || !/^[\x21-\x7e]+$/.test(shortcut)) return undefined
  return !isMac || /^(CmdOrCtrl|Ctrl)\+/.test(shortcut) ? shortcut : undefined
}
