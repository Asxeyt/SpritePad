import { strFromU8, strToU8 } from 'fflate'
import { alpha, blue, green, red, rgba } from '../core/color'
import type { Palette } from '../core/palette'
import { countColors, quantize, type Histogram } from '../core/quantize'
import { renderColors } from '../core/render'
import type { MessageKey } from '../i18n'
import { UserError } from '../i18n/user-error'
import { decodeFile, extensionOf, READABLE_FORMATS } from './formats'

interface PaletteFormat {
  readonly name: MessageKey
  readonly extensions: readonly string[]
  encode(colors: Palette, name: string): Uint8Array
}

const text = (lines: readonly string[]): Uint8Array => strToU8(lines.join('\n') + '\n')
const channels = (color: number): [number, number, number] => [red(color), green(color), blue(color)]
const hexOf = (color: number): string =>
  [...channels(color), ...(alpha(color) === 255 ? [] : [alpha(color)])].map((value) => value.toString(16).padStart(2, '0')).join('')

export const PALETTE_FORMATS = {
  gpl: {
    name: 'files.gpl', extensions: ['gpl'],
    encode: (colors, name) =>
      text(['GIMP Palette', `Name: ${name}`, '#', ...colors.map((color) =>
        `${channels(color).map((value) => String(value).padStart(3)).join(' ')}\t${hexOf(color)}`)]),
  },
  hex: { name: 'files.hex', extensions: ['hex'], encode: (colors) => text(colors.map(hexOf)) },
  pal: {
    name: 'files.pal', extensions: ['pal'],
    encode: (colors) => text(['JASC-PAL', '0100', String(colors.length), ...colors.map((color) => channels(color).join(' '))]),
  },
  act: {
    name: 'files.act', extensions: ['act'],
    encode(colors) {
      // 256 renklik sabit tablo; sonunda kaç rengin geçerli olduğu yazar.
      const file = new Uint8Array(772)
      colors.slice(0, 256).forEach((color, index) => file.set(channels(color), index * 3))
      new DataView(file.buffer).setUint16(768, Math.min(256, colors.length))
      new DataView(file.buffer).setUint16(770, 0xffff)
      return file
    },
  },
} as const satisfies Record<string, PaletteFormat>

const formats: readonly PaletteFormat[] = Object.values(PALETTE_FORMATS)
export const PALETTE_EXTENSIONS = [...formats, ...READABLE_FORMATS].flatMap(({ extensions }) => [...extensions])

export function encodePalette(fileName: string, colors: Palette, name: string): Uint8Array {
  const format = formats.find(({ extensions }) => extensions.includes(extensionOf(fileName))) ?? PALETTE_FORMATS.gpl
  return format.encode(colors, name)
}

/** Palet dosyasındaki veya görseldeki renkler; saydam olanlar atılır. */
export function decodePalette(fileName: string, bytes: Uint8Array): Palette {
  const colors = readPaletteFile(extensionOf(fileName), bytes) ?? readImageColors(fileName, bytes)
  const opaque = [...new Set(colors.filter((color) => alpha(color) > 0))]
  if (opaque.length === 0) throw new UserError('error.noColors')
  return opaque.slice(0, 255)
}

function readPaletteFile(extension: string, bytes: Uint8Array): Palette | null {
  if (extension === 'act') {
    const count = bytes.length >= 772 ? (bytes[768] << 8) | bytes[769] : Math.floor(bytes.length / 3)
    return Array.from({ length: Math.min(256, count, Math.floor(bytes.length / 3)) }, (_, i) => rgba(bytes[i * 3], bytes[i * 3 + 1], bytes[i * 3 + 2]))
  }
  if (!['gpl', 'hex', 'pal', 'txt'].includes(extension)) return null
  const lines = strFromU8(bytes).split(/\r?\n/)
  const [first] = lines
  // Üç sayılı satırlar GIMP ve JASC'ta aynıdır; başlık satırları kendiliğinden elenir.
  if (first.startsWith('GIMP Palette') || first.startsWith('JASC-PAL')) {
    return lines.flatMap((line) => {
      const match = /^\s*(\d{1,3})\s+(\d{1,3})\s+(\d{1,3})(?:\s|$)/.exec(line)
      const values = match?.slice(1).map(Number) ?? []
      return match && values.every((value) => value < 256) ? [rgba(values[0], values[1], values[2])] : []
    })
  }
  // Paint.NET (.txt) renkleri AARRGGBB, .hex dosyaları RRGGBB veya RRGGBBAA yazar.
  return lines.flatMap((line) => {
    const match = /^\s*#?([0-9a-f]{6}|[0-9a-f]{8})\b/i.exec(line)
    if (!match) return []
    const pairs = match[1].match(/../g)!.map((pair) => Number.parseInt(pair, 16))
    const [r, g, b, a = 255] = extension === 'txt' && pairs.length === 4 ? [...pairs.slice(1), pairs[0]] : pairs
    return [rgba(r, g, b, a)]
  })
}

function readImageColors(fileName: string, bytes: Uint8Array): Palette {
  const sprite = decodeFile(fileName, bytes, '')
  if (sprite.colorMode === 'indexed') return sprite.palette.filter((_, index) => index !== sprite.transparentIndex)
  const histogram: Histogram = new Map()
  for (const { id } of sprite.frames) countColors(renderColors(sprite, id), histogram)
  // Görseldeki sırayla; soldan sağa dizilmiş palet görselleri düzgün okunur.
  return quantize(histogram, 255)
}
