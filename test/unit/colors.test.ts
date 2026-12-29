import { describe, expect, test } from 'vitest'
import { alpha, red, rgba } from '../../src/core/color'
import { threshold } from '../../src/core/dither'
import { mixColors } from '../../src/core/gradient'
import {
  addPaletteColors, convertColorMode, cycleColors, movePaletteColor, paletteFromSprite, rampPalette, removePaletteColors, replaceColor,
  replacePalette, setPaletteColor, sortPalette,
} from '../../src/core/palette-ops'
import { PALETTE_PRESETS } from '../../src/core/presets'
import { renderColors } from '../../src/core/render'
import { createSprite, drawOnCel, isLinked, type Sprite } from '../../src/core/sprite'
import { toBackground } from '../../src/core/compose'
import { Mask } from '../../src/core/mask'
import { beginGesture, NO_MODIFIERS, type DrawOptions } from '../../src/core/tools'
import { decodePalette, encodePalette } from '../../src/io/palettes'
import { UserError } from '../../src/i18n/user-error'
import { testContext } from './helpers'

const [BLACK, WHITE, RED, GREEN, BLUE] = [rgba(0, 0, 0), rgba(255, 255, 255), rgba(255, 0, 0), rgba(0, 255, 0), rgba(0, 0, 255)]
const PALETTE = [0, BLACK, RED, GREEN, BLUE]

function row(colorMode: Sprite['colorMode'], pixels: readonly number[], palette: readonly number[] = PALETTE): Sprite {
  const sprite = { ...createSprite({ width: pixels.length, height: 1, colorMode }, 'K'), palette }
  return drawOnCel(sprite, sprite.layers[0].id, sprite.frames[0].id, (draft) => pixels.forEach((pixel, x) => draft.setPixel(x, 0, pixel)))
}
const shown = (sprite: Sprite, frame = 0): number[] => [...renderColors(sprite, sprite.frames[frame].id)]
const target = (sprite: Sprite) => ({ sprite, layerId: sprite.layers[0].id, frameId: sprite.frames[0].id })
const OPTIONS: DrawOptions = {
  color: RED, eraseColor: WHITE, brush: { size: 1, shape: 'square' }, pixelPerfect: false, tolerance: 0, contiguous: true,
}

describe('palet düzenleme (indexed)', () => {
  const sprite = row('indexed', [0, 1, 2, 3, 4])

  test('taşımak ve sıralamak görünüşü değiştirmez', () => {
    const moved = movePaletteColor(sprite, 4, 1)
    expect(moved.palette).toEqual([0, BLUE, BLACK, RED, GREEN])
    expect(shown(moved)).toEqual(shown(sprite))
    expect(movePaletteColor(sprite, 1, 3).palette).toEqual([0, RED, BLACK, GREEN, BLUE])
    for (const by of ['hue', 'lightness', 'saturation', 'reverse'] as const) {
      const sorted = sortPalette(sprite, by)
      expect(sorted.palette[0]).toBe(0)
      expect(shown(sorted)).toEqual(shown(sprite))
    }
    expect(sortPalette(sprite, 'lightness').palette).toEqual([0, BLACK, BLUE, RED, GREEN])
    expect(sortPalette(sprite, 'reverse').palette).toEqual([0, BLUE, GREEN, RED, BLACK])
  })

  test('saydam sıra ortadaysa yerinde kalır', () => {
    const middle = { ...row('indexed', [0, 2], [RED, BLACK, 0, GREEN]), transparentIndex: 2 }
    const sorted = sortPalette(middle, 'reverse')
    expect(sorted.palette).toEqual([GREEN, BLACK, 0, RED])
    expect(shown(sorted)).toEqual([RED, 0])
  })

  test('silinen rengin pikselleri en yakına geçer, saydam renk silinmez', () => {
    const palette = [0, BLACK, rgba(250, 0, 0), RED]
    const removed = removePaletteColors(row('indexed', [0, 2, 3], palette), [0, 2])
    expect(removed.palette).toEqual([0, BLACK, RED])
    expect(shown(removed)).toEqual([0, RED, RED])
    expect(removePaletteColors(sprite, [1, 2, 3, 4])).toBe(sprite)
  })

  test('renk değiştirme, ekleme ve ara geçiş', () => {
    expect(shown(setPaletteColor(sprite, 2, WHITE))[2]).toBe(WHITE)
    expect(setPaletteColor(sprite, 0, WHITE)).toBe(sprite)
    expect(addPaletteColors(sprite, [RED, 0])).toBe(sprite)
    expect(addPaletteColors(sprite, [WHITE, WHITE]).palette).toEqual([...PALETTE, WHITE])
    const ramp = rampPalette({ ...sprite, palette: [0, BLACK, RED, WHITE] }, 1, 3)
    expect(ramp.palette[2]).toBe(rgba(128, 128, 128))
  })

  test('paleti değiştirince pikseller en yakın renge geçer', () => {
    const next = replacePalette(sprite, [rgba(200, 10, 10), rgba(10, 10, 10), rgba(10, 200, 10)])
    expect(next.palette).toHaveLength(4)
    expect(shown(next).slice(0, 4)).toEqual([0, rgba(10, 10, 10), rgba(200, 10, 10), rgba(10, 200, 10)])
  })
})

describe('renk modu', () => {
  test('rgb → indexed → rgb, palette bulunan renkleri korur', () => {
    const sprite = row('rgb', [0, RED, BLACK, BLUE])
    const indexed = convertColorMode(sprite, 'indexed')
    expect(indexed.colorMode).toBe('indexed')
    expect(shown(indexed)).toEqual(shown(sprite))
    expect(shown(convertColorMode(indexed, 'rgb'))).toEqual(shown(sprite))
    expect(shown(convertColorMode(sprite, 'grayscale')).every((color) => color === 0 || red(color) === ((color >>> 8) & 0xff))).toBe(true)
    expect(convertColorMode(sprite, 'rgb')).toBe(sprite)
  })

  test.each(['bayer2', 'bayer4', 'bayer8', 'diffusion'] as const)('%s orta griyi yarı yarıya karıştırır', (dither) => {
    const gray = createSprite({ width: 32, height: 32, colorMode: 'rgb' }, 'K')
    const filled = { ...drawOnCel(gray, gray.layers[0].id, gray.frames[0].id, (draft) => {
      for (let i = 0; i < 1024; i++) draft.setPixel(i % 32, i >> 5, rgba(127, 127, 127))
    }), palette: [0, BLACK, WHITE] }
    const colors = shown(convertColorMode(filled, 'indexed', dither))
    const whites = colors.filter((color) => color === WHITE).length
    expect(colors.every((color) => color === WHITE || color === BLACK)).toBe(true)
    expect(whites).toBeGreaterThan(460)
    expect(whites).toBeLessThan(564)
  })

  test('dithering paletteki renkleri bozmaz, saydamı doldurmaz', () => {
    for (const dither of ['bayer4', 'diffusion'] as const) {
      const sprite = row('rgb', [0, RED, BLACK, GREEN, 0, BLUE])
      expect(shown(convertColorMode(sprite, 'indexed', dither))).toEqual(shown(sprite))
    }
  })

  test('arka plan katmanı indexed moda geçerken saydamlaşmaz', () => {
    const sprite = row('rgb', [0, RED])
    const opaque = toBackground(sprite, sprite.layers[0].id, WHITE)
    const colors = shown(convertColorMode({ ...opaque, palette: [0, RED, WHITE] }, 'indexed'))
    expect(colors).toEqual([WHITE, RED])
  })

  test('çizimden palet en çok istenen sayıda renk verir', () => {
    const sprite = row('rgb', Array.from({ length: 64 }, (_, i) => rgba(i * 4, 0, 0)))
    expect(paletteFromSprite(sprite, 8)).toHaveLength(8)
    expect(new Set(paletteFromSprite(row('rgb', [RED, BLUE, 0]), 8))).toEqual(new Set([RED, BLUE]))
  })
})

test('eşik matrisi her değeri bir kez içerir', () => {
  const values = Array.from({ length: 64 }, (_, i) => threshold('bayer8', i % 8, i >> 3))
  expect(new Set(values).size).toBe(64)
  expect(threshold('bayer4', -1, -1)).toBe(threshold('bayer4', 3, 3))
})

describe('renk değiştirme ve döngü', () => {
  test('tolerans ve seçime uyar', () => {
    const sprite = row('rgb', [RED, rgba(250, 0, 0), RED, BLUE])
    expect(shown(replaceColor(sprite, RED, GREEN, 0))).toEqual([GREEN, rgba(250, 0, 0), GREEN, BLUE])
    expect(shown(replaceColor(sprite, RED, GREEN, 5))).toEqual([GREEN, GREEN, GREEN, BLUE])
    const selected = { ...sprite, selection: Mask.rect({ x: 0, y: 0, width: 1, height: 1 }) }
    expect(shown(replaceColor(selected, RED, GREEN, 0))).toEqual([GREEN, rgba(250, 0, 0), RED, BLUE])
    expect(replaceColor(sprite, WHITE, GREEN, 0)).toBe(sprite)
  })

  test('döngü bir turda renk sayısı kadar kare üretir', () => {
    const cycled = cycleColors(row('rgb', [RED, GREEN, BLUE, BLACK]), 0, [RED, GREEN, BLUE], 1, 80)
    expect(cycled.frames.map(({ duration }) => duration)).toEqual([80, 80, 80])
    expect(shown(cycled, 1)).toEqual([GREEN, BLUE, RED, BLACK])
    expect(shown(cycled, 2)).toEqual([BLUE, RED, GREEN, BLACK])
    expect(shown(cycleColors(row('rgb', [RED, GREEN]), 0, [RED, GREEN, BLUE], -1, 80), 1)).toEqual([BLUE, RED])
    const same = cycleColors(row('rgb', [BLACK]), 0, [RED, GREEN], 1, 80)
    expect(isLinked(same, same.layers[0].id, same.frames[1].id)).toBe(true)
  })
})

describe('mürekkepler ve renk geçişi', () => {
  test('saydamlığı koru: boş yeri boyamaz, alfayı değiştirmez', () => {
    const sprite = row('rgb', [0, rgba(0, 0, 255, 100), BLUE])
    const stroke = beginGesture('pencil', target(sprite), { ...OPTIONS, ink: 'lockAlpha' }, { x: 0, y: 0 })
    stroke.move({ x: 2, y: 0 }, NO_MODIFIERS)
    expect(shown(stroke.sprite)).toEqual([0, rgba(255, 0, 0, 100), RED])
  })

  test('shading ramp içinde ilerler, uçta durur, başka renge dokunmaz', () => {
    const sprite = row('indexed', [1, 2, 3, 4, 0])
    const shade = (step: 1 | -1): number[] => {
      const stroke = beginGesture('pencil', target(sprite), { ...OPTIONS, ink: 'shading', ramp: [BLACK, RED, GREEN], shade: step }, { x: 0, y: 0 })
      stroke.move({ x: 4, y: 0 }, NO_MODIFIERS)
      return shown(stroke.sprite)
    }
    expect(shade(1)).toEqual([RED, GREEN, GREEN, BLUE, 0])
    expect(shade(-1)).toEqual([BLACK, BLACK, RED, BLUE, 0])
  })

  test('renk değiştirici yalnızca basılan rengi boyar', () => {
    const stroke = beginGesture('replaceColor', target(row('rgb', [BLUE, GREEN, BLUE])), OPTIONS, { x: 0, y: 0 })
    stroke.move({ x: 2, y: 0 }, NO_MODIFIERS)
    expect(shown(stroke.sprite)).toEqual([RED, GREEN, RED])
  })

  test('geçiş uçlarda tam renkleri verir, seçimin dışına taşmaz', () => {
    const sprite = { ...row('rgb', [0, 0, 0, 0, 0]), selection: Mask.rect({ x: 0, y: 0, width: 4, height: 1 }) }
    const draw = (extra: Partial<DrawOptions>): number[] => {
      const gesture = beginGesture('gradient', target(sprite), { ...OPTIONS, color: BLACK, otherColor: WHITE, ...extra }, { x: 0, y: 0 })
      expect(gesture.sprite).toBe(sprite)
      gesture.move({ x: 3, y: 0 }, NO_MODIFIERS)
      return shown(gesture.sprite)
    }
    expect(draw({})).toEqual([BLACK, rgba(85, 85, 85), rgba(170, 170, 170), WHITE, 0])
    expect(draw({ gradientType: 'radial' })).toEqual(draw({}))
    expect(new Set(draw({ gradientDither: 'bayer2' }))).toEqual(new Set([BLACK, WHITE, 0]))
  })

  test('saydama giden geçişte renk kararmaz', () => {
    expect(mixColors(RED, 0, 0.5)).toBe(rgba(255, 0, 0, 128))
  })
})

describe('palet dosyaları', () => {
  const colors = [BLACK, RED, rgba(18, 52, 86)]

  test.each(['a.gpl', 'a.hex', 'a.pal', 'a.act'])('%s yazılıp okunur', (name) => {
    expect(decodePalette(name, encodePalette(name, colors, 'Deneme'))).toEqual(colors)
  })

  test('Paint.NET listesi ve CRLF', () => {
    const bytes = new TextEncoder().encode('; Paint.NET\r\nFFFF0000\r\nFF00FF00\r\n')
    expect(decodePalette('a.txt', bytes)).toEqual([RED, GREEN])
  })

  test('renk yoksa anlaşılır hata', () => {
    expect(() => decodePalette('a.hex', new TextEncoder().encode('merhaba'))).toThrow(UserError)
  })

  test('hazır paletler opak ve yinelenmeyen renklerden oluşur', () => {
    for (const { colors: preset, name } of Object.values(PALETTE_PRESETS)) {
      expect(preset.every((color) => alpha(color) === 255), name).toBe(true)
      expect(new Set(preset).size, name).toBe(preset.length)
    }
    expect(PALETTE_PRESETS.spritepad32.colors).toHaveLength(32)
    expect(PALETTE_PRESETS.spritepad64.colors).toHaveLength(64)
    expect(PALETTE_PRESETS.ega64.colors).toHaveLength(64)
    expect(PALETTE_PRESETS.web.colors).toHaveLength(216)
  })
})

test('komutlar: art arda renk düzenleme tek adımdır, eklenen renk seçilir', async () => {
  const { runner, workspace, editor } = testContext()
  await runner.run('file.new', { width: 4, height: 4, colorMode: 'rgb', background: null } as never)
  const document = workspace.active!
  const before = document.sprite
  await runner.run('palette.set', { index: 1, color: RED })
  await runner.run('palette.set', { index: 1, color: GREEN })
  expect(document.sprite.palette[1]).toBe(GREEN)
  await runner.run('edit.undo')
  expect(document.sprite).toBe(before)
  editor.set({ primary: rgba(1, 2, 3) })
  await runner.run('palette.add')
  expect(document.paletteRange).toEqual({ from: before.palette.length, to: before.palette.length })
  await runner.run('palette.savePreset', { name: 'Benim' })
  await runner.run('palette.preset', { id: 'gameboy' })
  expect(document.sprite.palette).toHaveLength(5)
  await runner.run('palette.preset', { id: 'user:Benim' })
  expect(document.sprite.palette).toHaveLength(before.palette.length + 1)
})
