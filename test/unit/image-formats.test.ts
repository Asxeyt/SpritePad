import { describe, expect, it } from 'vitest'
import { rgba } from '../../src/core/color'
import { colorAt } from '../../src/core/render'
import { spriteFromPixels, type Sprite } from '../../src/core/sprite'
import { encodeBmp } from '../../src/io/bmp'
import { encodeFlc } from '../../src/io/flc'
import { decodeFile, FORMATS, losesContent } from '../../src/io/formats'
import { encodeJpg } from '../../src/io/jpg'
import { encodePcx } from '../../src/io/pcx'
import { spriteFromImages, renderPictures, type Picture } from '../../src/io/pictures'
import { encodeTga } from '../../src/io/tga'

const colorsOf = (sprite: Sprite, frame = 0): number[] =>
  Array.from({ length: sprite.width * sprite.height }, (_, i) =>
    colorAt(sprite, sprite.frames[frame].id, { x: i % sprite.width, y: Math.floor(i / sprite.width) }))
const picture = (width: number, height: number, at: (x: number, y: number) => number, duration = 100): Picture => ({
  width, height, duration, colors: Uint32Array.from({ length: width * height }, (_, i) => at(i % width, Math.floor(i / width))),
})
const open = (name: string, bytes: Uint8Array): Sprite => decodeFile(name, bytes, 'K')

/** Tek sayılı genişlik, uzun tekrarlar ve tek tek değişen renkler. */
const many = picture(37, 21, (x, y) => (y < 5 ? rgba(9, 9, 200) : rgba(x * 6, y * 12, (x * y) % 256)))
const few = picture(9, 5, (x, y) => [rgba(255, 0, 0), rgba(0, 255, 0), rgba(0, 0, 255)][(x + y) % 3])
const clear = picture(6, 4, (x, y) => (x === y ? 0 : rgba(200, 10, x * 20, x === 5 ? 128 : 255)))

describe.each([
  ['bmp', encodeBmp], ['tga', encodeTga], ['pcx', encodePcx],
] as const)('%s', (name, encode) => {
  it('çok renkli ve az renkli resimleri kayıpsız saklar', () => {
    for (const source of [many, few]) {
      const sprite = open(`a.${name}`, encode(source))
      expect([sprite.width, sprite.height]).toEqual([source.width, source.height])
      expect(colorsOf(sprite)).toEqual([...source.colors])
    }
  })
  it('eksik dosyada anlaşılır hata verir', () => {
    const bytes = encode(many)
    expect(() => open(`a.${name}`, bytes.subarray(0, bytes.length >> 1))).toThrow()
  })
})

it('bmp ve tga saydamlığı saklar', () => {
  for (const [name, encode] of [['a.bmp', encodeBmp], ['a.tga', encodeTga]] as const) {
    expect(colorsOf(open(name, encode(clear)))).toEqual([...clear.colors])
  }
})

it('indexed sprite’ın paleti bmp ve pcx’te sırasıyla kalır', () => {
  const palette = [0, rgba(1, 2, 3), rgba(200, 100, 50), rgba(7, 7, 7)]
  const sprite = spriteFromPixels({ width: 3, height: 1, colorMode: 'indexed', palette }, 'K', (x) => x + 1)
  for (const name of ['bmp', 'pcx'] as const) {
    const copy = open(`a.${name}`, FORMATS[name].encode(sprite, sprite.frames[0].id))
    expect(copy.colorMode).not.toBe('grayscale')
    expect(colorsOf(copy)).toEqual(palette.slice(1))
    if (name === 'bmp') expect(copy.palette.slice(1, 4)).toEqual(palette.slice(1))
  }
})

it('elle yazılmış eski bmp ve tga türleri okunur', () => {
  // 4 bit RLE: 1. satırda 4 kez (1,2), satır sonu; 2. satırda ham 3 piksel; bitiş.
  const rle = [0x04, 0x12, 0x00, 0x00, 0x00, 0x03, 0x21, 0x20, 0x00, 0x01]
  const colors = [[0, 0, 0], [0, 0, 255], [0, 255, 0]].flatMap((color) => [...color, 0])
  const u32 = (value: number): number[] => [value & 255, (value >> 8) & 255, (value >> 16) & 255, (value >>> 24) & 255]
  const header = [...u32(40), ...u32(4), ...u32(2), 1, 0, 4, 0, ...u32(2), ...u32(rle.length), ...u32(0), ...u32(0), ...u32(3), ...u32(0)]
  const bmp = Uint8Array.from([0x42, 0x4d, ...u32(54 + 12 + rle.length), ...u32(0), ...u32(66), ...header, ...colors, ...rle])
  const [none, red, green] = [rgba(0, 0, 0), rgba(255, 0, 0), rgba(0, 255, 0)]
  expect(colorsOf(open('a.bmp', bmp))).toEqual([green, red, green, none, red, green, red, green])

  const tga = Uint8Array.from([0, 0, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 0, 2, 0, 8, 0, 10, 20, 30, 40])
  const sprite = open('a.tga', tga)
  expect(sprite.colorMode).toBe('grayscale')
  expect(colorsOf(sprite)).toEqual([rgba(30, 30, 30), rgba(40, 40, 40), rgba(10, 10, 10), rgba(20, 20, 20)])
})

describe('jpg', () => {
  it('renkler gözle fark edilmeyecek kadar yakın kalır', () => {
    const smooth = picture(30, 19, (x, y) => rgba(x * 8, y * 13, 120))
    const sprite = open('a.jpg', encodeJpg(smooth, 95))
    expect([sprite.width, sprite.height]).toEqual([30, 19])
    const worst = Math.max(...colorsOf(sprite).map((color, i) =>
      Math.max(...[0, 8, 16].map((shift) => Math.abs(((color >> shift) & 255) - ((smooth.colors[i] >> shift) & 255))))))
    expect(worst).toBeLessThan(12)
    expect(encodeJpg(many, 20).length).toBeLessThan(encodeJpg(many, 95).length)
  })

  it('kalite uçlarında ve rastgele görüntüde bozulmaz', () => {
    let seed = 7
    const random = (): number => (seed = (seed * 16807) % 2147483647) & 255
    const noise = picture(33, 33, () => rgba(random(), random(), random()))
    for (const quality of [1, 50, 100]) expect(open('a.jpg', encodeJpg(noise, quality)).width).toBe(33)
    const best = colorsOf(open('a.jpg', encodeJpg(noise, 100)))
    const mean = best.reduce((sum, color, i) => sum + Math.abs((color & 255) - (noise.colors[i] & 255)), 0) / best.length
    expect(mean).toBeLessThan(3)
  })

  it('telefon fotoğrafının yönü düzeltilir', () => {
    const wide = encodeJpg(picture(16, 8, (x) => (x < 8 ? rgba(255, 255, 255) : rgba(0, 0, 0))), 95)
    // Exif: tek kayıt, yön = 6 (saat yönünde 90° döndür).
    const exif = [0x45, 0x78, 0x69, 0x66, 0, 0, 0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 1, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0]
    const file = Uint8Array.from([0xff, 0xd8, 0xff, 0xe1, 0, exif.length + 2, ...exif, ...wide.subarray(2)])
    const sprite = open('a.jpg', file)
    expect([sprite.width, sprite.height]).toEqual([8, 16])
    const colors = colorsOf(sprite)
    expect(colors[0] & 255).toBeGreaterThan(240)
    expect(colors.at(-1)! & 255).toBeLessThan(15)
  })
})

describe('flc', () => {
  it('kareler, renkler ve farklı süreler korunur', () => {
    const frames = [picture(20, 7, () => rgba(255, 0, 0), 100), picture(20, 7, (x) => rgba(x, 5, 5), 250), few20()]
    const sprite = open('a.flc', encodeFlc(frames))
    expect(sprite.frames.map(({ duration }) => duration)).toEqual([100, 250, 50])
    expect(frames.map((_, i) => colorsOf(sprite, i))).toEqual(frames.map(({ colors }) => [...colors]))
  })
  const few20 = () => picture(20, 7, (x, y) => (((x * 7) ^ (y * 3)) & 1 ? rgba(1, 2, 3) : rgba(250, 200, 100)), 50)

  it('256’dan çok renk azaltılır', () => {
    const sprite = open('a.flc', encodeFlc([picture(64, 64, (x, y) => rgba(x * 4, y * 4, 0))]))
    expect(new Set(colorsOf(sprite)).size).toBeLessThanOrEqual(256)
  })
})

it('biçime sığmayan içerik fark edilir', () => {
  const opaque = spriteFromImages([few], 'K')
  const holes = spriteFromImages([clear], 'K')
  const animated = spriteFromImages([few, { ...few, colors: few.colors.toReversed() }], 'K')
  expect(losesContent(opaque, FORMATS.bmp)).toBe(false)
  expect(losesContent(opaque, FORMATS.pcx)).toBe(false)
  expect(losesContent(opaque, FORMATS.jpg)).toBe(true)
  expect(losesContent(holes, FORMATS.pcx)).toBe(true)
  expect(losesContent(animated, FORMATS.tga)).toBe(true)
  expect(losesContent(animated, FORMATS.flc)).toBe(false)
  expect(renderPictures(animated)).toHaveLength(2)
})
