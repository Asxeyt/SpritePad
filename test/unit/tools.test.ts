import { describe, expect, it } from 'vitest'
import { rgba } from '../../src/core/color'
import type { ColorMode } from '../../src/core/image'
import { changedArea, colorAt, renderFrame } from '../../src/core/render'
import { createSprite, type Sprite } from '../../src/core/sprite'
import { beginGesture, NO_MODIFIERS, type DrawingTool, type DrawOptions } from '../../src/core/tools'
import { picture } from './helpers'

const RED = rgba(255, 0, 0)
const options: DrawOptions = {
  color: RED, eraseColor: rgba(255, 255, 255), brush: { size: 1, shape: 'square' }, pixelPerfect: false, tolerance: 0, contiguous: true,
}
const blank = (width = 6, height = 5, colorMode: ColorMode = 'rgb') =>
  createSprite({ width, height, colorMode }, 'K')
const target = (sprite: Sprite) => ({
  sprite, layerId: sprite.layers[0].id, frameId: sprite.frames[0].id,
})

function stroke(
  sprite: Sprite, tool: DrawingTool, points: [number, number][], changes: Partial<DrawOptions> = {},
  modifiers = NO_MODIFIERS,
): Sprite {
  const [first, ...rest] = points.map(([x, y]) => ({ x, y }))
  const gesture = beginGesture(tool, target(sprite), { ...options, ...changes }, first)
  for (const point of rest) gesture.move(point, modifiers)
  return gesture.sprite
}
const at = (sprite: Sprite, x: number, y: number) => colorAt(sprite, sprite.frames[0].id, { x, y })

describe('kalem ve silgi', () => {
  it('hızlı harekette aradaki pikselleri doldurur', () => {
    expect(picture(stroke(blank(), 'pencil', [[0, 0], [5, 0], [5, 4]])))
      .toEqual(['######', '.....#', '.....#', '.....#', '.....#'])
  })

  it('Pixel Perfect fazladan köşeleri siler, gerçek köşeyi korur', () => {
    const stairs: [number, number][] = [[0, 0], [1, 0], [1, 1], [2, 1], [2, 2], [3, 2]]
    expect(picture(stroke(blank(4, 3), 'pencil', stairs))).toEqual(['##..', '.##.', '..##'])
    expect(picture(stroke(blank(4, 3), 'pencil', stairs, { pixelPerfect: true })))
      .toEqual(['#...', '.#..', '..##'])
  })

  it('Pixel Perfect kalın fırçayı değiştirmez', () => {
    const thick = { brush: { size: 3, shape: 'square' } as const }
    const path: [number, number][] = [[1, 1], [2, 1], [2, 2], [3, 3]]
    expect(picture(stroke(blank(), 'pencil', path, { ...thick, pixelPerfect: true })))
      .toEqual(picture(stroke(blank(), 'pencil', path, thick)))
  })

  it.each([false, true])('yarı saydam renk aynı harekette üst üste binmez (pixelPerfect: %s)', (pixelPerfect) => {
    const half = rgba(255, 0, 0, 128)
    const once = stroke(blank(), 'pencil', [[0, 0], [4, 0], [0, 0], [4, 0]], { color: half, pixelPerfect })
    for (let x = 0; x < 5; x++) expect(at(once, x, 0)).toBe(half)
    const twice = stroke(once, 'pencil', [[0, 0]], { color: half, pixelPerfect })
    expect(at(twice, 0, 0)).toBe(rgba(255, 0, 0, 192))
  })

  it('silgi pikseli tümüyle boşaltır', () => {
    for (const mode of ['rgb', 'indexed', 'grayscale'] as const) {
      const drawn = stroke(blank(6, 5, mode), 'pencil', [[0, 0], [5, 0]])
      expect(picture(stroke(drawn, 'eraser', [[1, 0], [2, 0]]))[0]).toBe('#..###')
    }
  })

  it('tuvalin dışına taşan fırça diğer kenardan çıkmaz', () => {
    const drawn = stroke(blank(), 'pencil', [[5, 2]], { brush: { size: 3, shape: 'square' } })
    expect(picture(drawn)).toEqual(['......', '....##', '....##', '....##', '......'])
  })

  it('son noktadan düz çizgi başlatır', () => {
    const sprite = blank()
    const gesture = beginGesture('pencil', target(sprite), options, { x: 5, y: 0 }, { x: 0, y: 0 })
    expect(picture(gesture.sprite)[0]).toBe('######')
  })
})

describe('şekiller', () => {
  it('sürüklerken önceki boyutun izi kalmaz', () => {
    expect(picture(stroke(blank(), 'rectangle', [[0, 0], [5, 4], [2, 2]])))
      .toEqual(['###...', '#.#...', '###...', '......', '......'])
  })

  it('kare ve merkezden çizim', () => {
    expect(picture(stroke(blank(), 'filledRectangle', [[0, 0], [2, 1]], {}, { constrain: true, fromCenter: false })))
      .toEqual(['###...', '###...', '###...', '......', '......'])
    expect(picture(stroke(blank(), 'filledRectangle', [[2, 2], [3, 3]], {}, { constrain: false, fromCenter: true })))
      .toEqual(['......', '.###..', '.###..', '.###..', '......'])
  })

  it('boşluk tuşuyla şekil boyutu değişmeden taşınır', () => {
    const sprite = blank()
    const gesture = beginGesture('rectangle', target(sprite), options, { x: 0, y: 0 })
    gesture.move({ x: 1, y: 1 }, NO_MODIFIERS)
    gesture.shift(3, 2)
    expect(picture(gesture.sprite)).toEqual(['......', '......', '...##.', '...##.', '......'])
  })
})

describe('boya kovası', () => {
  const walled = stroke(blank(), 'line', [[2, 0], [2, 4]])

  it('sınırda durur, çaprazdan sızmaz', () => {
    expect(picture(stroke(walled, 'bucket', [[0, 0]]))[0]).toBe('###...')
    const diagonal = stroke(blank(4, 4), 'line', [[0, 3], [3, 0]])
    expect(picture(stroke(diagonal, 'bucket', [[0, 0]]))).toEqual(['####', '###.', '##..', '#...'])
  })

  it('bitişik olmayan modda her yerdeki aynı rengi boyar', () => {
    const blue = rgba(0, 0, 255)
    const filled = stroke(walled, 'bucket', [[0, 0]], { color: blue, contiguous: false })
    expect([at(filled, 0, 0), at(filled, 2, 0), at(filled, 5, 4)]).toEqual([blue, RED, blue])
  })

  it('toleransa giren yakın renkleri de boyar', () => {
    const near = stroke(stroke(blank(3, 1), 'pencil', [[0, 0]], { color: rgba(100, 0, 0) }), 'pencil',
      [[1, 0]], { color: rgba(110, 0, 0) })
    const filled = (tolerance: number) => at(stroke(near, 'bucket', [[0, 0]], { tolerance }), 1, 0)
    expect(filled(9)).toBe(rgba(110, 0, 0))
    expect(filled(10)).toBe(RED)
  })

  it('aynı renkle doldurmak hiçbir şeyi değiştirmez', () => {
    const filled = stroke(blank(), 'bucket', [[0, 0]])
    expect(stroke(filled, 'bucket', [[3, 3]])).toBe(filled)
  })
})

describe('renk modları', () => {
  it('Indexed modda paletteki en yakın rengi kullanır', () => {
    const sprite = blank(2, 1, 'indexed')
    const drawn = stroke(sprite, 'pencil', [[0, 0]], { color: rgba(0xc0, 0x40, 0x40) })
    expect(at(drawn, 0, 0)).toBe(rgba(0xc8, 0x44, 0x3c))
  })

  it('gri tonda rengin parlaklığını kullanır', () => {
    const drawn = stroke(blank(2, 1, 'grayscale'), 'pencil', [[0, 0]], { color: rgba(0, 255, 0) })
    expect(at(drawn, 0, 0)).toBe(rgba(182, 182, 182))
  })
})

it('changedArea değişen her pikseli kapsar', () => {
  // Rastgele çizimlerde: yalnızca bildirilen alanı yenilemek, tamamını çizmekle aynı sonucu vermeli.
  let seed = 7
  const random = (max: number) => (seed = (seed * 48271) % 2147483647) % max
  let sprite = blank(200, 150)
  const frame = sprite.frames[0].id
  const screen = renderFrame(sprite, frame)
  for (let i = 0; i < 40; i++) {
    const tool = (['pencil', 'eraser', 'line', 'ellipse', 'bucket'] as const)[random(5)]
    const next = stroke(sprite, tool, [[random(200), random(150)], [random(200), random(150)]],
      { color: rgba(random(256), random(256), random(256), 255), brush: { size: 1 + random(9), shape: 'circle' } })
    const area = changedArea(sprite, next, frame)
    if (area) {
      const part = renderFrame(next, frame, area)
      for (let y = 0; y < area.height; y++) {
        screen.set(part.subarray(y * area.width * 4, (y + 1) * area.width * 4),
          ((area.y + y) * 200 + area.x) * 4)
      }
    }
    expect(Buffer.compare(Buffer.from(screen.buffer), Buffer.from(renderFrame(next, frame).buffer))).toBe(0)
    sprite = next
  }
})
