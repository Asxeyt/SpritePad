import { describe, expect, it } from 'vitest'
import { DEFAULT_CANVAS_KEYS, keyNameOf, parseCanvasKeys } from '../../src/settings/canvas-keys'

const press = (key: string, code = '', more = {}) => ({ key, code, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, altGraph: false, ...more })

describe('tuval tuşları', () => {
  it('basılan tuşun adı bulunur', () => {
    expect(keyNameOf(press(' ', 'Space'), true)).toBe('Space')
    expect(keyNameOf(press('Meta', 'MetaLeft'), true)).toBe('CmdOrCtrl')
    expect(keyNameOf(press('Control', 'ControlLeft'), true)).toBe('Ctrl')
    expect(keyNameOf(press('Control', 'ControlLeft'), false)).toBe('CmdOrCtrl')
    expect(keyNameOf(press('q', 'KeyQ'), true)).toBe('Q')
    expect(keyNameOf(press('Q', 'KeyQ', { shiftKey: true }), false)).toBe('Q')
    expect(keyNameOf(press('ArrowLeft', 'ArrowLeft', { shiftKey: true }), true)).toBe('Left')
  })

  it('bozuk değerler varsayılana döner, boş bırakılan tuş boş kalır', () => {
    expect(parseCanvasKeys({ pan: 5, pick: '', constrain: 'Shift+A', cancel: 'X', copyCel: 'Q' })).toEqual({ ...DEFAULT_CANVAS_KEYS, pick: '', cancel: 'X' })
    expect(parseCanvasKeys('x')).toBeUndefined()
  })
})
