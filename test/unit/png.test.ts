import { encode, decode } from 'fast-png'
import { describe, expect, it } from 'vitest'
import { rgba } from '../../src/core/color'
import { colorAt, renderFrame } from '../../src/core/render'
import { spriteFromPixels, updateLayer, type Sprite } from '../../src/core/sprite'
import { UserError } from '../../src/i18n/user-error'
import { decodePng, encodePng } from '../../src/io/png'

const save = (sprite: Sprite) => encodePng(sprite, sprite.frames[0].id)
const pixels = (sprite: Sprite) => Buffer.from(renderFrame(sprite, sprite.frames[0].id).buffer)
const at = (sprite: Sprite, x: number, y = 0) => colorAt(sprite, sprite.frames[0].id, { x, y })

describe('PNG', () => {
  it('RGB çizimi yarı saydam piksellerle birlikte kayıpsız saklar', () => {
    const sprite = spriteFromPixels({ width: 70, height: 66, colorMode: 'rgb' }, 'K', (x, y) =>
      rgba((x * 7) % 256, (y * 5) % 256, (x * y) % 256, (x * 3 + y) % 256))
    const reopened = decodePng(save(sprite), 'K')
    expect(reopened.colorMode).toBe('rgb')
    expect(Buffer.compare(pixels(reopened), pixels(sprite))).toBe(0)
  })

  it('gri tonu gri ton olarak saklar', () => {
    const sprite = spriteFromPixels({ width: 16, height: 16, colorMode: 'grayscale' }, 'K',
      (x, y) => (y * 16 + x) | ((255 - x) << 8))
    const reopened = decodePng(save(sprite), 'K')
    expect(reopened.colorMode).toBe('grayscale')
    expect(Buffer.compare(pixels(reopened), pixels(sprite))).toBe(0)
  })

  it('Indexed paleti, sırasını ve ortadaki saydam rengi korur', () => {
    const palette = [rgba(9, 9, 9), rgba(1, 2, 3, 0), rgba(200, 0, 0, 120), rgba(0, 200, 0)]
    const sprite = spriteFromPixels(
      { width: 4, height: 1, colorMode: 'indexed', palette, transparentIndex: 1 }, 'K', (x) => x)
    const reopened = decodePng(save(sprite), 'K')
    expect(reopened).toMatchObject({ colorMode: 'indexed', palette, transparentIndex: 1 })
    expect([0, 1, 2, 3].map((x) => at(reopened, x))).toEqual([palette[0], 0, palette[2], palette[3]])
  })

  it('palete sığmayan yarı saydam katmanı RGB kaydeder', () => {
    const sprite = spriteFromPixels({ width: 2, height: 1, colorMode: 'indexed' }, 'K', () => 7)
    const faded = updateLayer(sprite, sprite.layers[0].id, { opacity: 128 })
    const reopened = decodePng(save(faded), 'K')
    expect(reopened.colorMode).toBe('rgb')
    expect(at(reopened, 0)).toBe(rgba(0xc8, 0x44, 0x3c, 128))
  })

  it.each([1, 2, 4] as const)('başka programların %s bitlik paletli dosyasını açar', (depth) => {
    const palette = [[10, 0, 0], [0, 20, 0], [0, 0, 30], [40, 40, 0]].slice(0, Math.min(4, 2 ** depth))
    const width = 5
    const data = new Uint8Array(Math.ceil((width * depth) / 8))
    const indexes = Array.from({ length: width }, (_, x) => x % palette.length)
    indexes.forEach((index, x) => {
      const bit = x * depth
      data[bit >> 3] |= index << (8 - depth - (bit & 7))
    })
    const sprite = decodePng(encode({ width, height: 1, data, depth, channels: 1, palette }), 'K')
    expect(sprite.colorMode).toBe('indexed')
    // Saydam rengi olmayan palete silgi için bir saydam sıra eklenir.
    expect(sprite.palette).toHaveLength(palette.length + 1)
    indexes.forEach((index, x) =>
      expect(at(sprite, x)).toBe(rgba(palette[index][0], palette[index][1], palette[index][2])))
  })

  it('16 bitlik ve alfasız dosyaları açar', () => {
    const deep = encode({ width: 2, height: 1, depth: 16, channels: 3, data: Uint16Array.of(65535, 0, 32896, 0, 0, 0) })
    expect(at(decodePng(deep, 'K'), 0)).toBe(rgba(255, 0, 128))
    const gray = encode({ width: 2, height: 1, channels: 1, data: Uint8Array.of(0, 200) })
    expect(at(decodePng(gray, 'K'), 1)).toBe(rgba(200, 200, 200))
  })

  it('kaydettiği dosyayı başka bir okuyucu da açar', () => {
    const sprite = spriteFromPixels({ width: 3, height: 2, colorMode: 'rgb' }, 'K', (x, y) => rgba(x, y, 5, 200))
    const png = decode(save(sprite), { checkCrc: true })
    expect([...png.data.slice(0, 8)]).toEqual([0, 0, 5, 200, 1, 0, 5, 200])
  })

  it('PNG olmayan, bozuk ve çok büyük dosyaları anlaşılır hatayla reddeder', () => {
    const good = save(spriteFromPixels({ width: 64, height: 64, colorMode: 'rgb' }, 'K', (x, y) => x * y))
    const huge = good.slice()
    new DataView(huge.buffer).setUint32(16, 50_000)
    const cases: [Uint8Array, string][] = [
      [new TextEncoder().encode('bu bir metin dosyası, PNG değil'), 'error.notPng'],
      [new Uint8Array(), 'error.notPng'],
      [good.slice(0, 60), 'error.damaged'],
      [huge, 'error.tooLarge'],
    ]
    for (const [bytes, key] of cases) {
      let caught: unknown
      try { decodePng(bytes, 'K') } catch (error) { caught = error }
      expect(caught).toBeInstanceOf(UserError)
      expect((caught as UserError).key).toBe(key)
    }
  })
})
