import { alpha } from '../core/color'
import { overOpaque } from '../core/compose'
import { PixelImage } from '../core/image'
import type { Palette } from '../core/palette'
import { nearestPaletteIndex } from '../core/pixel-color'
import { countColors, type Histogram } from '../core/quantize'
import { playbackOrder } from '../core/playback'
import { renderColors } from '../core/render'
import {
  addFrame, createSprite, linkCel, putCel, setFrameDuration, spriteBounds, spriteFromPixels, MAX_SPRITE_SIZE, type Sprite,
  type TagDirection,
} from '../core/sprite'
import { UserError } from '../i18n/user-error'

/** Dosya biçimleri arasında ortak dil: katmanları birleşmiş tek bir kare. */
export interface Picture {
  readonly width: number
  readonly height: number
  /** RGBA */
  readonly colors: Uint32Array
  /** ms */
  readonly duration: number
}

const isSame = (a: Uint32Array, b: Uint32Array): boolean => a.every((color, i) => color === b[i])

/**
 * Karelerden tek katmanlı bir animasyon kurar. Art arda aynı olan kareler bağlı cel olur.
 * En çok 255 renk varsa ve hepsi opaksa sprite Indexed olur, renkler palete dizilir.
 */
export function spriteFromImages(pictures: readonly Picture[], layerName: string, forceRgb = false): Sprite {
  const [{ width, height }] = pictures
  const histogram: Histogram = new Map()
  for (const { colors } of pictures) countColors(colors, histogram)
  const colors = [...histogram.keys()]
  const isIndexed = !forceRgb && colors.length <= 255 && colors.every((color) => alpha(color) === 255)
  const indexOf = new Map(colors.map((color, index) => [color, index + 1]))

  let sprite: Sprite = createSprite({ width, height, colorMode: isIndexed ? 'indexed' : 'rgb' }, layerName)
  if (isIndexed) sprite = { ...sprite, palette: [0, ...colors] }
  const layerId = sprite.layers[0].id
  pictures.forEach((picture, index) => {
    if (index > 0) sprite = addFrame(sprite).sprite
    sprite = setFrameDuration(sprite, index, index, picture.duration)
    const frameId = sprite.frames[index].id
    if (index > 0 && isSame(picture.colors, pictures[index - 1].colors)) {
      if (sprite.cels.size > 0 && picture.colors.some((color) => color !== 0)) {
        sprite = linkCel(sprite, layerId, sprite.frames[index - 1].id, frameId)
      }
      return
    }
    if (picture.colors.every((color) => color === 0)) return
    const image = PixelImage.from(width, height, sprite.colorMode, (x, y) => {
      const color = picture.colors[y * width + x]
      return isIndexed ? (indexOf.get(color) ?? 0) : color
    })
    sprite = putCel(sprite, layerId, frameId, { image })
  })
  return sprite
}

/** Dosyadaki palet korunur; saydam bir sıra yoksa eklenir. */
export function spriteFromIndexes(
  { width, height, palette: colors }: { width: number; height: number; palette: Palette }, layerName: string,
  indexAt: (x: number, y: number) => number,
): Sprite {
  const palette = [...colors]
  let transparentIndex = palette.findIndex((color) => alpha(color) === 0)
  if (transparentIndex < 0) {
    if (palette.length === 256) {
      // Silgi için boş sıra kalmadı; renkler korunarak RGB açılır.
      return spriteFromPixels({ width, height, colorMode: 'rgb' }, layerName, (x, y) => palette[indexAt(x, y)] ?? 0)
    }
    transparentIndex = palette.push(0) - 1
  }
  return spriteFromPixels({ width, height, colorMode: 'indexed', palette, transparentIndex }, layerName, (x, y) =>
    Math.min(indexAt(x, y), palette.length - 1))
}

export const spriteFromColors = ({ width, height, colors }: Pick<Picture, 'width' | 'height' | 'colors'>, layerName: string): Sprite =>
  spriteFromPixels({ width, height, colorMode: 'rgb' }, layerName, (x, y) => colors[y * width + x])

/** Boyut, piksel verisi açılmadan önce denetlenir; bozuk veya dev bir dosya belleği doldurmasın. */
export function checkSize(width: number, height: number): void {
  if (width < 1 || height < 1) throw new UserError('error.damaged')
  if (width > MAX_SPRITE_SIZE || height > MAX_SPRITE_SIZE) throw new UserError('error.tooLarge', { width, height, max: MAX_SPRITE_SIZE })
}

export const isOpaque = (colors: Uint32Array): boolean => colors.every((color) => alpha(color) === 255)

/** Renkler 256 sıralık bir palete eksiksiz sığıyorsa sıralarını, sığmıyorsa null verir. */
export function indexColors(colors: Uint32Array, preferred: Palette = []): { palette: Palette; indexes: Uint8Array } | null {
  const palette = preferred.length <= 256 ? preferred.map((color) => (color | 0xff000000) >>> 0) : []
  const places = new Map<number, number>()
  palette.forEach((color, index) => places.has(color) || places.set(color, index))
  for (const color of colors) if (!places.has(color)) places.set(color, palette.push(color) - 1)
  if (palette.length > 256) return null
  return { palette, indexes: Uint8Array.from(colors, (color) => places.get(color)!) }
}

/** Her pikseli paletin en yakın rengiyle eşler. */
export function indexPixels(colors: Uint32Array, palette: Palette): Uint8Array {
  const known = new Map(palette.map((color, index) => [color, index]))
  return Uint8Array.from(colors, (color) => {
    let index = known.get(color)
    if (index === undefined) known.set(color, (index = nearestPaletteIndex(color, palette, -1)))
    return index
  })
}

/** Saydamlık tanımayan biçimler için resmi düz renk bir zemine oturtur. */
export const flattenOnto = (picture: Picture, background: number): Picture =>
  ({ ...picture, colors: picture.colors.map((color) => overOpaque(background, color)) })

export interface PictureOptions {
  /** İki uç dahil; verilmezse bütün kareler. */
  readonly from?: number
  readonly to?: number
  readonly direction?: TagDirection
  /** Tam katı büyütme */
  readonly scale?: number
}

/** Sprite'ın karelerini, dışa aktarılacak sırayla ve boyutla resme çevirir. */
export function renderPictures(sprite: Sprite, options: PictureOptions = {}): Picture[] {
  const { from = 0, to = sprite.frames.length - 1, direction = 'forward', scale = 1 } = options
  return playbackOrder(from, to, direction).map((index) => {
    const { id, duration } = sprite.frames[index]
    return enlarge({ ...spriteBounds(sprite), colors: renderColors(sprite, id), duration }, scale)
  })
}

export function enlarge(picture: Picture, scale: number): Picture {
  if (scale === 1) return picture
  const width = picture.width * scale
  const height = picture.height * scale
  const colors = new Uint32Array(width * height)
  for (let y = 0; y < height; y++) {
    const row = Math.floor(y / scale) * picture.width
    for (let x = 0; x < width; x++) colors[y * width + x] = picture.colors[row + Math.floor(x / scale)]
  }
  return { ...picture, width, height, colors }
}
