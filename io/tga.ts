import { alpha, blue, gray, green, red, rgba } from '../core/color'
import { spriteFromPixels, type Sprite } from '../core/sprite'
import { UserError } from '../i18n/user-error'
import { Reader, Writer } from './binary'
import { checkSize, isOpaque, spriteFromColors, spriteFromIndexes, type Picture } from './pictures'

const TYPES = { palette: 1, color: 2, gray: 3 }
const FOOTER = 'TRUEVISION-XFILE.\0'

/** TGA'nın başında imza yoktur; yeni dosyaların sonundaki imzadan tanınır, eskileri uzantısından. */
export const isTga = (bytes: Uint8Array): boolean =>
  bytes.length > 44 && String.fromCharCode(...bytes.subarray(bytes.length - 18)) === FOOTER

export function decodeTga(bytes: Uint8Array, layerName: string): Sprite {
  const file = new Reader(bytes)
  const idLength = file.u8()
  const hasPalette = file.u8() === 1
  const code = file.u8()
  const type = code & 7
  const isPacked = (code & 8) !== 0
  const first = file.u16()
  const count = file.u16()
  const paletteBits = file.u8()
  file.skip(4)
  const width = file.u16()
  const height = file.u16()
  checkSize(width, height)
  const bits = file.u8()
  const flags = file.u8()
  if (!Object.values(TYPES).includes(type) || ![8, 15, 16, 24, 32].includes(bits)) throw new UserError('error.damaged')
  file.skip(idLength)

  const alphaBits = flags & 15
  const color = (size: number, hasAlpha: boolean) => (): number => {
    if (size <= 16) {
      const value = file.u16()
      const to8 = (part: number): number => Math.round(((part & 31) * 255) / 31)
      return rgba(to8(value >> 10), to8(value >> 5), to8(value), hasAlpha && size === 16 && value >> 15 === 0 ? 0 : 255)
    }
    const [b, g, r] = [file.u8(), file.u8(), file.u8()]
    return rgba(r, g, b, size === 32 ? file.u8() : 255)
  }
  const palette = hasPalette ? Array.from({ length: count }, color(paletteBits, false)) : []

  const read = type === TYPES.color ? color(bits, alphaBits > 0)
    : bits === 16 && type === TYPES.gray ? () => { const v = file.u8(); return gray(v, file.u8()) }
      : bits === 16 ? file.u16
        : type === TYPES.gray ? () => gray(file.u8()) : file.u8
  const values = new Uint32Array(width * height)
  for (let i = 0; i < values.length;) {
    if (!isPacked) {
      values[i++] = read()
      continue
    }
    const packet = file.u8()
    const repeated = packet & 0x80 ? read() : null
    for (let n = (packet & 0x7f) + 1; n > 0 && i < values.length; n--) values[i++] = repeated ?? read()
  }
  // Satırlar çoğu dosyada alttan üste gelir.
  const at = (x: number, y: number): number =>
    values[(flags & 0x20 ? y : height - 1 - y) * width + (flags & 0x10 ? width - 1 - x : x)]

  if (type === TYPES.gray) return spriteFromPixels({ width, height, colorMode: 'grayscale' }, layerName, at)
  if (type === TYPES.palette) {
    const used = palette.slice(0, 256)
    return spriteFromIndexes({ width, height, palette: used }, layerName, (x, y) => Math.max(0, at(x, y) - first))
  }
  const colors = new Uint32Array(width * height)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) colors[y * width + x] = at(x, y)
  // Bazı programlar 32 bitlik dosyada saydamlığı hiç doldurmaz.
  if (bits === 32 && alphaBits === 0 && colors.every((value) => alpha(value) === 0)) {
    colors.forEach((value, i) => (colors[i] = (value | 0xff000000) >>> 0))
  }
  return spriteFromColors({ width, height, colors }, layerName)
}

/** Kayıpsız sıkıştırılmış (RLE) yazar; saydamlık varsa 32, yoksa 24 bit. */
export function encodeTga({ width, height, colors }: Pick<Picture, 'width' | 'height' | 'colors'>): Uint8Array<ArrayBuffer> {
  const opaque = isOpaque(colors)
  const file = new Writer().u8(0, 0, TYPES.color | 8).zeros(9).u16(width, height).u8(opaque ? 24 : 32, 0x20 | (opaque ? 0 : 8))
  const put = (color: number): void => {
    file.u8(blue(color), green(color), red(color))
    if (!opaque) file.u8(alpha(color))
  }
  for (let y = 0; y < height; y++) {
    const row = colors.subarray(y * width, (y + 1) * width)
    for (let x = 0; x < width;) {
      let run = 1
      while (run < 128 && x + run < width && row[x + run] === row[x]) run++
      if (run > 1) {
        file.u8(0x80 | (run - 1))
        put(row[x])
        x += run
        continue
      }
      let end = x + 1
      while (end < width && end - x < 128 && (end + 1 >= width || row[end] !== row[end + 1])) end++
      file.u8(end - x - 1)
      for (; x < end; x++) put(row[x])
    }
  }
  return file.u32(0, 0).text(FOOTER).finish()
}
