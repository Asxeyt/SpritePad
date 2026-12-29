import { describe, expect, it } from 'vitest'
import { rgba } from '../../src/core/color'
import type { ColorMode } from '../../src/core/image'
import { renderFrame } from '../../src/core/render'
import {
  addFrame, celLayers, createSprite, drawOnCel, duplicateFrames, duplicateLayer, findLayer, getCel, getImage,
  groupLayer, insertLayer, isLinked, linkCel, moveCel, moveFrames, moveLayer, newGroupLayer, newImageLayer,
  removeFrames, removeLayer, reverseFrames, ungroupLayer, unlinkCel, updateLayer, MAX_SPRITE_SIZE, type Sprite,
} from '../../src/core/sprite'

const RED = rgba(255, 0, 0)
const BLUE = rgba(0, 0, 255)

function setup(colorMode: ColorMode = 'rgb') {
  const sprite = createSprite({ width: 4, height: 4, colorMode }, 'Katman 1')
  return { sprite, layer: sprite.layers[0].id, frame: sprite.frames[0].id }
}

const dot = (sprite: Sprite, layer: number, frame: number, value: number, x = 0, y = 0): Sprite =>
  drawOnCel(sprite, layer, frame, (draft) => draft.setPixel(x, y, value))

/** Katmanı veya grubu en üste ekler; parent verilirse o grubun içine. */
function addLayer(sprite: Sprite, type: 'image' | 'group', name: string, parent?: number) {
  const layerId = sprite.nextId
  const added = insertLayer(sprite, type === 'group' ? newGroupLayer(layerId, name) : newImageLayer(layerId, name), sprite.layers.at(-1)!.id)
  return { sprite: parent === undefined ? added : moveLayer(added, layerId, parent, 'into'), layerId }
}

function pixel(sprite: Sprite, frame: number, x = 0, y = 0): number[] {
  const at = (y * sprite.width + x) * 4
  return [...renderFrame(sprite, frame).slice(at, at + 4)]
}

describe('sprite', () => {
  it.each([0, -1, 1.5, NaN, MAX_SPRITE_SIZE + 1])('geçersiz boyutu reddeder: %s', (width) => {
    expect(() => createSprite({ width, height: 4, colorMode: 'rgb' }, 'K')).toThrow(RangeError)
  })

  it('grup içine katman ekler ve grubu içindekilerle siler', () => {
    const { sprite, layer, frame } = setup()
    const group = addLayer(sprite, 'group', 'Grup')
    const inner = addLayer(group.sprite, 'image', 'İç', group.layerId)
    const drawn = dot(inner.sprite, inner.layerId, frame, RED)
    expect(celLayers(drawn.layers).map((item) => item.id)).toEqual([layer, inner.layerId])

    const removed = removeLayer(drawn, group.layerId)
    expect(findLayer(removed.layers, inner.layerId)).toBeUndefined()
    expect(removed.cels.size).toBe(0)
    expect(removed.images.size).toBe(0)
  })

  it('son katmanı ve son kareyi sildirmez', () => {
    const { sprite, layer } = setup()
    expect(() => removeLayer(sprite, layer)).toThrow()
    expect(() => removeFrames(sprite, 0)).toThrow()
  })

  it('bağlı cel’e çizince iki kare de değişir, kare silinince görüntü kalır', () => {
    const { sprite, layer, frame } = setup()
    const second = addFrame(dot(sprite, layer, frame, RED))
    const linked = linkCel(second.sprite, layer, frame, second.frameId)
    const drawn = dot(linked, layer, second.frameId, BLUE)
    expect(pixel(drawn, frame)).toEqual([0, 0, 255, 255])
    expect(pixel(drawn, second.frameId)).toEqual([0, 0, 255, 255])

    const removed = removeFrames(drawn, 0)
    expect(removed.images.size).toBe(1)
    expect(pixel(removed, second.frameId)).toEqual([0, 0, 255, 255])
  })

  it('bir şey değişmezse aynı sprite’ı döndürür', () => {
    const { sprite, layer, frame } = setup()
    const drawn = dot(sprite, layer, frame, RED)
    expect(dot(drawn, layer, frame, RED)).toBe(drawn)
    expect(drawOnCel(sprite, layer, frame, () => {})).toBe(sprite)
    expect(updateLayer(sprite, layer, { visible: true })).toBe(sprite)
    expect(getCel(sprite, layer, frame)).toBeUndefined()
  })
})

describe('katman ağacı', () => {
  const names = (sprite: Sprite): string =>
    sprite.layers.map((layer) => (layer.type === 'group' ? `${layer.name}(${layer.children.map((c) => c.name).join(' ')})` : layer.name)).join(' ')

  function three() {
    const { sprite, layer } = setup()
    const b = addLayer(sprite, 'image', 'B')
    const c = addLayer(b.sprite, 'image', 'C')
    return { sprite: updateLayer(c.sprite, layer, { name: 'A' }), a: layer, b: b.layerId, c: c.layerId }
  }

  it('taşır, gruplar, dağıtır', () => {
    const { sprite, a, b, c } = three()
    expect(names(sprite)).toBe('A B C')
    expect(names(moveLayer(sprite, c, a, 'below'))).toBe('C A B')
    expect(names(moveLayer(sprite, a, b, 'above'))).toBe('B A C')
    const group = groupLayer(sprite, b, 'G')
    const both = moveLayer(group.sprite, c, group.layerId, 'into')
    expect(names(both)).toBe('A G(B C)')
    expect(names(ungroupLayer(both, group.layerId))).toBe('A B C')
  })

  it('grup kendi içine taşınamaz', () => {
    const { sprite, b } = three()
    const outer = groupLayer(sprite, b, 'Dış')
    const inner = groupLayer(outer.sprite, b, 'İç')
    expect(moveLayer(inner.sprite, outer.layerId, inner.layerId, 'into')).toBe(inner.sprite)
  })

  it('çoğaltılan katman asıldan bağımsızdır', () => {
    const { sprite, layer, frame } = setup()
    const copy = duplicateLayer(dot(sprite, layer, frame, RED), layer, 'Kopya')
    const drawn = dot(copy.sprite, copy.layerId, frame, BLUE)
    expect(getImage(drawn, getCel(drawn, layer, frame)!.imageId).getPixel(0, 0)).toBe(RED)
  })
})

describe('kareler', () => {
  /** Her karede (kare numarası, 0) noktası boyalı. */
  function strip(count: number) {
    let { sprite, layer } = setup()
    for (let i = 1; i < count; i++) sprite = addFrame(sprite, 100, i).sprite
    sprite.frames.forEach(({ id }, i) => (sprite = dot(sprite, layer, id, RED, i)))
    return { sprite, layer }
  }
  const order = (sprite: Sprite): number[] =>
    sprite.frames.map(({ id }) => [0, 1, 2, 3].findIndex((x) => pixel(sprite, id, x)[3] > 0))

  it('sırayı değiştirir, ters çevirir, siler', () => {
    const { sprite } = strip(4)
    expect(order(sprite)).toEqual([0, 1, 2, 3])
    expect(order(moveFrames(sprite, 0, 1, 4))).toEqual([2, 3, 0, 1])
    expect(order(moveFrames(sprite, 2, 3, 0))).toEqual([2, 3, 0, 1])
    expect(order(reverseFrames(sprite, 1, 3))).toEqual([0, 3, 2, 1])
    expect(order(removeFrames(sprite, 1, 2))).toEqual([0, 3])
  })

  it('çoğaltır; bağlı kopya birlikte, ayrılan kopya tek başına değişir', () => {
    const { sprite, layer } = strip(2)
    const linked = duplicateFrames(sprite, 0, 1, true)
    expect(order(linked)).toEqual([0, 1, 0, 1])
    const third = linked.frames[2].id
    expect(isLinked(linked, layer, third)).toBe(true)
    const alone = unlinkCel(linked, layer, third)
    expect(isLinked(alone, layer, third)).toBe(false)
    expect(pixel(dot(alone, layer, third, BLUE), alone.frames[0].id)).toEqual([255, 0, 0, 255])
    expect(isLinked(duplicateFrames(sprite, 0, 1), layer, sprite.frames[0].id)).toBe(false)
  })
})

describe('renderFrame', () => {
  it('renk modlarını RGBA’ya çevirir', () => {
    const grayscale = setup('grayscale')
    expect(pixel(dot(grayscale.sprite, grayscale.layer, grayscale.frame, 0x807f), grayscale.frame))
      .toEqual([127, 127, 127, 128])

    const indexed = setup('indexed')
    const drawn = dot(indexed.sprite, indexed.layer, indexed.frame, 7)
    expect(pixel(drawn, indexed.frame)).toEqual([0xc8, 0x44, 0x3c, 255])
    expect(pixel(drawn, indexed.frame, 1)).toEqual([0, 0, 0, 0])
  })

  it('üst katmanı saydamlığıyla alttakinin üzerine bindirir', () => {
    const { sprite, layer, frame } = setup()
    const top = addLayer(dot(sprite, layer, frame, RED), 'image', 'Üst')
    const drawn = dot(top.sprite, top.layerId, frame, BLUE)
    expect(pixel(drawn, frame)).toEqual([0, 0, 255, 255])
    expect(pixel(updateLayer(drawn, top.layerId, { opacity: 128 }), frame)).toEqual([127, 0, 128, 255])
    expect(pixel(updateLayer(drawn, top.layerId, { visible: false }), frame)).toEqual([255, 0, 0, 255])
  })

  it('yarı saydam iki pikseli doğru karıştırır', () => {
    const { sprite, layer, frame } = setup()
    const top = addLayer(dot(sprite, layer, frame, rgba(255, 0, 0, 128)), 'image', 'Üst')
    // Alfa: 128 + 128 - 64 = 192. Mavi payı: 128 / 192 = 2/3.
    expect(pixel(dot(top.sprite, top.layerId, frame, rgba(0, 0, 255, 128)), frame))
      .toEqual([85, 0, 170, 192])
  })

  it('gizli grubun içini çizmez', () => {
    const { sprite, frame } = setup()
    const group = addLayer(sprite, 'group', 'Grup')
    const inner = addLayer(group.sprite, 'image', 'İç', group.layerId)
    const drawn = dot(inner.sprite, inner.layerId, frame, RED)
    expect(pixel(drawn, frame)[3]).toBe(255)
    expect(pixel(updateLayer(drawn, group.layerId, { visible: false }), frame)[3]).toBe(0)
  })

  it('taşınan cel’in dışarıda kalan kısmını kırpar', () => {
    const { sprite, layer, frame } = setup()
    const drawn = dot(dot(sprite, layer, frame, RED, 0, 0), layer, frame, BLUE, 3, 3)
    const moved = moveCel(drawn, layer, frame, -2, -1)
    expect(pixel(moved, frame, 1, 2)).toEqual([0, 0, 255, 255])
    const opaque = new Uint32Array(renderFrame(moved, frame).buffer).filter((color) => color !== 0)
    expect(opaque).toHaveLength(1)
  })
})
