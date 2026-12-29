import { blend } from './blend'
import { alpha, blendNormal, mul8 } from './color'
import { intersect, isEmptyRect, type Point, type Rect } from './geometry'
import { pixelToRgba } from './pixel-color'
import {
  celLayers, emptyPixel, getCel, getImage, getTileset, isReference, spriteBounds, type Cel, type CelLayer, type FrameId,
  type GroupLayer, type Layer, type Sprite,
} from './sprite'
import { tilePixel } from './tileset'

export interface RenderOptions {
  /** Referans katmanları da çizilsin mi? Dışa aktarırken çizilmez. */
  readonly references?: boolean
}

/** Görünen katmanları verilen alanda birleştirir. Sonuç, ImageData'ya doğrudan verilebilen RGBA baytlarıdır. */
export function renderFrame(
  sprite: Sprite,
  frameId: FrameId,
  area: Rect = spriteBounds(sprite),
  options?: RenderOptions,
): Uint8ClampedArray<ArrayBuffer> {
  return new Uint8ClampedArray(renderColors(sprite, frameId, area, options).buffer)
}

/** Ekranda görünen renk. Boş yerde alfa 0'dır. */
export function colorAt(sprite: Sprite, frameId: FrameId, { x, y }: Point): number {
  return renderColors(sprite, frameId, { x, y, width: 1, height: 1 }, { references: true })[0]
}

export function renderColors(
  sprite: Sprite,
  frameId: FrameId,
  area: Rect = spriteBounds(sprite),
  options: RenderOptions = {},
): Uint32Array<ArrayBuffer> {
  return renderLayers(sprite, sprite.layers, frameId, area, options)
}

/** Verilen katmanları (ağaç olarak) birleştirir. */
export function renderLayers(
  sprite: Sprite,
  layers: readonly Layer[],
  frameId: FrameId,
  area: Rect,
  options: RenderOptions = {},
): Uint32Array<ArrayBuffer> {
  const output = new Uint32Array(area.width * area.height)
  for (const { layer, cel } of renderOrder(sprite, layers, frameId, options)) {
    if (layer.type === 'group') {
      const inside = renderLayers(sprite, layer.children, frameId, area, options)
      for (let i = 0; i < output.length; i++) {
        if (inside[i] !== 0) output[i] = blend(layer.blendMode, output[i], inside[i], layer.opacity)
      }
    } else if (cel) {
      drawCel(sprite, layer, cel, area, output)
    }
  }
  return output
}

/** Kendi karışım ayarı olan grup önce kendi içinde birleştirilir; diğerleri içeriğine açılır. */
const isIsolated = ({ opacity, blendMode }: GroupLayer): boolean => opacity !== 255 || blendMode !== 'normal'

function renderOrder(sprite: Sprite, layers: readonly Layer[], frameId: FrameId, { references }: RenderOptions) {
  const items: { layer: Layer; cel?: Cel; order: number; z: number }[] = []
  const visit = (list: readonly Layer[]): void => {
    for (const layer of list) {
      if (!layer.visible) continue
      if (layer.type === 'group') {
        if (isIsolated(layer)) items.push({ layer, order: items.length, z: 0 })
        else visit(layer.children)
        continue
      }
      const cel = getCel(sprite, layer.id, frameId)
      const isSkipped = layer.type === 'image' && layer.reference && !references
      const z = cel?.zIndex ?? 0
      items.push({ layer, cel: isSkipped ? undefined : cel, order: items.length + z, z })
    }
  }
  visit(layers)
  return items.sort((a, b) => a.order - b.order || a.z - b.z)
}

/** Cel'in sprite üzerinde kapladığı alan. Karo haritasında hücreler piksele çevrilir. */
export function celBounds(sprite: Sprite, layer: CelLayer, cel: Cel): Rect {
  const { width, height } = getImage(sprite, cel.imageId)
  if (layer.type === 'image') return { x: cel.x, y: cel.y, width, height, ...cel.size }
  const { tileWidth, tileHeight } = getTileset(sprite, layer.tilesetId)
  return { x: cel.x, y: cel.y, width: width * tileWidth, height: height * tileHeight }
}

/** Cel'in, cel koordinatındaki ham pikselini veren işlev. Karo haritasında karonun pikselini bulur. */
export function celPixelReader(sprite: Sprite, layer: CelLayer, cel: Cel): (x: number, y: number) => number {
  const image = getImage(sprite, cel.imageId)
  if (layer.type === 'image') {
    const { size } = cel
    if (!size) return (x, y) => image.getPixel(x, y)
    return (x, y) =>
      image.getPixel(Math.floor(((x + 0.5) * image.width) / size.width), Math.floor(((y + 0.5) * image.height) / size.height))
  }
  const tileset = getTileset(sprite, layer.tilesetId)
  const { tileWidth, tileHeight } = tileset
  const empty = emptyPixel(sprite)
  return (x, y) => {
    const column = Math.floor(x / tileWidth)
    const row = Math.floor(y / tileHeight)
    return tilePixel(tileset, image.getPixel(column, row), x - column * tileWidth, y - row * tileHeight, empty)
  }
}

function drawCel(sprite: Sprite, layer: CelLayer, cel: Cel, area: Rect, output: Uint32Array): void {
  const visible = intersect(area, celBounds(sprite, layer, cel))
  if (isEmptyRect(visible)) return
  // Arka planda saydam sıra da sıradan bir renktir.
  const isBackground = layer.type === 'image' && layer.background
  const toRgba = isBackground && sprite.colorMode === 'indexed'
    ? (pixel: number) => ((sprite.palette[pixel] ?? 0) | 0xff000000) >>> 0
    : pixelToRgba(sprite)
  const read = celPixelReader(sprite, layer, cel)
  const opacity = mul8(layer.opacity, cel.opacity)
  const { blendMode } = layer

  for (let y = visible.y; y < visible.y + visible.height; y++) {
    let at = (y - area.y) * area.width + visible.x - area.x
    for (let x = visible.x; x < visible.x + visible.width; x++, at++) {
      const color = toRgba(read(x - cel.x, y - cel.y))
      if (alpha(color) === 0) continue
      output[at] =
        blendMode === 'normal' ? blendNormal(output[at], color, opacity) : blend(blendMode, output[at], color, opacity)
    }
  }
}

/** İki hâl arasında yeniden çizilmesi gereken alan. Hiçbir şey değişmediyse null. */
export function changedArea(before: Sprite, after: Sprite, frameId: FrameId): Rect | null {
  if (before === after) return null
  const everything = spriteBounds(after)
  const keys = ['width', 'height', 'colorMode', 'palette', 'transparentIndex', 'layers', 'tilesets'] as const
  if (keys.some((key) => before[key] !== after[key])) return everything

  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const layer of celLayers(after.layers)) {
    const oldCel = getCel(before, layer.id, frameId)
    const newCel = getCel(after, layer.id, frameId)
    // Referanslar ayrı bir görüntü olarak çizilir.
    if ((!oldCel && !newCel) || isReference(layer)) continue
    if (!oldCel || !newCel) return everything
    if ((['x', 'y', 'opacity', 'zIndex'] as const).some((key) => oldCel[key] !== newCel[key])) return everything
    const oldImage = getImage(before, oldCel.imageId)
    const newImage = getImage(after, newCel.imageId)
    if (oldImage === newImage) continue
    if (oldImage.width !== newImage.width || oldImage.height !== newImage.height) return everything
    if (layer.type === 'tilemap') return everything
    const area = newImage.changedBounds(oldImage)
    if (!area) continue
    left = Math.min(left, newCel.x + area.x)
    top = Math.min(top, newCel.y + area.y)
    right = Math.max(right, newCel.x + area.x + area.width)
    bottom = Math.max(bottom, newCel.y + area.y + area.height)
  }
  if (right < left) return null
  const changed = intersect({ x: left, y: top, width: right - left, height: bottom - top }, everything)
  return isEmptyRect(changed) ? null : changed
}
