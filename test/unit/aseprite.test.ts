import { zlibSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { rgba } from '../../src/core/color'
import { PixelImage, type ColorMode } from '../../src/core/image'
import { renderFrame } from '../../src/core/render'
import {
  addFrame, celLayers, createSprite, drawOnCel, getCel, getImage, insertLayer, isLinked, linkCel, moveCel,
  newGroupLayer, newImageLayer, newTilemapLayer, putCel, updateCel, updateLayer, type Sprite,
} from '../../src/core/sprite'
import { createTileset, TILE_FLIP_X } from '../../src/core/tileset'
import { decodeAseprite, encodeAseprite } from '../../src/io/aseprite'
import { Writer } from '../../src/io/binary'

/** Sıra numaraları dosyada saklanmaz; kalan her şey aynı olmalı. */
function describeSprite(sprite: Sprite) {
  const layer = (item: Sprite['layers'][number]): unknown => {
    const { id: _id, ...rest } = item
    return item.type === 'group' ? { ...rest, children: item.children.map(layer) } : rest
  }
  const { width, height, colorMode, palette, transparentIndex, pixelRatio, frames } = sprite
  return {
    width, height, colorMode, palette, transparentIndex, pixelRatio,
    durations: frames.map(({ duration }) => duration),
    layers: sprite.layers.map(layer),
    tags: sprite.tags.map(({ id: _id, ...tag }) => tag),
    slices: sprite.slices.map(({ id: _id, ...slice }) => slice),
    pictures: frames.map(({ id }) => Buffer.from(renderFrame(sprite, id).buffer).toString('base64')),
    links: celLayers(sprite.layers).map(({ id }) => frames.map((frame) => isLinked(sprite, id, frame.id))),
  }
}

function rich(colorMode: ColorMode): Sprite {
  let sprite = createSprite({ width: 20, height: 12, colorMode }, 'Zemin')
  const [first] = sprite.frames
  const bottom = sprite.layers[0].id
  const value = { rgb: rgba(10, 200, 30, 140), grayscale: 0xc864, indexed: 5 }[colorMode]
  const dot = (layer: number, frame: number, x: number, y: number) =>
    (sprite = drawOnCel(sprite, layer, frame, (draft) => draft.setPixel(x, y, value)))
  dot(bottom, first.id, 3, 4)
  dot(bottom, first.id, 9, 7)
  const second = addFrame(sprite, 250)
  sprite = linkCel(second.sprite, bottom, first.id, second.frameId)
  const third = addFrame(sprite, 40)
  sprite = third.sprite

  const top = sprite.nextId
  sprite = insertLayer(sprite, newImageLayer(top, 'Üst ğüşi 🎨'), bottom)
  const group = { ...newGroupLayer(sprite.nextId, 'Grup', [newImageLayer(sprite.nextId + 1, 'İç')]), collapsed: true, note: 'grup notu' }
  sprite = insertLayer(sprite, group, top)
  sprite = { ...sprite, nextId: sprite.nextId + 2 }
  sprite = updateLayer(sprite, top, { opacity: 90, blendMode: 'overlay', locked: true, color: rgba(1, 2, 3) })
  dot(top, third.frameId, 0, 0)
  sprite = moveCel(sprite, top, third.frameId, -3, 2)
  sprite = updateCel(sprite, top, third.frameId, { opacity: 77, zIndex: -1 })
  dot(group.id + 1, first.id, 19, 11)
  return {
    ...sprite,
    transparentIndex: colorMode === 'indexed' ? 3 : 0,
    pixelRatio: { width: 2, height: 1 },
    tags: [
      { id: 90, name: 'yürü', from: 0, to: 1, direction: 'pingpong', repeat: 3, color: rgba(9, 8, 7) },
      { id: 91, name: 'dur', from: 2, to: 2, direction: 'reverse', repeat: 0, note: 'son' },
    ],
    slices: [
      { id: 92, name: 'düğme', keys: [
        { frame: 0, bounds: { x: 1, y: -2, width: 8, height: 6 }, center: { x: 2, y: 2, width: 3, height: 1 }, pivot: { x: 4, y: 5 } },
      ] },
    ],
  }
}

describe('.aseprite', () => {
  it.each(['rgb', 'grayscale', 'indexed'] as const)('kaydedip açınca hiçbir şey kaybolmaz: %s', (mode) => {
    const sprite = rich(mode)
    const opened = decodeAseprite(encodeAseprite(sprite))
    expect(describeSprite(opened)).toEqual(describeSprite(sprite))
    // İkinci kayıt da aynı baytları vermeli.
    expect(encodeAseprite(decodeAseprite(encodeAseprite(opened)))).toEqual(encodeAseprite(opened))
  })

  it('karo haritası ve tileset saklanır', () => {
    const base = createSprite({ width: 16, height: 8, colorMode: 'rgb' }, 'K')
    const tileset = {
      ...createTileset(7, 'Çim', 8, 8, 'rgb', 0), baseIndex: 1,
      image: PixelImage.from(8, 24, 'rgb', (x, y) => (y < 8 ? 0 : rgba(x * 20, y * 5, 40))),
    }
    const layer = newTilemapLayer(20, 'Harita', 7)
    let sprite: Sprite = insertLayer({ ...base, tilesets: [tileset], nextId: 30 }, layer, base.layers[0].id)
    const image = PixelImage.from(2, 1, 'tilemap', (x) => (x === 0 ? 1 : (2 | TILE_FLIP_X) >>> 0))
    sprite = putCel(sprite, 20, sprite.frames[0].id, { image })
    const opened = decodeAseprite(encodeAseprite(sprite))
    expect(describeSprite(opened)).toEqual(describeSprite(sprite))
    expect(opened.tilesets[0]).toMatchObject({ id: 7, name: 'Çim', tileWidth: 8, baseIndex: 1 })
    const map = opened.layers[1]
    const cel = getCel(opened, map.id, opened.frames[0].id)!
    expect(getImage(opened, cel.imageId).getPixel(1, 0)).toBe((2 | TILE_FLIP_X) >>> 0)
  })

  /** Belgeye göre elle kurulan dosya; yazıcının hatası okuyucuda gizlenmesin diye ondan bağımsızdır. */
  function handMade(): Uint8Array {
    const chunk = (type: number, body: Writer) => new Writer().u32(body.length + 6).u16(type).raw(body.finish()).finish()
    const layer = (name: string, flags: number, type: number, level: number) =>
      chunk(0x2004, new Writer().u16(flags, type, level, 0, 0, 0).u8(255, 0, 0, 0).string(name))
    const cel = (index: number, x: number, y: number, type: number) =>
      new Writer().u16(index).i16(x, y).u8(255).u16(type).i16(0).zeros(5)
    const frames = [
      [
        chunk(0x2007, new Writer().u16(1, 0).u32(0).zeros(8)),
        // Eski palet: 1 sırasından başlayan iki renk.
        chunk(0x0004, new Writer().u16(1).u8(1, 2, 255, 0, 0, 0, 0, 255)),
        layer('Grup', 1 | 2, 1, 0),
        layer('Alt', 1 | 2, 0, 1),
        chunk(0x2020, new Writer().u32(1 | 2).string('not').u8(4, 5, 6, 255)),
        layer('Üst', 2, 0, 0),
        chunk(0x2005, cel(1, 1, 0, 0).u16(2, 1).u8(1, 2)),
        chunk(0x2005, cel(2, 0, 1, 2).u16(1, 1).raw(zlibSync(new Uint8Array([2])))),
        chunk(0x9999, new Writer().u32(1, 2, 3)),
      ],
      [chunk(0x2005, cel(1, 0, 0, 1).u16(0))],
    ]
    const body = new Writer()
    frames.forEach((chunks, index) => {
      const size = chunks.reduce((sum, item) => sum + item.length, 16)
      body.u32(size).u16(0xf1fa, chunks.length, 50 + index).zeros(2).u32(0)
      for (const item of chunks) body.raw(item)
    })
    return new Writer()
      .u32(128 + body.length).u16(0xa5e0, 2, 3, 2, 8).u32(1).u16(100).u32(0, 0).u8(0, 0, 0, 0).u16(3)
      .u8(1, 1).i16(0, 0).u16(16, 16).zeros(84).raw(body.finish()).finish()
  }

  it('belgeye göre elle yazılmış dosyayı okur', () => {
    const sprite = decodeAseprite(handMade())
    expect(sprite).toMatchObject({ width: 3, height: 2, colorMode: 'indexed' })
    expect(sprite.frames.map(({ duration }) => duration)).toEqual([50, 51])
    expect(sprite.layers).toMatchObject([
      { type: 'group', name: 'Grup', children: [{ name: 'Alt', note: 'not', color: rgba(4, 5, 6) }] },
      { name: 'Üst', visible: false },
    ])
    const [first, second] = sprite.frames.map(({ id }) => [...new Uint32Array(renderFrame(sprite, id).buffer)])
    expect(first).toEqual([0, rgba(255, 0, 0), rgba(0, 0, 255), 0, 0, 0])
    expect(second).toEqual(first)
  })

  it('bozuk dosyada donmaz, anlaşılır hata verir', () => {
    const good = encodeAseprite(rich('rgb'))
    expect(() => decodeAseprite(good.subarray(0, 100))).toThrow('error.notAseprite')
    for (let size = 128; size < good.length; size += 7) {
      expect(() => decodeAseprite(good.slice(0, size)), `${size} bayt`).toThrow('error.damaged')
    }
    // Rastgele bozulan baytlar: ya açılır ya da bilinen bir hata verir.
    let seed = 11
    const random = (max: number) => (seed = (seed * 48271) % 2147483647) % max
    for (let i = 0; i < 400; i++) {
      const bad = good.slice()
      for (let j = 0; j < 3; j++) bad[random(bad.length)] = random(256)
      try {
        decodeAseprite(bad)
      } catch (error) {
        expect((error as Error).message, `deneme ${i}: ${(error as Error).stack}`).toMatch(/^error\./)
      }
    }
  })
})
