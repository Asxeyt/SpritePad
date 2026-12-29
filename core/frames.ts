import { PixelImage } from './image'
import {
  addFrame, celLayers, emptyPixel, getCel, getImage, insertLayer, linkCel, newImageLayer, putCel, removeCel,
  type CelLayer, type LayerId, type Sprite, type Tag,
} from './sprite'
import { pixelEncoder, pixelToRgba } from './pixel-color'

/** Kopyalanan kareler: alındıkları sprite'ın o anki hâli ve aralık. */
export interface FrameClip {
  readonly sprite: Sprite
  readonly from: number
  readonly to: number
}

/** Kareleri index sırasına ekler. Katmanlar önce kimliğe, olmazsa ada ve sıraya göre eşleşir. */
export function pasteFrames(sprite: Sprite, { sprite: source, from, to }: FrameClip, index: number): Sprite {
  let result = sprite
  const sourceLayers = celLayers(source.layers)
  const targetLayers = celLayers(sprite.layers)
  const used = new Set<LayerId>()
  const targetOf = new Map<LayerId, CelLayer | null>()
  for (const layer of sourceLayers) {
    const match = targetLayers.find(
      (item) => item.type === layer.type && item.name === layer.name && !used.has(item.id) &&
        (item.type !== 'tilemap' || source.tilesets.includes(sprite.tilesets.find(({ id }) => id === item.tilesetId)!)),
    )
    if (match) used.add(match.id)
    targetOf.set(layer.id, match ?? null)
  }

  const toRgba = pixelToRgba(source)
  const encode = pixelEncoder(sprite)
  const empty = emptyPixel(sprite)
  const isSameColors = source.colorMode === sprite.colorMode &&
    (source.colorMode !== 'indexed' || (source.palette === sprite.palette && source.transparentIndex === sprite.transparentIndex))
  const convert = (image: PixelImage): PixelImage =>
    isSameColors || image.mode === 'tilemap'
      ? image
      : PixelImage.from(image.width, image.height, sprite.colorMode, (x, y) => {
          const color = toRgba(image.getPixel(x, y))
          return color === 0 ? empty : encode(color)
        })

  source.frames.slice(from, to + 1).forEach((frame, offset) => {
    const added = addFrame(result, frame.duration, index + offset)
    result = added.sprite
    for (const layer of sourceLayers) {
      const cel = getCel(source, layer.id, frame.id)
      if (!cel) continue
      let target = targetOf.get(layer.id)
      if (!target) {
        if (layer.type === 'tilemap') continue
        // Hedefte karşılığı olmayan katman, içeriği kaybolmasın diye eklenir.
        const id = result.nextId
        target = { ...newImageLayer(id, layer.name), opacity: layer.opacity, blendMode: layer.blendMode }
        result = insertLayer(result, target, result.layers[result.layers.length - 1].id)
        targetOf.set(layer.id, target)
      }
      const { imageId, ...rest } = cel
      result = putCel(result, target.id, added.frameId, { ...rest, image: convert(getImage(source, imageId)) })
    }
  })
  return result
}

/** from-to karelerindeki cel'leri target sırasından başlayarak taşır veya kopyalar; oradakilerin yerini alırlar. */
export function moveCels(
  sprite: Sprite,
  layerId: LayerId,
  from: number,
  to: number,
  targetLayerId: LayerId,
  target: number,
  isCopy: boolean,
): Sprite {
  if (layerId === targetLayerId && target === from) return sprite
  const [layer, targetLayer] = [layerId, targetLayerId].map((id) => celLayers(sprite.layers).find((item) => item.id === id))
  if (!layer || !targetLayer || layer.type !== targetLayer.type) return sprite
  const cels = sprite.frames.slice(from, to + 1).map(({ id }) => getCel(sprite, layerId, id))
  let result = sprite
  if (!isCopy) for (const { id } of sprite.frames.slice(from, to + 1)) result = removeCel(result, layerId, id)
  /** Birbirine bağlı cel'ler yeni yerlerinde de bağlı kalır. */
  const placed = new Map<number, number>()
  cels.forEach((cel, offset) => {
    const frame = result.frames[target + offset]
    if (!frame) return
    if (!cel) {
      result = removeCel(result, targetLayerId, frame.id)
      return
    }
    const { imageId, ...rest } = cel
    const linkedFrame = placed.get(imageId)
    if (linkedFrame !== undefined) result = linkCel(result, targetLayerId, linkedFrame, frame.id)
    else result = putCel(result, targetLayerId, frame.id, { ...rest, image: getImage(sprite, imageId) })
    placed.set(imageId, frame.id)
  })
  return result
}

/** Aralıktaki cel'leri ilk dolu cel'e bağlar; hepsi aynı görüntüyü gösterir. */
export function linkCels(sprite: Sprite, layerId: LayerId, from: number, to: number): Sprite {
  const frames = sprite.frames.slice(from, to + 1)
  const source = frames.find(({ id }) => getCel(sprite, layerId, id))
  if (!source) return sprite
  const imageId = getCel(sprite, layerId, source.id)!.imageId
  let result = sprite
  for (const { id } of frames) {
    if (getCel(result, layerId, id)?.imageId !== imageId) result = linkCel(result, layerId, source.id, id)
  }
  return result
}

// --- Etiketler ---

export type TagValues = Omit<Tag, 'id'>

export function addTag(sprite: Sprite, tag: TagValues): Sprite {
  const added = { ...tag, id: sprite.nextId }
  return { ...sprite, nextId: added.id + 1, tags: sortTags([...sprite.tags, added]) }
}

export const updateTag = (sprite: Sprite, id: number, patch: Partial<TagValues>): Sprite => ({
  ...sprite, tags: sortTags(sprite.tags.map((tag) => (tag.id === id ? { ...tag, ...patch } : tag))),
})

export const removeTag = (sprite: Sprite, id: number): Sprite => ({
  ...sprite, tags: sprite.tags.filter((tag) => tag.id !== id),
})

const sortTags = (tags: Tag[]): Tag[] => tags.sort((a, b) => a.from - b.from || b.to - a.to)

/** Çakışan etiketleri alt alta satırlara dağıtır. */
export function tagLanes(tags: readonly Tag[]): Tag[][] {
  const lanes: Tag[][] = []
  for (const tag of tags) {
    const lane = lanes.find((items) => items.every((item) => item.to < tag.from || item.from > tag.to))
    if (lane) lane.push(tag)
    else lanes.push([tag])
  }
  return lanes
}
