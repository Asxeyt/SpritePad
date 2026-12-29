import { alpha, blue, green, red, rgba } from '../core/color'
import type { Palette } from '../core/palette'
import type { Sprite } from '../core/sprite'
import { UserError } from '../i18n/user-error'
import { Reader, Writer } from './binary'
import { checkSize, indexColors, isOpaque, spriteFromColors, spriteFromIndexes, type Picture } from './pictures'

export const isBmp = (bytes: Uint8Array): boolean => bytes.length > 26 && bytes[0] === 0x42 && bytes[1] === 0x4d

const COMPRESSION = { none: 0, rle8: 1, rle4: 2, masks: 3, alphaMasks: 6 }

export function decodeBmp(bytes: Uint8Array, layerName: string): Sprite {
  if (!isBmp(bytes)) throw new UserError('error.damaged')
  const file = new Reader(bytes)
  file.position = 10
  const pixelStart = file.u32()
  const headerSize = file.u32()
  // 12 baytlık eski başlıkta boyutlar iki baytlıktır, sonrası yoktur.
  const isOld = headerSize === 12
  const width = isOld ? file.u16() : file.i32()
  const signedHeight = isOld ? file.i16() : file.i32()
  const height = Math.abs(signedHeight)
  checkSize(width, height)
  file.skip(2)
  const bits = file.u16()
  const compression = isOld ? COMPRESSION.none : file.u32()
  let colorCount = 0
  if (!isOld) {
    file.skip(12)
    colorCount = file.u32()
    file.skip(4)
  }
  const hasMasks = compression === COMPRESSION.masks || compression === COMPRESSION.alphaMasks
  let masks = bits === 16 ? [0x7c00, 0x3e0, 0x1f, 0] : [0xff0000, 0xff00, 0xff, 0]
  if (hasMasks) {
    masks = [file.u32(), file.u32(), file.u32(), 0]
    if (headerSize >= 56 || compression === COMPRESSION.alphaMasks) masks[3] = file.u32()
  }
  const isFlipped = signedHeight > 0
  const rowOf = (y: number): number => (isFlipped ? height - 1 - y : y)

  if (bits <= 8) {
    file.position = 14 + headerSize
    const count = Math.min(colorCount || 1 << bits, 256)
    const palette = Array.from({ length: count }, () => {
      const [b, g, r] = [file.u8(), file.u8(), file.u8()]
      if (!isOld) file.skip(1)
      return rgba(r, g, b)
    })
    file.position = pixelStart
    const indexes = compression === COMPRESSION.rle8 || compression === COMPRESSION.rle4
      ? readRuns(file, width, height, compression === COMPRESSION.rle4)
      : readPacked(file, width, height, bits)
    return spriteFromIndexes({ width, height, palette }, layerName, (x, y) => indexes[rowOf(y) * width + x])
  }

  if (![16, 24, 32].includes(bits) || (compression !== COMPRESSION.none && !hasMasks)) throw new UserError('error.damaged')
  const channels = masks.map(channelReader)
  const colors = new Uint32Array(width * height)
  const rowBytes = Math.ceil((width * bits) / 32) * 4
  file.position = pixelStart
  let hasAlpha = false
  // Maske yoksa 32 bitlik dosyada dördüncü baytın saydamlık olup olmadığı içerikten anlaşılır.
  const readsAlpha = masks[3] !== 0 || (bits === 32 && !hasMasks)
  for (let y = 0; y < height; y++) {
    const row = new Reader(file.take(rowBytes))
    for (let x = 0; x < width; x++) {
      const value = bits === 16 ? row.u16() : bits === 32 ? row.u32() : row.u8() | (row.u8() << 8) | (row.u8() << 16)
      const a = masks[3] !== 0 ? channels[3](value) : value >>> 24
      if (readsAlpha && a !== 0) hasAlpha = true
      colors[rowOf(y) * width + x] = rgba(channels[0](value), channels[1](value), channels[2](value), readsAlpha ? a : 255)
    }
  }
  if (!hasAlpha) colors.forEach((color, i) => (colors[i] = (color | 0xff000000) >>> 0))
  return spriteFromColors({ width, height, colors }, layerName)
}

/** Maskenin gösterdiği bitleri 0-255 arasına yayar. */
function channelReader(mask: number): (value: number) => number {
  if (mask === 0) return () => 0
  const shift = 31 - Math.clz32(mask & -mask)
  const max = mask >>> shift
  return (value) => Math.round((((value & mask) >>> shift) * 255) / max)
}

function readPacked(file: Reader, width: number, height: number, bits: number): Uint8Array {
  const indexes = new Uint8Array(width * height)
  const rowBytes = Math.ceil((width * bits) / 32) * 4
  const mask = (1 << bits) - 1
  for (let y = 0; y < height; y++) {
    const row = file.take(rowBytes)
    for (let x = 0; x < width; x++) {
      const bit = x * bits
      indexes[y * width + x] = (row[bit >> 3] >> (8 - bits - (bit & 7))) & mask
    }
  }
  return indexes
}

function readRuns(file: Reader, width: number, height: number, isHalf: boolean): Uint8Array {
  const indexes = new Uint8Array(width * height)
  let x = 0
  let y = 0
  const put = (index: number): void => {
    if (x < width && y < height) indexes[y * width + x] = index
    x++
  }
  while (file.remaining >= 2) {
    const count = file.u8()
    const value = file.u8()
    if (count > 0) {
      for (let i = 0; i < count; i++) put(isHalf ? (i % 2 === 0 ? value >> 4 : value & 15) : value)
    } else if (value === 0) {
      x = 0
      y++
    } else if (value === 1) {
      break
    } else if (value === 2) {
      x += file.u8()
      y += file.u8()
    } else {
      const size = isHalf ? Math.ceil(value / 2) : value
      const data = file.take(size)
      for (let i = 0; i < value; i++) put(isHalf ? (i % 2 === 0 ? data[i >> 1] >> 4 : data[i >> 1] & 15) : data[i])
      if (size % 2 === 1 && file.remaining > 0) file.skip(1)
    }
  }
  return indexes
}

/** Saydamlık varsa 32, palet verildiyse ve renkler sığıyorsa 8, yoksa 24 bit yazar. */
export function encodeBmp(picture: Pick<Picture, 'width' | 'height' | 'colors'>, palette?: Palette): Uint8Array<ArrayBuffer> {
  const { width, height, colors } = picture
  const opaque = isOpaque(colors)
  const indexed = opaque && palette ? indexColors(colors, palette) : null
  const bits = indexed ? 8 : opaque ? 24 : 32
  const headerSize = opaque ? 40 : 124
  const table = indexed ? indexed.palette : []
  const pixelStart = 14 + headerSize + table.length * 4
  const rowBytes = Math.ceil((width * bits) / 32) * 4
  const file = new Writer().text('BM').u32(pixelStart + rowBytes * height, 0, pixelStart)
  file.u32(headerSize).i32(width, height).u16(1, bits).u32(opaque ? COMPRESSION.none : COMPRESSION.masks, rowBytes * height)
  file.i32(2835, 2835).u32(table.length, 0)
  if (!opaque) file.u32(0xff0000, 0xff00, 0xff, 0xff000000).text('BGRs').zeros(48).u32(4, 0, 0, 0)
  for (const color of table) file.u8(blue(color), green(color), red(color), 0)
  for (let y = height - 1; y >= 0; y--) {
    for (let x = 0; x < width; x++) {
      const at = y * width + x
      const color = colors[at]
      if (indexed) file.u8(indexed.indexes[at])
      else if (opaque) file.u8(blue(color), green(color), red(color))
      else file.u8(blue(color), green(color), red(color), alpha(color))
    }
    file.zeros(rowBytes - (width * bits) / 8)
  }
  return file.finish()
}
