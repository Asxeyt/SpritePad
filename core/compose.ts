import { rgba } from './color'
import { union, type Rect } from './geometry'
import { PixelImage } from './image'
import { pixelEncoder } from './pixel-color'
import { celBounds, renderLayers } from './render'
import {
  celLayers, dropOrphans, getCel, isReference, layerPath, newImageLayer, placeImage, putCel, removeLayer, replaceLayer,
  mapCels, requireLayer, spriteBounds, updateLayer, type FrameId, type Layer, type LayerId, type Sprite,
} from './sprite'

/** Verilen katmanların kapladığı alan; sprite'ın dışına taşan pikseller de korunsun diye. */
function contentArea(sprite: Sprite, layers: readonly Layer[], frameId: FrameId): Rect | null {
  let area: Rect | null = null
  for (const layer of celLayers(layers, true)) {
    const cel = getCel(sprite, layer.id, frameId)
    if (!cel || isReference(layer)) continue
    const bounds = celBounds(sprite, layer, cel)
    area = area ? union(area, bounds) : bounds
  }
  return area
}

/** Katmanları tek bir görüntü katmanında birleştirir ve cel'lerini result katmanına koyar. */
function renderInto(sprite: Sprite, source: Sprite, layers: readonly Layer[], resultId: LayerId): Sprite {
  const encode = pixelEncoder(source)
  let result = sprite
  for (const { id: frameId } of source.frames) {
    const area = contentArea(source, layers, frameId)
    if (!area) continue
    const colors = renderLayers(source, layers, frameId, area)
    const image = PixelImage.from(area.width, area.height, source.colorMode, (x, y) => encode(colors[y * area.width + x]))
    result = putCel(result, resultId, frameId, { image, x: area.x, y: area.y })
  }
  return result
}

/** Hemen alttaki kardeş katman; grup veya karo haritasıyla da birleşilebilir. */
export function layerBelow(sprite: Sprite, id: LayerId): Layer | undefined {
  const parent = layerPath(sprite.layers, id).at(-2)
  const siblings = parent?.type === 'group' ? parent.children : sprite.layers
  return siblings[siblings.findIndex((layer) => layer.id === id) - 1]
}

/** Katmanı altındakiyle birleştirir. Alttakinin adı, kilidi ve karışım modu kalır. */
export function mergeDown(sprite: Sprite, id: LayerId): { sprite: Sprite; layerId: LayerId } {
  const top = requireLayer(sprite, id)
  const below = layerBelow(sprite, id)
  if (!below) throw new Error('Altta birleştirilecek katman yok')
  const layerId = sprite.nextId
  const isBackground = below.type === 'image' && below.background
  const merged = {
    ...newImageLayer(layerId, below.name), blendMode: below.blendMode, visible: below.visible,
    locked: below.locked, background: isBackground,
  }
  let result: Sprite = {
    ...sprite,
    nextId: layerId + 1,
    layers: replaceLayer(sprite.layers, below.id, (layer) => [layer, merged]),
  }
  result = renderInto(result, sprite, [{ ...below, visible: true, blendMode: 'normal' }, top], layerId)
  return { sprite: removeLayer(removeLayer(result, id), below.id), layerId }
}

/** Görünen katmanları tek katmanda birleştirir; gizli olanlar silinir. */
export function flattenLayers(sprite: Sprite, name: string): { sprite: Sprite; layerId: LayerId } {
  const layerId = sprite.nextId
  const [bottom] = sprite.layers
  const background = bottom.type === 'image' && bottom.background && bottom.visible
  // Referanslar çizime karışmaz, ayrı katman olarak kalır.
  const references = celLayers(sprite.layers).filter(isReference)
  const empty = dropOrphans({
    ...sprite, nextId: layerId + 1, layers: [{ ...newImageLayer(layerId, name), background }, ...references],
  })
  return { sprite: renderInto(empty, sprite, sprite.layers, layerId), layerId }
}

/** Katmanı en alta indirir ve boş pikselleri renkle doldurur. */
export function toBackground(sprite: Sprite, id: LayerId, color: number): Sprite {
  const layer = requireLayer(sprite, id)
  if (layer.type !== 'image' || layer.background) return sprite
  const area = spriteBounds(sprite)
  const opaque = (color | 0xff000000) >>> 0
  const encode = pixelEncoder(sprite)
  // Renk moduna çevrilen dolgu saydam sıraya denk gelmesin diye en yakın opak renk seçilir.
  const filled = (frameId: FrameId): PixelImage => {
    const colors = renderLayers(sprite, [{ ...layer, visible: true, blendMode: 'normal' }], frameId, area)
    const under = PixelImage.blank(area.width, area.height, sprite.colorMode, encode(opaque))
    return under.edit((draft) => {
      colors.forEach((value, index) => {
        if (value !== 0) draft.setPixel(index % area.width, Math.floor(index / area.width), encode(overOpaque(opaque, value)))
      })
    })
  }
  let result: Sprite = {
    ...sprite,
    layers: [
      { ...layer, background: true, locked: false, opacity: 255, blendMode: 'normal', visible: true },
      ...replaceLayer(sprite.layers, id, () => []),
    ],
  }
  for (const { id: frameId } of sprite.frames) result = putCel(result, id, frameId, { image: filled(frameId) })
  return result
}

/** Yarı saydam pikseli opak zemine oturtur. */
export function overOpaque(under: number, color: number): number {
  const a = color >>> 24
  const mix = (shift: number): number => {
    const from = (under >>> shift) & 0xff
    return Math.round(from + ((((color >>> shift) & 0xff) - from) * a) / 255)
  }
  return rgba(mix(0), mix(8), mix(16))
}

export const fromBackground = (sprite: Sprite, id: LayerId, name: string): Sprite =>
  updateLayer(sprite, id, { background: false, name })

/** Sprite'ı örtmeyen arka plan cel'lerini renkle tamamlar; tuval büyüyünce gerekir. */
export function coverBackground(sprite: Sprite, color: number): Sprite {
  const fill = pixelEncoder(sprite)((color | 0xff000000) >>> 0)
  return mapCels(
    sprite,
    (image, cel) => ({ image: placeImage(image, cel, spriteBounds(sprite), fill), x: 0, y: 0 }),
    (layer) => layer.type === 'image' && layer.background,
  )
}

/** Görünen her şeyi, tüm kareleri hesaba katarak çevreleyen alan. */
export function visibleContentBounds(sprite: Sprite): Rect | null {
  let area: Rect | null = null
  for (const { id: frameId } of sprite.frames) {
    const colors = renderLayers(sprite, sprite.layers, frameId, spriteBounds(sprite))
    const image = PixelImage.from(sprite.width, sprite.height, 'rgb', (x, y) => colors[y * sprite.width + x])
    const bounds = image.contentBounds(0)
    if (bounds) area = area ? union(area, bounds) : bounds
  }
  return area
}
