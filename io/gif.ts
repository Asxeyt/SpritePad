import { alpha, blue, green, red, rgba } from '../core/color'
import { nearestPaletteIndex } from '../core/pixel-color'
import type { Palette } from '../core/palette'
import { countColors, quantize, type Histogram } from '../core/quantize'
import type { Sprite } from '../core/sprite'
import { UserError } from '../i18n/user-error'
import { Reader, Writer } from './binary'
import { checkSize, spriteFromImages, type Picture } from './pictures'
import { lzwDecode, lzwEncode } from './lzw'

export const isGif = (bytes: Uint8Array): boolean =>
  bytes.length > 13 && String.fromCharCode(...bytes.subarray(0, 4)) === 'GIF8'

export interface GifOptions {
  /** Kapalıysa bir kez oynar ve durur. */
  readonly loops: boolean
}

/** Yarısından saydam pikseller GIF'te tümüyle saydam olur. */
const flattenAlpha = (colors: Uint32Array): Uint32Array =>
  colors.map((color) => (alpha(color) < 128 ? 0 : (color | 0xff000000) >>> 0))

/** Pikselleri paletle eşler; sıra 0 saydamdır. */
function indexPixels(colors: Uint32Array, palette: Palette): Uint8Array {
  const exact = new Map(palette.map((color, index) => [color, index + 1]))
  const entries = [0, ...palette]
  const indexes = new Uint8Array(colors.length)
  colors.forEach((color, i) => {
    if (color === 0) return
    let index = exact.get(color)
    if (index === undefined) exact.set(color, (index = nearestPaletteIndex(color, entries, 0)))
    indexes[i] = index
  })
  return indexes
}

const tableBits = (palette: Palette): number => Math.max(2, Math.ceil(Math.log2(palette.length + 1)))

function writeTable(file: Writer, palette: Palette, bits: number): void {
  file.u8(0, 0, 0)
  for (const color of palette) file.u8(red(color), green(color), blue(color))
  file.zeros(((1 << bits) - palette.length - 1) * 3)
}

/** Renkler tek palete sığarsa hiçbir renk değişmez; sığmazsa her kare kendi paletini alır. */
export function encodeGif(pictures: readonly Picture[], { loops }: GifOptions): Uint8Array<ArrayBuffer> {
  const { width, height } = pictures[0]
  const frames = pictures.map(({ colors, duration }) => ({ colors: flattenAlpha(colors), duration }))
  const all: Histogram = new Map()
  for (const { colors } of frames) countColors(colors, all)
  const shared = all.size <= 255 ? [...all.keys()] : null

  const file = new Writer().text('GIF89a').u16(width, height)
  const sharedBits = shared ? tableBits(shared) : 0
  file.u8(shared ? 0xf0 | (sharedBits - 1) : 0x70, 0, 0)
  if (shared) writeTable(file, shared, sharedBits)
  if (loops && frames.length > 1) file.u8(0x21, 0xff, 11).text('NETSCAPE2.0').u8(3, 1).u16(0).u8(0)

  // Süreler yüzde bir saniyeye yuvarlanır; yuvarlama farkı birikmesin diye toplam üzerinden hesaplanır.
  let elapsed = 0
  let written = 0
  for (const { colors, duration } of frames) {
    elapsed += duration
    const delay = Math.max(2, Math.round(elapsed / 10) - written)
    written += delay
    const palette = shared ?? quantize(countColors(colors), 255).map((color) => (color | 0xff000000) >>> 0)
    const bits = shared ? sharedBits : tableBits(palette)
    // Her kare, bir öncekini silip baştan çizer (disposal 2).
    file.u8(0x21, 0xf9, 4, (2 << 2) | 1).u16(Math.min(delay, 0xffff)).u8(0, 0)
    file.u8(0x2c).u16(0, 0, width, height).u8(shared ? 0 : 0x80 | (bits - 1))
    if (!shared) writeTable(file, palette, bits)
    file.u8(bits)
    const data = lzwEncode(indexPixels(colors, palette), bits)
    for (let at = 0; at < data.length; at += 255) {
      const block = data.subarray(at, at + 255)
      file.u8(block.length).raw(block)
    }
    file.u8(0)
  }
  return file.u8(0x3b).finish()
}

export function decodeGif(bytes: Uint8Array, layerName: string): Sprite {
  if (!isGif(bytes)) throw new UserError('error.notGif')
  const reader = new Reader(bytes)
  reader.position = 6
  const width = reader.u16()
  const height = reader.u16()
  checkSize(width, height)
  const flags = reader.u8()
  reader.skip(2)
  const readTable = (bits: number): number[] =>
    Array.from({ length: 2 << bits }, () => rgba(reader.u8(), reader.u8(), reader.u8()))
  const shared = flags & 0x80 ? readTable(flags & 7) : []

  const pictures: Picture[] = []
  let canvas = new Uint32Array(width * height)
  let control = { disposal: 0, delay: 0, transparent: -1 }
  const readBlocks = (): Uint8Array => {
    const blocks = new Writer()
    for (let size = reader.u8(); size > 0; size = reader.u8()) blocks.raw(reader.take(size))
    return blocks.finish()
  }

  const readImage = (): void => {
    const [left, top, w, h] = [reader.u16(), reader.u16(), reader.u16(), reader.u16()]
    const local = reader.u8()
    const palette = local & 0x80 ? readTable(local & 7) : shared
    const bits = reader.u8()
    const indexes = lzwDecode(readBlocks(), bits, w * h)
    const before = control.disposal === 3 ? canvas.slice() : null
    // Geçmeli (interlaced) GIF'te satırlar dört turda gelir.
    const rows = local & 0x40
      ? [[0, 8], [4, 8], [2, 4], [1, 2]].flatMap(([start, step]) =>
          Array.from({ length: Math.max(0, Math.ceil((h - start) / step)) }, (_, i) => start + i * step))
      : null
    for (let row = 0; row < h; row++) {
      const y = top + (rows ? rows[row] : row)
      if (y >= height) continue
      for (let column = 0; column < w && left + column < width; column++) {
        const index = indexes[row * w + column]
        if (index !== control.transparent) canvas[y * width + left + column] = palette[index] ?? 0
      }
    }
    // Süresi 0 veya 1 olan kareleri tarayıcılar da 100 ms gösterir.
    pictures.push({ width, height, colors: canvas.slice(), duration: control.delay < 2 ? 100 : control.delay * 10 })
    if (before) canvas = before
    if (control.disposal === 2) {
      for (let y = top; y < Math.min(height, top + h); y++) {
        canvas.fill(0, y * width + Math.min(left, width), y * width + Math.min(left + w, width))
      }
    }
    control = { disposal: 0, delay: 0, transparent: -1 }
  }

  while (reader.remaining > 0) {
    const kind = reader.u8()
    if (kind === 0x3b) break
    if (kind === 0x2c) readImage()
    else if (kind === 0x21) {
      if (reader.u8() !== 0xf9) {
        readBlocks()
        continue
      }
      const block = new Reader(readBlocks())
      const packed = block.u8()
      const delay = block.u16()
      const transparent = block.u8()
      control = { disposal: (packed >> 2) & 7, delay, transparent: packed & 1 ? transparent : -1 }
    } else throw new UserError('error.damaged')
  }
  if (pictures.length === 0) throw new UserError('error.damaged')
  return spriteFromImages(pictures, layerName)
}
