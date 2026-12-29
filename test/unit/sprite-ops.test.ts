import { describe, expect, it } from 'vitest'
import { blend, BLEND_MODES } from '../../src/core/blend'
import { alpha, blue, green, red, rgba } from '../../src/core/color'
import { flattenLayers, mergeDown, toBackground, visibleContentBounds } from '../../src/core/compose'
import { Mask } from '../../src/core/mask'
import { colorAt } from '../../src/core/render'
import { flipSprite, resizeCanvas, rotateCell, rotateSprite, scaleSprite } from '../../src/core/sprite-ops'
import {
  drawOnCel, insertLayer, newImageLayer, spriteFromPixels, updateLayer, type Sprite,
} from '../../src/core/sprite'
import { tilePixel, type Tileset } from '../../src/core/tileset'
import { PixelImage } from '../../src/core/image'
import { picture } from './helpers'

const RED = rgba(255, 0, 0)
const BLUE = rgba(0, 0, 255)
const L: string[] = ['#...', '#...', '##..']
const sprite = spriteFromPixels({ width: 4, height: 3, colorMode: 'rgb' }, 'K', (x, y) => (L[y][x] === '#' ? RED : 0))

describe('sprite dönüşümleri', () => {
  it('döndürür ve çevirir', () => {
    expect(picture(rotateSprite(sprite, 1))).toEqual(['###', '#..', '...', '...'])
    expect(picture(rotateSprite(sprite, 3))).toEqual(['...', '...', '..#', '###'])
    expect(picture(rotateSprite(sprite, 2))).toEqual(['..##', '...#', '...#'])
    expect(picture(flipSprite(sprite, 'horizontal'))).toEqual(['...#', '...#', '..##'])
    expect(picture(flipSprite(sprite, 'vertical'))).toEqual(['##..', '#...', '#...'])
  })

  it('seçim de birlikte döner', () => {
    const selected: Sprite = { ...sprite, selection: Mask.rect({ x: 0, y: 1, width: 3, height: 1 }) }
    expect(rotateSprite(selected, 1).selection?.bounds).toEqual({ x: 1, y: 0, width: 1, height: 3 })
    expect(flipSprite(selected, 'horizontal').selection?.bounds).toEqual({ x: 1, y: 1, width: 3, height: 1 })
  })

  it('tuval küçülüp büyüyünce dışarıda kalan çizim geri gelir', () => {
    const small = resizeCanvas(sprite, { x: 1, y: 1, width: 2, height: 2 }, 0)
    expect(picture(small)).toEqual(['..', '#.'])
    expect(picture(resizeCanvas(small, { x: -1, y: -1, width: 4, height: 3 }, 0))).toEqual(L)
  })

  it('arka plan büyüyen tuvali doldurur', () => {
    const background = toBackground(sprite, sprite.layers[0].id, BLUE)
    const wide = resizeCanvas(background, { x: -1, y: 0, width: 6, height: 3 }, RED)
    const row = (y: number) => [0, 1, 2, 5].map((x) => colorAt(wide, wide.frames[0].id, { x, y }))
    expect(row(0)).toEqual([RED, RED, BLUE, RED])
  })

  it('keskin ölçekleme pikselleri çoğaltır, yumuşak ölçekleme karıştırır', () => {
    const double = scaleSprite(sprite, 8, 6, 'nearest')
    expect(picture(double)[5]).toBe('####....')
    expect(picture(scaleSprite(double, 4, 3, 'nearest'))).toEqual(L)
    const half = scaleSprite(sprite, 2, 3, 'smooth')
    expect(alpha(colorAt(half, half.frames[0].id, { x: 0, y: 0 }))).toBe(128)
    expect(red(colorAt(half, half.frames[0].id, { x: 0, y: 0 }))).toBe(255)
  })

  it('içeriğin sınırlarını bulur', () => {
    expect(visibleContentBounds(sprite)).toEqual({ x: 0, y: 0, width: 2, height: 3 })
  })
})

describe('karo çevirme', () => {
  it('rotateCell karoyu gerçekten döndürür', () => {
    const image = PixelImage.from(3, 6, 'rgb', (x, y) => (y < 3 ? 0 : (y - 3) * 3 + x + 1))
    const tileset = { id: 1, name: '', tileWidth: 3, tileHeight: 3, image, baseIndex: 1 } satisfies Tileset
    const read = (cell: number) => Array.from({ length: 9 }, (_, i) => tilePixel(tileset, cell, i % 3, Math.floor(i / 3), 0))
    // Her çevirme bileşiminden sonra bir çeyrek dönüş, pikselleri elle döndürmekle aynı olmalı.
    for (const flags of [0, 1, 2, 3, 4, 5, 6, 7]) {
      const cell = ((flags * 0x20000000) | 1) >>> 0
      const before = read(cell)
      const expected = Array.from({ length: 9 }, (_, i) => before[(2 - (i % 3)) * 3 + Math.floor(i / 3)])
      expect(read(rotateCell(cell, 1)), `bayrak ${flags}`).toEqual(expected)
    }
  })
})

describe('katman birleştirme', () => {
  const layerId = sprite.nextId
  const two = drawOnCel(
    insertLayer(sprite, newImageLayer(layerId, 'Üst'), sprite.layers[0].id), layerId, sprite.frames[0].id,
    (draft) => draft.setPixel(0, 0, rgba(0, 0, 255, 100)),
  )
  const look = (item: Sprite) => Array.from({ length: 12 }, (_, i) => colorAt(item, item.frames[0].id, { x: i % 4, y: Math.floor(i / 4) }))

  it('birleştirmek ve tek katmana indirmek görünümü değiştirmez', () => {
    const faded = updateLayer(two, layerId, { opacity: 180, blendMode: 'multiply' })
    const merged = mergeDown(faded, layerId)
    expect(merged.sprite.layers).toHaveLength(1)
    expect(look(merged.sprite)).toEqual(look(faded))
    expect(look(flattenLayers(faded, 'F').sprite)).toEqual(look(faded))
  })
})

describe('karışım modları', () => {
  it('bilinen değerler', () => {
    const [under, over] = [rgba(200, 100, 50), rgba(100, 200, 50)]
    const result = (mode: (typeof BLEND_MODES)[number]) => {
      const color = blend(mode, under, over, 255)
      return [red(color), green(color), blue(color)]
    }
    expect(result('normal')).toEqual([100, 200, 50])
    expect(result('multiply')).toEqual([78, 78, 10])
    expect(result('screen')).toEqual([222, 222, 90])
    expect(result('darken')).toEqual([100, 100, 50])
    expect(result('lighten')).toEqual([200, 200, 50])
    expect(result('difference')).toEqual([100, 100, 0])
    expect(result('addition')).toEqual([255, 255, 100])
    expect(result('subtract')).toEqual([100, 0, 0])
  })

  it('saydam zeminde her mod kaynak rengi verir, saydam kaynak hiçbir şeyi değiştirmez', () => {
    for (const mode of BLEND_MODES) {
      expect(blend(mode, 0, RED, 255), mode).toBe(RED)
      expect(blend(mode, BLUE, 0, 255), mode).toBe(BLUE)
      expect(blend(mode, BLUE, RED, 0), mode).toBe(BLUE)
    }
  })
})
