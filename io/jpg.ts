import { decode } from 'jpeg-js'
import { blue, green, red } from '../core/color'
import type { Sprite } from '../core/sprite'
import { UserError } from '../i18n/user-error'
import { Writer } from './binary'
import { checkSize, spriteFromColors, type Picture } from './pictures'

export const isJpg = (bytes: Uint8Array): boolean => bytes.length > 4 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff

export function decodeJpg(bytes: Uint8Array, layerName: string): Sprite {
  // Boyut, veri açılmadan önce denetlenir.
  const { width, height, orientation } = readHeader(bytes)
  checkSize(width, height)
  let data: Uint8Array
  try {
    data = decode(bytes, { useTArray: true, maxMemoryUsageInMB: 1024 }).data
  } catch (error) {
    throw new UserError('error.damaged', {}, { cause: error })
  }
  const source = new Uint32Array(data.buffer, data.byteOffset, width * height)
  // Telefon fotoğrafları yan kaydedilip "döndürerek göster" notuyla gelir.
  const isTurned = orientation >= 5
  const size = isTurned ? { width: height, height: width } : { width, height }
  const [right, bottom] = [width - 1, height - 1]
  const place = [
    (x: number, y: number) => [x, y], (x: number, y: number) => [right - x, y],
    (x: number, y: number) => [right - x, bottom - y], (x: number, y: number) => [x, bottom - y],
    (x: number, y: number) => [y, x], (x: number, y: number) => [y, bottom - x],
    (x: number, y: number) => [right - y, bottom - x], (x: number, y: number) => [right - y, x],
  ][orientation - 1]
  const colors = new Uint32Array(source.length)
  for (let y = 0; y < size.height; y++) {
    for (let x = 0; x < size.width; x++) {
      const [sx, sy] = place(x, y)
      colors[y * size.width + x] = source[sy * width + sx]
    }
  }
  return spriteFromColors({ ...size, colors }, layerName)
}

function readHeader(bytes: Uint8Array): { width: number; height: number; orientation: number } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let orientation = 1
  for (let at = 2; at + 9 < bytes.length && bytes[at] === 0xff;) {
    const marker = bytes[at + 1]
    if (marker === 0xff) {
      at++
      continue
    }
    const isFrame = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)
    if (isFrame) return { height: view.getUint16(at + 5), width: view.getUint16(at + 7), orientation }
    const length = view.getUint16(at + 2)
    if (marker === 0xe1) orientation = readOrientation(bytes.subarray(at + 4, at + 2 + length)) ?? orientation
    at += 2 + length
  }
  throw new UserError('error.damaged')
}

function readOrientation(data: Uint8Array): number | null {
  if (data.length < 20 || String.fromCharCode(...data.subarray(0, 4)) !== 'Exif') return null
  const view = new DataView(data.buffer, data.byteOffset + 6, data.length - 6)
  const isLittle = view.getUint16(0) === 0x4949
  const start = view.getUint32(4, isLittle)
  if (start + 2 > view.byteLength) return null
  const count = view.getUint16(start, isLittle)
  for (let at = start + 2; at < start + 2 + count * 12 && at + 12 <= view.byteLength; at += 12) {
    if (view.getUint16(at, isLittle) !== 0x112) continue
    const value = view.getUint16(at + 8, isLittle)
    return value >= 1 && value <= 8 ? value : null
  }
  return null
}

// --- Yazma: temel (baseline) JPEG. Renkler seyreltilmez; pixel art'ta kenarlar bulanmasın diye. ---

const ZIGZAG = [
  0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28,
  35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63,
]
/** Standardın K ekindeki örnek tablolar. */
const LUMA = [
  16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55, 14, 13, 16, 24, 40, 57, 69, 56, 14, 17, 22, 29, 51, 87, 80, 62,
  18, 22, 37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113, 92, 49, 64, 78, 87, 103, 121, 120, 101, 72, 92, 95, 98, 112, 100, 103, 99,
]
const CHROMA = [
  17, 18, 24, 47, 99, 99, 99, 99, 18, 21, 26, 66, 99, 99, 99, 99, 24, 26, 56, 99, 99, 99, 99, 99, 47, 66, 99, 99, 99, 99, 99, 99,
  ...Array<number>(32).fill(99),
]

interface Huffman {
  /** Her uzunlukta (1-16 bit) kaç kod var? */
  readonly counts: readonly number[]
  readonly symbols: readonly number[]
  readonly codes: ReadonlyMap<number, readonly [code: number, length: number]>
}

function huffman(counts: readonly number[], symbols: readonly number[]): Huffman {
  const codes = new Map<number, readonly [number, number]>()
  let code = 0
  let at = 0
  counts.forEach((count, i) => {
    for (let n = 0; n < count; n++) codes.set(symbols[at++], [code++, i + 1])
    code <<= 1
  })
  return { counts, symbols, codes }
}

const DC = huffman([0, 1, 5, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0], [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11])
/**
 * AC simgeleri: üst 4 bit atlanan sıfır sayısı, alt 4 bit değerin uzunluğu. Kısa kodlar sık görülenlere
 * verilir; 162 simgenin hepsinin bir kodu vardır.
 */
const AC = (() => {
  const symbols: number[] = [0x00]
  for (let size = 1; size <= 10; size++) for (let run = 0; run < 16; run++) symbols.push((run << 4) | size)
  symbols.push(0xf0)
  // Küçük değer ve kısa atlama daha sıktır.
  const cost = (symbol: number): number => (symbol === 0 ? 0 : symbol === 0xf0 ? 14 : (symbol >> 4) * 1.1 + (symbol & 15) * 1.6)
  symbols.sort((a, b) => cost(a) - cost(b))
  return huffman([0, 2, 1, 3, 3, 2, 4, 3, 5, 5, 4, 4, 0, 0, 1, 125], symbols)
})()

const COSINES = Array.from({ length: 64 }, (_, i) => {
  const [u, x] = [i >> 3, i & 7]
  return (u === 0 ? Math.SQRT1_2 : 1) * 0.5 * Math.cos(((2 * x + 1) * u * Math.PI) / 16)
})

const bitLength = (value: number): number => 32 - Math.clz32(Math.abs(value))

/** quality 1-100. Renkler opak olmalıdır. */
export function encodeJpg({ width, height, colors }: Pick<Picture, 'width' | 'height' | 'colors'>, quality: number): Uint8Array<ArrayBuffer> {
  const scale = quality < 50 ? 5000 / quality : 200 - quality * 2
  const [luma, chroma] = [LUMA, CHROMA].map((table) =>
    table.map((value) => Math.min(255, Math.max(1, Math.floor((value * scale + 50) / 100)))))

  const file = new Writer()
  const u16 = (...values: number[]): void => {
    for (const value of values) file.u8(value >> 8, value & 255)
  }
  u16(0xffd8, 0xffe0, 16)
  file.text('JFIF\0').u8(1, 1, 0)
  u16(1, 1)
  file.u8(0, 0)
  u16(0xffdb, 2 + 65 * 2)
  for (const [id, table] of [luma, chroma].entries()) file.u8(id, ...ZIGZAG.map((at) => table[at]))
  u16(0xffc0, 17)
  file.u8(8)
  u16(height, width)
  file.u8(3, 1, 0x11, 0, 2, 0x11, 1, 3, 0x11, 1)
  u16(0xffc4, 2 + 17 * 2 + DC.symbols.length + AC.symbols.length)
  file.u8(0x00, ...DC.counts, ...DC.symbols, 0x10, ...AC.counts, ...AC.symbols)
  u16(0xffda, 12)
  file.u8(3, 1, 0x00, 2, 0x00, 3, 0x00, 0, 63, 0)

  let buffer = 0
  let held = 0
  const bits = (value: number, length: number): void => {
    for (let i = length - 1; i >= 0; i--) {
      buffer = (buffer << 1) | ((value >> i) & 1)
      if (++held < 8) continue
      file.u8(buffer)
      if (buffer === 0xff) file.u8(0)
      buffer = held = 0
    }
  }
  const code = (table: Huffman, symbol: number): void => bits(...table.codes.get(symbol)!)
  const amount = (value: number, size: number): void => bits(value < 0 ? value + (1 << size) - 1 : value, size)

  const channels = [
    (color: number) => 0.299 * red(color) + 0.587 * green(color) + 0.114 * blue(color) - 128,
    (color: number) => -0.168736 * red(color) - 0.331264 * green(color) + 0.5 * blue(color),
    (color: number) => 0.5 * red(color) - 0.418688 * green(color) - 0.081312 * blue(color),
  ]
  const previous = [0, 0, 0]
  const block = new Float64Array(64)
  const half = new Float64Array(64)
  for (let top = 0; top < height; top += 8) {
    for (let left = 0; left < width; left += 8) {
      channels.forEach((channel, component) => {
        const table = component === 0 ? luma : chroma
        for (let i = 0; i < 64; i++) {
          const y = Math.min(height - 1, top + (i >> 3))
          block[i] = channel(colors[y * width + Math.min(width - 1, left + (i & 7))])
        }
        // Kosinüs dönüşümü önce satırlarda, sonra sütunlarda.
        for (let y = 0; y < 8; y++) {
          for (let u = 0; u < 8; u++) {
            let sum = 0
            for (let x = 0; x < 8; x++) sum += block[y * 8 + x] * COSINES[u * 8 + x]
            half[y * 8 + u] = sum
          }
        }
        const values = ZIGZAG.map((at) => {
          const [v, u] = [at >> 3, at & 7]
          let sum = 0
          for (let y = 0; y < 8; y++) sum += half[y * 8 + u] * COSINES[v * 8 + y]
          return Math.round(sum / table[at])
        })
        const change = values[0] - previous[component]
        previous[component] = values[0]
        code(DC, bitLength(change))
        amount(change, bitLength(change))
        let zeros = 0
        const last = values.findLastIndex((value) => value !== 0)
        for (let i = 1; i <= last; i++) {
          if (values[i] === 0) {
            zeros++
            continue
          }
          for (; zeros > 15; zeros -= 16) code(AC, 0xf0)
          const size = bitLength(values[i])
          code(AC, (zeros << 4) | size)
          amount(values[i], size)
          zeros = 0
        }
        if (last < 63) code(AC, 0)
      })
    }
  }
  if (held > 0) bits(0x7f, 8 - held)
  u16(0xffd9)
  return file.finish()
}
