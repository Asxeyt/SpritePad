import { describe, expect, it } from 'vitest'
import { alpha, blue, green, red, rgba } from '../../src/core/color'
import { dominantColor, HARMONIES, harmonize, harmonizer, HARMONY_IDS } from '../../src/core/harmony'
import { hsvToRgb, rgbToHsv } from '../../src/core/hsv'
import { Mask } from '../../src/core/mask'
import { fromLch, hueDistance, toLch } from '../../src/core/oklab'
import { colorAt } from '../../src/core/render'
import { shadeColor, shadesOf } from '../../src/core/shades'
import { createSprite, drawOnCel, type Sprite } from '../../src/core/sprite'
import { beginGesture, NO_MODIFIERS, type DrawOptions } from '../../src/core/tools'
import { testContext } from './helpers'

const light = (color: number): number => toLch(color).l
const COLORS = [rgba(200, 60, 40), rgba(40, 160, 70), rgba(30, 70, 220), rgba(240, 210, 60), rgba(120, 120, 120)]

/** Renkleri tek satıra dizilmiş çizim. */
function strip(colors: readonly number[], colorMode: 'rgb' | 'indexed' | 'grayscale' = 'rgb'): Sprite {
  const blank = createSprite({ width: colors.length, height: 1, colorMode }, 'K')
  const sprite = colorMode === 'indexed' ? { ...blank, palette: [0, ...colors], transparentIndex: 0 } : blank
  return drawOnCel(sprite, sprite.layers[0].id, sprite.frames[0].id, (draft) =>
    colors.forEach((color, x) => draft.setPixel(x, 0, colorMode === 'indexed' ? x + 1 : color)))
}
const at = (sprite: Sprite, x: number) => colorAt(sprite, sprite.frames[0].id, { x, y: 0 })

describe('Oklab', () => {
  it('her renk çevrilip geri gelir', () => {
    for (let r = 0; r <= 255; r += 51) for (let g = 0; g <= 255; g += 51) for (let b = 0; b <= 255; b += 51) {
      const back = fromLch(toLch(rgba(r, g, b)))
      expect(Math.max(Math.abs(red(back) - r), Math.abs(green(back) - g), Math.abs(blue(back) - b))).toBeLessThanOrEqual(1)
    }
    expect([hueDistance(350, 10), hueDistance(10, 350)]).toEqual([20, -20])
  })
})

describe('koyu ve açık tonlar', () => {
  it('istenen sayıda, düzgün sırayla ve aynı tonda çıkar', () => {
    for (const color of COLORS) {
      const { darker, lighter } = shadesOf(color, 10)
      expect([darker.length, lighter.length]).toEqual([10, 10])
      const all = [...darker.toReversed(), color, ...lighter].map(light)
      expect(all).toEqual(all.toSorted((a, b) => a - b))
      expect(new Set([...darker, color, ...lighter]).size).toBe(21)
    }
    const { h } = toLch(COLORS[0])
    expect(Math.abs(hueDistance(h, toLch(shadesOf(COLORS[0], 4).darker[1]).h))).toBeLessThan(4)
    expect(shadesOf(COLORS[0], 3).lighter).toHaveLength(3)
  })

  it('ton kayması koyuyu maviye yaklaştırır, saydamlık korunur', () => {
    const color = rgba(200, 60, 40, 90)
    const [plain, shifted] = [shadeColor(color, -0.5), shadeColor(color, -0.5, 1)]
    expect(Math.abs(hueDistance(toLch(shifted).h, 264))).toBeLessThan(Math.abs(hueDistance(toLch(plain).h, 264)))
    expect(alpha(shifted)).toBe(90)
  })
})

describe('gölgelendir', () => {
  const options: DrawOptions = {
    color: 0, eraseColor: 0, brush: { size: 1, shape: 'square' }, pixelPerfect: true, tolerance: 0, contiguous: true, strength: 50,
  }
  const shade = (sprite: Sprite, xs: number[], changes: Partial<DrawOptions> = {}): Sprite => {
    const target = { sprite, layerId: sprite.layers[0].id, frameId: sprite.frames[0].id }
    const gesture = beginGesture('shade', target, { ...options, ...changes }, { x: xs[0], y: 0 })
    for (const x of xs.slice(1)) gesture.move({ x, y: 0 }, NO_MODIFIERS)
    return gesture.sprite
  }

  it('koyultur veya açar; üzerinden iki kez geçilen piksel bir kez değişir', () => {
    const sprite = strip([COLORS[0], COLORS[1], 0])
    const dark = shade(sprite, [0, 2])
    expect(light(at(dark, 0))).toBeLessThan(light(COLORS[0]))
    expect(at(dark, 2)).toBe(0)
    expect(at(shade(sprite, [0, 2, 0, 1]), 0)).toBe(at(dark, 0))
    expect(light(at(shade(sprite, [0], { shadeMode: 'lighten' }), 0))).toBeGreaterThan(light(COLORS[0]))
  })

  it('paletli modda paletteki koyuya geçer, daha koyusu yoksa kalır', () => {
    const [dark, middle, bright] = [rgba(80, 20, 20), rgba(150, 50, 50), rgba(220, 110, 110)]
    const sprite = strip([bright, middle, dark], 'indexed')
    const result = shade(sprite, [0, 2], { strength: 10 })
    expect([0, 1, 2].map((x) => at(result, x))).toEqual([middle, dark, dark])
    expect(result.palette).toBe(sprite.palette)
  })

  it('seçimin dışına dokunmaz', () => {
    const sprite = { ...strip([COLORS[0], COLORS[0]]), selection: Mask.rect({ x: 0, y: 0, width: 1, height: 1 }) }
    expect(at(shade(sprite, [0, 1]), 1)).toBe(COLORS[0])
  })
})

describe('renk teorisi', () => {
  it('bütün tonlar düzene oturur, griler ve parlaklıklar kalır', () => {
    const base = COLORS[0]
    for (const harmony of HARMONY_IDS) {
      const allowed = HARMONIES[harmony].map((angle) => toLch(hsvToRgb({ h: (rgbToHsv(base).h + angle) % 360, s: 1, v: 1 })).h)
      const change = harmonizer({ harmony, base, strength: 100 })
      for (const color of COLORS.slice(0, 4)) {
        const after = change(color)
        // Parlaklık korunurken HSV tonu biraz kayabilir; gözün gördüğü tona bakılır.
        const hue = toLch(after).h
        expect(Math.min(...allowed.map((angle) => Math.abs(hueDistance(hue, angle + 360))))).toBeLessThan(3)
        expect(Math.abs(light(after) - light(color))).toBeLessThan(0.01)
      }
      expect(change(COLORS[4])).toBe(COLORS[4])
      expect(change(0)).toBe(0)
      expect(change(base)).toBe(base)
    }
  })

  it('RGB, paletli ve tek cel üzerinde çalışır', () => {
    const options = { harmony: 'monochrome', base: COLORS[2], strength: 100 } as const
    const rgb = harmonize(strip(COLORS), options)
    const indexed = harmonize(strip(COLORS, 'indexed'), options)
    expect(COLORS.map((_, x) => at(rgb, x))).toEqual(COLORS.map((_, x) => at(indexed, x)))
    expect(indexed.palette[0]).toBe(0)
    const gray = strip([0xff80], 'grayscale')
    expect(harmonize(gray, options)).toBe(gray)
    const sprite = { ...strip(COLORS), selection: Mask.rect({ x: 1, y: 0, width: 1, height: 1 }) }
    const cel = harmonize(sprite, options, { layerId: sprite.layers[0].id, frameId: sprite.frames[0].id })
    expect([at(cel, 0), at(cel, 1)]).toEqual([COLORS[0], at(rgb, 1)])
    expect(cel.palette).toBe(sprite.palette)
  })

  it('baskın renk griye bakmaz', () => {
    expect(dominantColor(strip([COLORS[4], COLORS[4], COLORS[4], COLORS[2]]))).toBe(COLORS[2])
    expect(dominantColor(strip([COLORS[4]]))).toBeNull()
  })

  it('komut tek adımda geri alınır, renkler palete bir kez eklenir', async () => {
    const { workspace, runner } = testContext()
    workspace.open(strip(COLORS), 'yeni')
    const document = workspace.active!
    await runner.run('sprite.harmony', { harmony: 'complementary', base: COLORS[0], strength: 100, scope: 'all' })
    expect(at(document.sprite, 1)).not.toBe(COLORS[1])
    await runner.run('edit.undo')
    expect(at(document.sprite, 1)).toBe(COLORS[1])
    const { length } = document.sprite.palette
    await runner.run('palette.addColors', { colors: [rgba(1, 2, 3), rgba(1, 2, 3), rgba(4, 5, 6, 10)] })
    expect(document.sprite.palette.slice(length)).toEqual([rgba(1, 2, 3), rgba(4, 5, 6)])
  })
})

describe('sayfa sırası', () => {
  it('sayfalar yer değiştirir, çoğaltılır ve diğerleri kapanır', async () => {
    const { workspace, runner } = testContext()
    for (let i = 1; i <= 3; i++) workspace.open(createSprite({ width: i, height: 1, colorMode: 'rgb' }, 'K'), 'yeni')
    const order = () => workspace.documents.map(({ sprite }) => sprite.width)
    const [first] = workspace.documents
    workspace.move(first.id, 3)
    expect(order()).toEqual([2, 3, 1])
    workspace.move(first.id, 0)
    expect(order()).toEqual([1, 2, 3])
    workspace.activate(first.id)
    await runner.run('file.moveRight')
    expect(order()).toEqual([2, 1, 3])
    await runner.run('file.next')
    expect(workspace.active!.sprite.width).toBe(3)
    await runner.run('file.duplicate')
    expect(order()).toEqual([2, 1, 3, 3])
    expect(workspace.active).toBe(workspace.documents[3])
  })
})
