import { decode, hasPngSignature, type DecodedPng } from 'fast-png'
import { zlibSync } from 'fflate'
import { alpha, blue, gray, green, red, rgba } from '../core/color'
import { renderFrame } from '../core/render'
import {
  getCel, getImage, celLayers, spriteFromPixels, type FrameId, type Layer, type Sprite,
} from '../core/sprite'
import { UserError } from '../i18n/user-error'
import { checkSize, spriteFromIndexes } from './pictures'

// --- Okuma ---

export const isPng = (bytes: Uint8Array): boolean => bytes.length >= 24 && hasPngSignature(bytes)

/** PNG'yi kendi renk modunda açar: paletli dosya Indexed, gri dosya gri ton olur. */
export function decodePng(bytes: Uint8Array, layerName: string): Sprite {
  if (!isPng(bytes)) throw new UserError('error.notPng')
  // Boyut, veri açılmadan önce denetlenir; dev bir dosya belleği doldurmasın.
  const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const width = header.getUint32(16)
  const height = header.getUint32(20)
  checkSize(width, height)

  let png: DecodedPng
  try {
    png = decode(bytes)
  } catch (error) {
    throw new UserError('error.damaged', {}, { cause: error })
  }
  return png.palette ? fromIndexed(png, png.palette, layerName) : fromDirect(png, layerName)
}

/** Ham örnek değeri. 8 bitten küçük derinliklerde bir bayta birden çok piksel sığar. */
function sampleReader({ data, width, depth, channels }: DecodedPng) {
  if (depth >= 8) {
    return (x: number, y: number, channel: number) => data[(y * width + x) * channels + channel]
  }
  const rowBytes = Math.ceil((width * depth) / 8)
  const mask = (1 << depth) - 1
  return (x: number, y: number) => {
    const bit = x * depth
    return (data[y * rowBytes + (bit >> 3)] >> (8 - depth - (bit & 7))) & mask
  }
}

function fromIndexed(png: DecodedPng, colors: number[][], layerName: string): Sprite {
  const { width, height } = png
  const sample = sampleReader(png)
  const palette = colors.map(([r, g, b, a = 255]) => rgba(r, g, b, a))
  return spriteFromIndexes({ width, height, palette }, layerName, (x, y) => sample(x, y, 0))
}

function fromDirect(png: DecodedPng, layerName: string): Sprite {
  const { width, height, depth, channels, transparency } = png
  const sample = sampleReader(png)
  const max = 2 ** depth - 1
  const to8 = (value: number): number => Math.round((value * 255) / max)
  const isGray = channels <= 2
  const colorChannels = isGray ? 1 : 3
  const hasAlpha = channels === 2 || channels === 4

  return spriteFromPixels({ width, height, colorMode: isGray ? 'grayscale' : 'rgb' }, layerName, (x, y) => {
    let a = 255
    if (hasAlpha) {
      a = to8(sample(x, y, colorChannels))
    } else if (transparency?.length) {
      let isTransparent = true
      for (let i = 0; i < colorChannels; i++) isTransparent &&= sample(x, y, i) === transparency[i]
      if (isTransparent) return 0
    }
    const first = to8(sample(x, y, 0))
    return isGray ? gray(first, a) : rgba(first, to8(sample(x, y, 1)), to8(sample(x, y, 2)), a)
  })
}

// --- Yazma ---

const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10]
const COLOR_TYPE = { grayscaleAlpha: 4, indexed: 3, rgba: 6 }

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1
  return n
})

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const bytes = new Uint8Array(data.length + 12)
  const view = new DataView(bytes.buffer)
  view.setUint32(0, data.length)
  for (let i = 0; i < 4; i++) bytes[4 + i] = type.charCodeAt(i)
  bytes.set(data, 8)
  view.setUint32(data.length + 8, crc32(bytes.subarray(4, data.length + 8)))
  return bytes
}

/** Kareyi kendi renk modunda, kayıpsız yazar. Indexed sprite'ın paleti dosyada korunur. */
export function encodePng(sprite: Sprite, frameId: FrameId): Uint8Array<ArrayBuffer> {
  const { width, height } = sprite
  const { colorType, channels, pixels, extra } = describePixels(sprite, frameId)

  const header = new Uint8Array(13)
  const view = new DataView(header.buffer)
  view.setUint32(0, width)
  view.setUint32(4, height)
  header[8] = 8
  header[9] = colorType

  // Her satırın başındaki 0, "süzgeç yok" demektir.
  const rowBytes = width * channels
  const rows = new Uint8Array((rowBytes + 1) * height)
  for (let y = 0; y < height; y++) {
    rows.set(pixels.subarray(y * rowBytes, (y + 1) * rowBytes), y * (rowBytes + 1) + 1)
  }

  const parts = [
    Uint8Array.from(SIGNATURE),
    chunk('IHDR', header),
    ...extra,
    chunk('IDAT', zlibSync(rows, { level: 9 })),
    chunk('IEND', new Uint8Array()),
  ]
  const file = new Uint8Array(parts.reduce((total, part) => total + part.length, 0))
  let offset = 0
  for (const part of parts) {
    file.set(part, offset)
    offset += part.length
  }
  return file
}

interface PixelData {
  colorType: number
  channels: number
  pixels: Uint8Array | Uint8ClampedArray
  extra: Uint8Array[]
}

function describePixels(sprite: Sprite, frameId: FrameId): PixelData {
  const { colorMode, palette } = sprite
  if (colorMode === 'indexed') {
    const pixels = renderIndexes(sprite, frameId)
    if (pixels) {
      const colors = palette.flatMap((color) => [red(color), green(color), blue(color)])
      const extra = [
        chunk('PLTE', Uint8Array.from(colors)),
        chunk('tRNS', Uint8Array.from(palette, alpha)),
      ]
      return { colorType: COLOR_TYPE.indexed, channels: 1, pixels, extra }
    }
  }
  const colors = renderFrame(sprite, frameId)
  if (colorMode === 'grayscale') {
    const pixels = new Uint8Array(colors.length / 2)
    for (let i = 0; i < pixels.length; i += 2) {
      pixels[i] = colors[i * 2]
      pixels[i + 1] = colors[i * 2 + 3]
    }
    return { colorType: COLOR_TYPE.grayscaleAlpha, channels: 2, pixels, extra: [] }
  }
  return { colorType: COLOR_TYPE.rgba, channels: 4, pixels: colors, extra: [] }
}

/** Katmanları palet sırası olarak birleştirir. Yarı saydam katman varsa renk palete sığmaz: null. */
function renderIndexes(sprite: Sprite, frameId: FrameId): Uint8Array | null {
  const { width, height, transparentIndex } = sprite
  if (alpha(sprite.palette[transparentIndex] ?? 0) !== 0) return null
  const output = new Uint8Array(width * height).fill(transparentIndex)
  // Gruplar da karışımı değiştirebilir; o durumda sonuç palete sığmayabilir.
  const isPlain = (layers: readonly Layer[]): boolean =>
    layers.every((layer) =>
      !layer.visible || (layer.opacity === 255 && layer.blendMode === 'normal' && (layer.type !== 'group' || isPlain(layer.children))),
    )
  if (!isPlain(sprite.layers)) return null
  for (const layer of celLayers(sprite.layers, true)) {
    const cel = getCel(sprite, layer.id, frameId)
    if (!cel || (layer.type === 'image' && layer.reference)) continue
    if (cel.opacity !== 255 || cel.zIndex !== 0 || layer.type !== 'image') return null
    const image = getImage(sprite, cel.imageId)
    for (let y = Math.max(0, cel.y); y < Math.min(height, cel.y + image.height); y++) {
      for (let x = Math.max(0, cel.x); x < Math.min(width, cel.x + image.width); x++) {
        const index = image.getPixel(x - cel.x, y - cel.y)
        if (index !== transparentIndex || layer.background) output[y * width + x] = index
      }
    }
  }
  return output
}
