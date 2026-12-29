import { rgba } from '../core/color'
import type { Palette } from '../core/palette'
import { renderColors } from '../core/render'
import { celLayers, spriteBounds, type FrameId, type Sprite } from '../core/sprite'
import type { MessageKey } from '../i18n'
import { UserError } from '../i18n/user-error'
import { decodeAseprite, encodeAseprite, isAseprite } from './aseprite'
import { decodeBmp, encodeBmp, isBmp } from './bmp'
import { decodeFlc, encodeFlc, isFlc } from './flc'
import { decodeGif, encodeGif, isGif } from './gif'
import { decodeJpg, encodeJpg, isJpg } from './jpg'
import { decodePcx, encodePcx, isPcx } from './pcx'
import { flattenOnto, isOpaque, renderPictures, type Picture } from './pictures'
import { decodePng, encodePng, isPng } from './png'
import { decodeTga, encodeTga, isTga } from './tga'

export interface FileFormat {
  readonly name: MessageKey
  /** İlki, uzantı yazılmazsa eklenendir. */
  readonly extensions: readonly string[]
  isFormat?(bytes: Uint8Array): boolean
  decode?(bytes: Uint8Array, layerName: string): Sprite
  encode?(sprite: Sprite, frameId: FrameId): Uint8Array<ArrayBuffer>
  /** Katmanları, kareleri ve etiketleri eksiksiz saklar. */
  readonly isComplete?: boolean
  /** Katmanları birleştirir ama bütün kareleri saklar. */
  readonly isAnimated?: boolean
  /** Saydamlık saklayamaz. */
  readonly isOpaque?: boolean
  /** Her kaydedişte görüntü biraz bozulur. */
  readonly isLossy?: boolean
}

export const DEFAULT_JPG_QUALITY = 92
const WHITE = rgba(255, 255, 255)

const pictureOf = (sprite: Sprite, frameId: FrameId): Picture =>
  ({ ...spriteBounds(sprite), colors: renderColors(sprite, frameId), duration: 0 })
const opaquePicture = (sprite: Sprite, frameId: FrameId): Picture => flattenOnto(pictureOf(sprite, frameId), WHITE)

/** Indexed sprite'ın paleti, onu saklayabilen biçimlere olduğu gibi yazılır. */
export const paletteOf = ({ colorMode, palette }: Sprite): Palette | undefined => (colorMode === 'indexed' ? palette : undefined)

export const FORMATS = {
  aseprite: {
    name: 'files.aseprite', extensions: ['aseprite', 'ase'], isComplete: true,
    isFormat: isAseprite, decode: decodeAseprite, encode: encodeAseprite,
  },
  png: { name: 'files.png', extensions: ['png'], isFormat: isPng, decode: decodePng, encode: encodePng },
  gif: {
    name: 'files.gif', extensions: ['gif'], isAnimated: true, isFormat: isGif, decode: decodeGif,
    encode: (sprite: Sprite) => encodeGif(renderPictures(sprite), { loops: true }),
  },
  jpg: {
    name: 'files.jpg', extensions: ['jpg', 'jpeg'], isLossy: true, isFormat: isJpg, decode: decodeJpg,
    encode: (sprite: Sprite, frameId: FrameId) => encodeJpg(opaquePicture(sprite, frameId), DEFAULT_JPG_QUALITY),
  },
  bmp: {
    name: 'files.bmp', extensions: ['bmp'], isFormat: isBmp, decode: decodeBmp,
    encode: (sprite: Sprite, frameId: FrameId) => encodeBmp(pictureOf(sprite, frameId), paletteOf(sprite)),
  },
  tga: {
    name: 'files.tga', extensions: ['tga'], isFormat: isTga, decode: decodeTga,
    encode: (sprite: Sprite, frameId: FrameId) => encodeTga(pictureOf(sprite, frameId)),
  },
  pcx: {
    name: 'files.pcx', extensions: ['pcx'], isOpaque: true, isFormat: isPcx, decode: decodePcx,
    encode: (sprite: Sprite, frameId: FrameId) => encodePcx(opaquePicture(sprite, frameId), paletteOf(sprite)),
  },
  flc: {
    name: 'files.flc', extensions: ['flc', 'fli'], isAnimated: true, isOpaque: true, isFormat: isFlc, decode: decodeFlc,
    encode: (sprite: Sprite) => encodeFlc(renderPictures(sprite).map((picture) => flattenOnto(picture, WHITE))),
  },
} as const satisfies Record<string, FileFormat>

export type FormatId = keyof typeof FORMATS
const all: readonly FileFormat[] = Object.values(FORMATS)

export const READABLE_FORMATS = all.filter((format) => format.decode)

export const extensionOf = (name: string): string => /\.([^./\\]+)$/.exec(name)?.[1].toLowerCase() ?? ''

export const formatOf = (name: string): FileFormat | undefined =>
  all.find((format) => format.extensions.includes(extensionOf(name)))

/** Türü uzantıdan değil içerikten anlar; adı yanlış verilmiş dosyalar da açılır. */
export function decodeFile(name: string, bytes: Uint8Array, layerName: string): Sprite {
  const format = all.find((item) => item.isFormat?.(bytes)) ?? formatOf(name)
  if (!format?.decode) throw new UserError('error.unknownFormat')
  return format.decode(bytes, layerName)
}

/** Sprite'ta bu biçime (örneğin PNG'ye) sığmayacak bir şey var mı? */
export function losesContent(sprite: Sprite, { isComplete, isAnimated, isOpaque: needsOpaque, isLossy }: FileFormat): boolean {
  if (isComplete) return false
  if (isLossy) return true
  if (needsOpaque && sprite.frames.some(({ id }) => !isOpaque(renderColors(sprite, id)))) return true
  const layers = celLayers(sprite.layers)
  return (
    (sprite.frames.length > 1 && !isAnimated) || sprite.layers.length > 1 || sprite.layers[0].type !== 'image' || layers.length > 1 ||
    layers[0].opacity !== 255 || !layers[0].visible || sprite.tags.length > 0 || sprite.slices.length > 0
  )
}
