import { describe, expect, it } from 'vitest'
import { commands } from '../../src/commands'
import type { CommandId } from '../../src/commands/registry'
import {
  displayShortcut, isShortcut, menuAccelerator, shortcutFromKey, type KeyInput,
} from '../../src/commands/shortcuts'
import { hsvToRgb, parseHex, rgbToHsv, toHex } from '../../src/core/hsv'
import { rgba } from '../../src/core/color'
import {
  addShortcut, commandsFor, DEFAULT_SETTINGS, parseSettings, removeShortcut, resetShortcuts, shortcutsOf,
} from '../../src/settings'

const key = (key: string, code = '', held: Partial<KeyInput> = {}): KeyInput => ({
  key, code, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, altGraph: false, ...held,
})

describe('kısayol tuşları', () => {
  it.each<[string, KeyInput, boolean, string | null]>([
    ['küçük harf', key('b'), true, 'B'],
    ['Türkçe ı', key('ı'), true, 'I'],
    ['Türkçe i', key('i'), true, 'I'],
    ['Türkçe Shift+i', key('İ', '', { shiftKey: true }), true, 'Shift+I'],
    ['Mac yinele', key('z', '', { metaKey: true, shiftKey: true }), true, 'CmdOrCtrl+Shift+Z'],
    ['Windows yinele', key('Z', '', { ctrlKey: true, shiftKey: true }), false, 'CmdOrCtrl+Shift+Z'],
    ['Mac Control', key('a', '', { ctrlKey: true }), true, 'Ctrl+A'],
    ['Shift ile yazılan artı', key('+', '', { shiftKey: true }), true, 'Plus'],
    ['Türkçe Windows [ (AltGr+8)', key('[', 'Digit8', { ctrlKey: true, altKey: true, altGraph: true }), false, '['],
    ['Türkçe Mac [ (Option+8)', key('[', 'Digit8', { altKey: true }), true, '['],
    ['Mac Option+A', key('å', 'KeyA', { altKey: true }), true, 'Alt+A'],
    ['Türkçe ş', key('ş'), true, 'Ş'],
    ['ok tuşu', key('ArrowUp', '', { shiftKey: true }), true, 'Shift+Up'],
    ['yalnız Shift', key('Shift', '', { shiftKey: true }), true, null],
    ['boşluk ayrılmıştır', key(' '), true, null],
    ['ölü tuş', key('Dead'), true, null],
  ])('%s', (_name, input, isMac, expected) => {
    expect(shortcutFromKey(input, isMac)).toBe(expected)
    if (expected) expect(isShortcut(expected)).toBe(true)
  })

  it('geçersiz metinleri kısayol saymaz', () => {
    for (const value of ['', 'b', 'Shift+CmdOrCtrl+Z', 'Hyper+A', 'CmdOrCtrl+', 'AB', 5, null]) {
      expect(isShortcut(value), String(value)).toBe(false)
    }
  })

  it('platforma göre gösterir', () => {
    expect(displayShortcut('CmdOrCtrl+Shift+Z', true)).toBe('⇧⌘Z')
    expect(displayShortcut('CmdOrCtrl+Shift+Z', false)).toBe('Ctrl+Shift+Z')
    expect(displayShortcut('CmdOrCtrl+Plus', true)).toBe('⌘+')
    expect(menuAccelerator('B', true)).toBeUndefined()
    expect(menuAccelerator('B', false)).toBe('B')
    expect(menuAccelerator('CmdOrCtrl+Ş', false)).toBeUndefined()
  })
})

describe('kısayol özelleştirme', () => {
  it('varsayılanlar geçerlidir ve yalnızca araçlar aynı tuşu paylaşır', () => {
    for (const id of Object.keys(commands) as CommandId[]) {
      for (const shortcut of shortcutsOf(id, {})) {
        expect(isShortcut(shortcut), shortcut).toBe(true)
        const users = commandsFor(shortcut, {})
        if (users.length > 1) expect(users.every((user) => user.startsWith('tool.')), shortcut).toBe(true)
      }
    }
  })

  it('kullanılan tuşu yeni komuta verince eskisinden alır, sıfırlayınca geri getirir', () => {
    const { overrides, takenFrom } = addShortcut({}, 'color.swap', 'B')
    expect(takenFrom).toEqual(['tool.pencil'])
    expect(commandsFor('B', overrides)).toEqual(['color.swap'])
    expect(shortcutsOf('color.swap', overrides)).toEqual(['X', 'B'])

    const restored = resetShortcuts(overrides, 'tool.pencil')
    expect(commandsFor('B', restored)).toEqual(['tool.pencil'])
    expect(restored).toEqual({})
  })

  it('araçlar aynı tuşu paylaşabilir, kaldırılan kısayol kaldırılmış kalır', () => {
    expect(addShortcut({}, 'tool.line', 'B').takenFrom).toEqual([])
    const removed = removeShortcut({}, 'tool.pencil', 'B')
    expect(shortcutsOf('tool.pencil', removed)).toEqual([])
    expect(shortcutsOf('tool.pencil', parseSettings({ shortcuts: removed }).shortcuts)).toEqual([])
  })
})

describe('ayar dosyası', () => {
  it('kaydedip okuyunca aynı kalır', () => {
    const settings = {
      ...DEFAULT_SETTINGS, theme: 'purple' as const, language: 'en' as const, gridWidth: 8,
      shortcuts: { 'tool.pencil': ['P'] },
    }
    expect(parseSettings(JSON.parse(JSON.stringify(settings)))).toEqual(settings)
  })

  it('bozuk alanları varsayılana döndürür, sağlamları korur', () => {
    const parsed = parseSettings({
      theme: 'mavi', gridWidth: 0, gridHeight: 32, gridColor: 'red', historyLimit: '100', language: 'de',
      shortcuts: { 'tool.pencil': ['b'], 'tool.eraser': ['Q'], yok: ['A'] },
      editor: { tool: 'line', brush: { size: 9999, shape: 'square' } },
    })
    expect(parsed).toEqual({
      ...DEFAULT_SETTINGS, gridHeight: 32, shortcuts: { 'tool.eraser': ['Q'] },
      editor: { ...DEFAULT_SETTINGS.editor, tool: 'line', brush: { size: 1, shape: 'square' } },
    })
    for (const broken of [null, 5, 'x', []]) expect(parseSettings(broken)).toEqual(DEFAULT_SETTINGS)
  })
})

describe('HSV ve renk kodu', () => {
  it('her rengi HSV’ye çevirip geri alınca aynı renk çıkar', () => {
    for (let r = 0; r < 256; r += 15) for (let g = 0; g < 256; g += 15) for (let b = 0; b < 256; b += 15) {
      const color = rgba(r, g, b)
      expect(hsvToRgb(rgbToHsv(color))).toBe(color)
    }
  })

  it('renk kodlarını okur ve yazar', () => {
    expect(parseHex('#F80')).toBe(rgba(255, 136, 0))
    expect(parseHex(' ff880080 ')).toBe(rgba(255, 136, 0, 128))
    expect(toHex(rgba(1, 2, 3))).toBe('#010203')
    expect(toHex(rgba(1, 2, 3, 4))).toBe('#01020304')
    for (const bad of ['', '#12', 'zzzzzz', '#1234567']) expect(parseHex(bad)).toBeNull()
  })
})
