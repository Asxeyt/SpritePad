import { blue, green, red, rgba } from '../core/color'
import type { Palette } from '../core/palette'
import type { Sprite } from '../core/sprite'
import { UserError } from '../i18n/user-error'
import { Reader, Writer } from './binary'
import { checkSize, indexColors, spriteFromColors, spriteFromIndexes, type Picture } from './pictures'

export const isPcx = (bytes: Uint8Array): boolean =>
  bytes.length > 128 && bytes[0] === 10 && bytes[1] <= 5 && bytes[2] <= 1 && [1, 2, 4, 8].includes(bytes[3])

export function decodePcx(bytes: Uint8Array, layerName: string): Sprite {
  if (!isPcx(bytes)) throw new UserError('error.damaged')
  const file = new Reader(bytes)
  file.skip(2)
  const isPacked = file.u8() === 1
  const bits = file.u8()
  const [left, top, right, bottom] = [file.u16(), file.u16(), file.u16(), file.u16()]
  const width = right - left + 1
  const height = bottom - top + 1
  checkSize(width, height)
  file.skip(4)
  const readColor = (): number => rgba(file.u8(), file.u8(), file.u8())
  const small = Array.from({ length: 16 }, readColor)
  file.skip(1)
  const planes = file.u8()
  const rowBytes = file.u16()
  file.position = 128

  const lineBytes = rowBytes * planes
  if (lineBytes * 8 < width * bits * planes) throw new UserError('error.damaged')
  const data = new Uint8Array(lineBytes * height)
  for (let i = 0; i < data.length;) {
    const byte = file.u8()
    if (isPacked && byte >= 0xc0) {
      const value = file.u8()
      data.fill(value, i, i + (byte & 0x3f))
      i += byte & 0x3f
    } else data[i++] = byte
  }
  const sample = (x: number, y: number, plane: number): number => {
    const bit = x * bits
    return (data[y * lineBytes + plane * rowBytes + (bit >> 3)] >> (8 - bits - (bit & 7))) & ((1 << bits) - 1)
  }

  if (bits === 8 && planes >= 3) {
    const colors = new Uint32Array(width * height)
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        colors[y * width + x] = rgba(sample(x, y, 0), sample(x, y, 1), sample(x, y, 2), planes === 4 ? sample(x, y, 3) : 255)
      }
    }
    return spriteFromColors({ width, height, colors }, layerName)
  }
  let palette: Palette = small.slice(0, 1 << Math.min(4, bits * planes))
  if (bits === 8) {
    // 256 renkli palet dosyanın sonundadır.
    file.position = bytes.length - 769
    palette = file.u8() === 12 ? Array.from({ length: 256 }, readColor) : Array.from({ length: 256 }, (_, v) => rgba(v, v, v))
  } else if (bits * planes === 1) palette = [rgba(0, 0, 0), rgba(255, 255, 255)]
  return spriteFromIndexes({ width, height, palette }, layerName, (x, y) => {
    let index = 0
    for (let plane = 0; plane < planes; plane++) index |= sample(x, y, plane) << (plane * bits)
    return index
  })
}

/** 256 renge sığıyorsa paletli, sığmıyorsa 24 bit yazar. PCX'te saydamlık yoktur; renkler opak olmalıdır. */
export function encodePcx({ width, height, colors }: Pick<Picture, 'width' | 'height' | 'colors'>, palette?: Palette): Uint8Array<ArrayBuffer> {
  const indexed = indexColors(colors, palette)
  const rowBytes = width + (width % 2)
  const file = new Writer().u8(10, 5, 1, 8).u16(0, 0, width - 1, height - 1, 72, 72).zeros(48)
  file.u8(0, indexed ? 1 : 3).u16(rowBytes, 1).zeros(58)
  const planes = indexed ? [(at: number) => indexed.indexes[at]] : [red, green, blue].map((channel) => (at: number) => channel(colors[at]))
  for (let y = 0; y < height; y++) {
    for (const valueAt of planes) {
      const row = Array.from({ length: rowBytes }, (_, x) => (x < width ? valueAt(y * width + x) : 0))
      for (let x = 0; x < rowBytes;) {
        let run = 1
        while (run < 63 && row[x + run] === row[x]) run++
        if (run > 1 || row[x] >= 0xc0) file.u8(0xc0 | run)
        file.u8(row[x])
        x += run
      }
    }
  }
  if (indexed) {
    file.u8(12)
    for (let i = 0; i < 256; i++) {
      const color = indexed.palette[i] ?? 0
      file.u8(red(color), green(color), blue(color))
    }
  }
  return file.finish()
}
