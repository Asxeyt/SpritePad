import { UserError } from '../i18n/user-error'
import { coverBackground } from './compose'
import type { Rect } from './geometry'
import { PixelImage } from './image'
import { Mask } from './mask'
import { pixelEncoder, pixelToRgba } from './pixel-color'
import { celBounds } from './render'
import { flipImage, rotateImage, scaleNearest, scaleSmooth, type FlipAxis, type QuarterTurns } from './resample'
import {
  getTileset, isReference, isValidSpriteSize, mapCels, MAX_SPRITE_SIZE, spriteBounds, type CelLayer, type FrameId,
  type Slice, type Sprite,
} from './sprite'
import { tileFlags, tileId, TILE_FLIP_DIAGONAL, TILE_FLIP_X, TILE_FLIP_Y } from './tileset'

function checkSize(width: number, height: number): void {
  if (!isValidSpriteSize(width) || !isValidSpriteSize(height)) {
    throw new UserError('error.tooLarge', { width, height, max: MAX_SPRITE_SIZE })
  }
}

const mapSlices = (sprite: Sprite, change: (rect: Rect) => Rect): readonly Slice[] =>
  sprite.slices.map((slice) => ({
    ...slice,
    keys: slice.keys.map(({ frame, bounds, center, pivot }) => {
      const next = change(bounds)
      const inside = (rect: Rect): Rect => {
        const moved = change({ ...rect, x: rect.x + bounds.x, y: rect.y + bounds.y })
        return { ...moved, x: moved.x - next.x, y: moved.y - next.y }
      }
      return {
        frame,
        bounds: next,
        ...(center && { center: inside(center) }),
        ...(pivot && { pivot: { x: inside({ ...pivot, width: 1, height: 1 }).x, y: inside({ ...pivot, width: 1, height: 1 }).y } }),
      }
    }),
  }))

/**
 * Tuvali area'ya göre kırpar veya büyütür; çizim ölçeklenmez. Tuvalin dışında kalan pikseller
 * silinmez, tuval yeniden büyütülürse geri görünür. fill, arka planın yeni yerlerinin rengidir.
 */
export function resizeCanvas(sprite: Sprite, area: Rect, fill: number): Sprite {
  checkSize(area.width, area.height)
  const moved = mapCels(sprite, (_image, cel) => ({ x: cel.x - area.x, y: cel.y - area.y }))
  const selection = sprite.selection?.translate(-area.x, -area.y).crop(spriteBounds(area)) ?? null
  const slices = mapSlices(sprite, (rect) => ({ ...rect, x: rect.x - area.x, y: rect.y - area.y }))
  return coverBackground({ ...moved, width: area.width, height: area.height, selection, slices }, fill)
}

export type ScaleMethod = 'nearest' | 'smooth'

export function scaleSprite(sprite: Sprite, width: number, height: number, method: ScaleMethod): Sprite {
  checkSize(width, height)
  const sx = width / sprite.width
  const sy = height / sprite.height
  const toRgba = pixelToRgba(sprite)
  const encode = pixelEncoder(sprite)
  const resize = (image: PixelImage, w: number, h: number): PixelImage =>
    method === 'smooth' ? scaleSmooth(image, w, h, toRgba, encode) : scaleNearest(image, w, h)

  const tilesets = sprite.tilesets.map((tileset) => {
    const tileWidth = tileset.tileWidth * sx
    const tileHeight = tileset.tileHeight * sy
    if (!Number.isInteger(tileWidth) || !Number.isInteger(tileHeight)) throw new UserError('error.tilesScale')
    const { image } = tileset
    return { ...tileset, tileWidth, tileHeight, image: resize(image, tileWidth, image.height * sy) }
  })
  const scaleRect = ({ x, y, width: w, height: h }: Rect): Rect => {
    const left = Math.round(x * sx)
    const top = Math.round(y * sy)
    return {
      x: left, y: top,
      width: Math.max(1, Math.round((x + w) * sx) - left), height: Math.max(1, Math.round((y + h) * sy) - top),
    }
  }
  const scaled = mapCels(sprite, (image, cel, layer) => {
    const at = { x: Math.round(cel.x * sx), y: Math.round(cel.y * sy) }
    if (layer.type === 'tilemap') return at
    const rect = scaleRect(celBounds(sprite, layer, cel))
    // Referans görseli keskinliğini yitirmesin diye yalnızca gösterildiği boyut değişir.
    if (isReference(layer)) return { x: rect.x, y: rect.y, size: { width: rect.width, height: rect.height } }
    return { x: rect.x, y: rect.y, image: resize(image, rect.width, rect.height) }
  })
  const { selection } = sprite
  return {
    ...scaled, width, height, tilesets,
    slices: mapSlices(sprite, scaleRect),
    selection: selection && Mask.from(spriteBounds({ width, height }), (x, y) =>
      selection.has(Math.floor((x + 0.5) / sx), Math.floor((y + 0.5) / sy)),
    ),
  }
}

export function flipSprite(sprite: Sprite, axis: FlipAxis): Sprite {
  const { width, height, selection } = sprite
  const place = (rect: Rect): Rect =>
    axis === 'horizontal'
      ? { ...rect, x: width - rect.x - rect.width }
      : { ...rect, y: height - rect.y - rect.height }
  const flipped = flipCels(sprite, axis, place)
  return {
    ...flipped,
    slices: mapSlices(sprite, place),
    selection: selection && Mask.from(place(selection.bounds), (x, y) =>
      axis === 'horizontal' ? selection.has(width - 1 - x, y) : selection.has(x, height - 1 - y),
    ),
  }
}

/** Cel'leri çevirir ve place'in verdiği yere koyar. */
export function flipCels(
  sprite: Sprite,
  axis: FlipAxis,
  place: (bounds: Rect) => Rect,
  isTarget?: (layer: CelLayer, frameId: FrameId) => boolean,
): Sprite {
  const flag = axis === 'horizontal' ? TILE_FLIP_X : TILE_FLIP_Y
  return mapCels(sprite, (image, cel, layer) => {
    const { x, y } = place(celBounds(sprite, layer, cel))
    const flipped = flipImage(image, axis)
    return { x, y, image: layer.type === 'tilemap' ? mapCells(flipped, (cell) => (cell ^ flag) >>> 0) : flipped }
  }, isTarget)
}

/** Boş hücreler (0) olduğu gibi kalır. */
const mapCells = (image: PixelImage, change: (cell: number) => number): PixelImage =>
  PixelImage.from(image.width, image.height, image.mode, (x, y) => {
    const cell = image.getPixel(x, y)
    return tileId(cell) === 0 ? 0 : change(cell)
  })

export function rotateSprite(sprite: Sprite, turns: QuarterTurns): Sprite {
  const { width, height, selection } = sprite
  const size = turns === 2 ? { width, height } : { width: height, height: width }
  const place = ({ x, y, width: w, height: h }: Rect): Rect => {
    if (turns === 1) return { x: height - y - h, y: x, width: h, height: w }
    if (turns === 2) return { x: width - x - w, y: height - y - h, width: w, height: h }
    return { x: y, y: width - x - w, width: h, height: w }
  }
  const rotated = mapCels(sprite, (image, cel, layer) => {
    const { x, y, ...size } = place(celBounds(sprite, layer, cel))
    return { x, y, image: rotateContent(sprite, layer, image, turns), ...(cel.size && { size }) }
  })
  return {
    ...rotated, ...size,
    slices: mapSlices(sprite, place),
    selection: selection && Mask.from(place(selection.bounds), (x, y) => {
      if (turns === 1) return selection.has(y, height - 1 - x)
      return turns === 2 ? selection.has(width - 1 - x, height - 1 - y) : selection.has(width - 1 - y, x)
    }),
  }
}

/** Cel'in görüntüsünü döndürür; karo haritasında karolar da döner. */
export function rotateContent(sprite: Sprite, layer: CelLayer, image: PixelImage, turns: QuarterTurns): PixelImage {
  const turned = rotateImage(image, turns)
  if (layer.type === 'image') return turned
  if (turns !== 2) requireSquareTiles(sprite, layer)
  return mapCells(turned, (cell) => rotateCell(cell, turns))
}

function requireSquareTiles(sprite: Sprite, layer: CelLayer & { type: 'tilemap' }): void {
  const { tileWidth, tileHeight } = getTileset(sprite, layer.tilesetId)
  if (tileWidth !== tileHeight) throw new UserError('error.tilesNotSquare')
}

export function rotateCell(cell: number, turns: QuarterTurns): number {
  let flags = tileFlags(cell)
  for (let i = 0; i < turns; i++) {
    const x = (flags & TILE_FLIP_Y) === 0 ? TILE_FLIP_X : 0
    const y = (flags & TILE_FLIP_X) !== 0 ? TILE_FLIP_Y : 0
    flags = (x | y | (~flags & TILE_FLIP_DIAGONAL)) >>> 0
  }
  return (tileId(cell) | flags) >>> 0
}
