import type { BlendMode } from './blend'
import { union, type Point, type Rect } from './geometry'
import { PixelImage, type ColorMode, type ImageDraft, type ImageMode } from './image'
import type { Mask } from './mask'
import { DEFAULT_PALETTE, type Palette } from './palette'
import type { Tileset } from './tileset'

export type LayerId = number
export type FrameId = number
export type ImageId = number

/** .aseprite dosyalarındaki, kullanıcının serbestçe doldurduğu alanlar. */
export interface UserData {
  /** Zaman çizelgesindeki işaret rengi; RGBA */
  readonly color?: number
  readonly note?: string
}

interface LayerBase extends UserData {
  readonly id: LayerId
  readonly name: string
  readonly visible: boolean
  readonly locked: boolean
  /** 0-255 */
  readonly opacity: number
  readonly blendMode: BlendMode
}

export interface ImageLayer extends LayerBase {
  readonly type: 'image'
  /** Saydam olamaz ve yerinden oynatılamaz; en altta durur. */
  readonly background: boolean
  /** Yalnızca ekranda görünür, dışa aktarılmaz. */
  readonly reference: boolean
}

export interface TilemapLayer extends LayerBase {
  readonly type: 'tilemap'
  readonly tilesetId: number
}

export interface GroupLayer extends LayerBase {
  readonly type: 'group'
  readonly collapsed: boolean
  readonly children: readonly Layer[]
}

/** Karelerde içeriği (cel) olan katman. */
export type CelLayer = ImageLayer | TilemapLayer
export type Layer = CelLayer | GroupLayer

export interface Frame {
  readonly id: FrameId
  /** Milisaniye */
  readonly duration: number
}

/** Bir katmanın bir karedeki içeriği. Aynı imageId'yi kullanan cel'ler birbirine bağlıdır. */
export interface Cel extends UserData {
  readonly imageId: ImageId
  readonly x: number
  readonly y: number
  /** 0-255 */
  readonly opacity: number
  /** Bu karede katman sırasından kaç basamak önde (+) veya arkada (-) çizileceği. */
  readonly zIndex: number
  /** Yalnızca referans katmanında: görüntünün sprite üzerinde kapladığı boyut. Yoksa görüntünün kendi boyutu. */
  readonly size?: { readonly width: number; readonly height: number }
}

export const TAG_DIRECTIONS = ['forward', 'reverse', 'pingpong', 'pingpongReverse'] as const
export type TagDirection = (typeof TAG_DIRECTIONS)[number]

/** Kare aralığına verilen ad; örneğin "yürüme". Kareler sıra numarasıyla tutulur, iki uç dahildir. */
export interface Tag extends UserData {
  readonly id: number
  readonly name: string
  readonly from: number
  readonly to: number
  readonly direction: TagDirection
  /** 0: sonsuz */
  readonly repeat: number
}

export interface SliceKey {
  /** Bu kareden sonraki anahtara kadar geçerlidir. */
  readonly frame: number
  readonly bounds: Rect
  /** 9 parçalı ölçekleme için orta bölge; bounds'a göre. */
  readonly center?: Rect
  readonly pivot?: Point
}

/** Sprite üzerinde adı olan dikdörtgen alan. */
export interface Slice extends UserData {
  readonly id: number
  readonly name: string
  readonly keys: readonly SliceKey[]
}

/**
 * Bir sprite'ın tek bir andaki hâli. Değiştirilemez: işlemler yeni bir Sprite döndürür
 * ve değişmeyen parçaları eskisiyle paylaşır.
 */
export interface Sprite {
  readonly width: number
  readonly height: number
  readonly colorMode: ColorMode
  /** Bir pikselin ekrandaki en ve boy oranı. */
  readonly pixelRatio: { readonly width: number; readonly height: number }
  readonly palette: Palette
  readonly transparentIndex: number
  /** Alttan üste */
  readonly layers: readonly Layer[]
  readonly frames: readonly Frame[]
  readonly cels: ReadonlyMap<string, Cel>
  readonly images: ReadonlyMap<ImageId, PixelImage>
  readonly tags: readonly Tag[]
  readonly slices: readonly Slice[]
  readonly tilesets: readonly Tileset[]
  /** null: seçim yok, her yere çizilebilir. */
  readonly selection: Mask | null
  readonly nextId: number
}

export const MAX_SPRITE_SIZE = 4096
export const DEFAULT_FRAME_DURATION = 100
export const MAX_FRAME_DURATION = 65535

export interface NewSpriteOptions {
  width: number
  height: number
  colorMode: ColorMode
}

export function isValidSpriteSize(size: number): boolean {
  return Number.isInteger(size) && size >= 1 && size <= MAX_SPRITE_SIZE
}

export const spriteBounds = ({ width, height }: Pick<Sprite, 'width' | 'height'>): Rect => ({
  x: 0, y: 0, width, height,
})

/** Hazır pikselleri tek katmanlı, tek kareli bir sprite'a koyar. */
export function spriteFromPixels(
  options: NewSpriteOptions & Partial<Pick<Sprite, 'palette' | 'transparentIndex'>>,
  layerName: string,
  pixelAt: (x: number, y: number) => number,
): Sprite {
  const { palette = DEFAULT_PALETTE, transparentIndex = 0 } = options
  const sprite: Sprite = { ...createSprite(options, layerName), palette, transparentIndex }
  return drawOnCel(sprite, sprite.layers[0].id, sprite.frames[0].id, (draft) => {
    for (let y = 0; y < draft.height; y++) {
      for (let x = 0; x < draft.width; x++) draft.setPixel(x, y, pixelAt(x, y))
    }
  })
}

export function createSprite(options: NewSpriteOptions, layerName: string): Sprite {
  const { width, height, colorMode } = options
  if (!isValidSpriteSize(width) || !isValidSpriteSize(height)) {
    throw new RangeError(`Sprite boyutu 1-${MAX_SPRITE_SIZE} arasında olmalı: ${width}x${height}`)
  }
  return {
    width,
    height,
    colorMode,
    pixelRatio: { width: 1, height: 1 },
    palette: DEFAULT_PALETTE,
    transparentIndex: 0,
    layers: [newImageLayer(1, layerName)],
    frames: [{ id: 2, duration: DEFAULT_FRAME_DURATION }],
    cels: new Map(),
    images: new Map(),
    tags: [],
    slices: [],
    tilesets: [],
    selection: null,
    nextId: 3,
  }
}

/** Boş (saydam) pikselin değeri. */
export function emptyPixel(
  { colorMode, transparentIndex }: Pick<Sprite, 'colorMode' | 'transparentIndex'>,
  mode: ImageMode = colorMode,
): number {
  return mode === 'indexed' ? transparentIndex : 0
}

const celKey = (layerId: LayerId, frameId: FrameId): string => `${layerId}/${frameId}`

export function getCel(sprite: Sprite, layerId: LayerId, frameId: FrameId): Cel | undefined {
  return sprite.cels.get(celKey(layerId, frameId))
}

export function getImage(sprite: Sprite, imageId: ImageId): PixelImage {
  const image = sprite.images.get(imageId)
  if (!image) throw new Error(`Görüntü bulunamadı: ${imageId}`)
  return image
}

export function getTileset(sprite: Sprite, id: number): Tileset {
  const tileset = sprite.tilesets.find((item) => item.id === id)
  if (!tileset) throw new Error(`Tileset bulunamadı: ${id}`)
  return tileset
}

// --- Katmanlar ---

const layerDefaults = { visible: true, locked: false, opacity: 255, blendMode: 'normal' } as const

export const newImageLayer = (id: LayerId, name: string): ImageLayer => ({
  type: 'image', id, name, ...layerDefaults, background: false, reference: false,
})
export const newTilemapLayer = (id: LayerId, name: string, tilesetId: number): TilemapLayer => ({
  type: 'tilemap', id, name, ...layerDefaults, tilesetId,
})
export const newGroupLayer = (id: LayerId, name: string, children: readonly Layer[] = []): GroupLayer => ({
  type: 'group', id, name, ...layerDefaults, collapsed: false, children,
})

export const isReference = (layer: Layer): boolean => layer.type === 'image' && layer.reference

export function findLayer(layers: readonly Layer[], id: LayerId): Layer | undefined {
  for (const layer of layers) {
    if (layer.id === id) return layer
    const found = layer.type === 'group' ? findLayer(layer.children, id) : undefined
    if (found) return found
  }
  return undefined
}

export function requireLayer(sprite: Sprite, id: LayerId): Layer {
  const layer = findLayer(sprite.layers, id)
  if (!layer) throw new Error(`Katman bulunamadı: ${id}`)
  return layer
}

/** Kökten katmana kadar olan yol; katmanın kendisi dahil. */
export function layerPath(layers: readonly Layer[], id: LayerId): Layer[] {
  for (const layer of layers) {
    if (layer.id === id) return [layer]
    const rest = layer.type === 'group' ? layerPath(layer.children, id) : []
    if (rest.length > 0) return [layer, ...rest]
  }
  return []
}

/** Ağaçtaki içerik katmanları, alttan üste. visibleOnly: gizli grupların içindekiler de atlanır. */
export function celLayers(layers: readonly Layer[], visibleOnly = false): CelLayer[] {
  return layers.flatMap((layer) => {
    if (visibleOnly && !layer.visible) return []
    return layer.type === 'group' ? celLayers(layer.children, visibleOnly) : [layer]
  })
}

/** Tek bir katmanın yerine sıfır, bir veya daha çok katman koyar. */
export function replaceLayer(
  layers: readonly Layer[],
  id: LayerId,
  replace: (layer: Layer) => readonly Layer[],
): readonly Layer[] {
  return layers.flatMap((layer): readonly Layer[] => {
    if (layer.id === id) return replace(layer)
    if (layer.type === 'group' && findLayer(layer.children, id)) {
      return [{ ...layer, children: replaceLayer(layer.children, id, replace) }]
    }
    return [layer]
  })
}

export type LayerPatch = Partial<
  Omit<ImageLayer, 'id' | 'type'> & Pick<GroupLayer, 'collapsed'> & Pick<TilemapLayer, 'tilesetId'>
>

export function updateLayer(sprite: Sprite, id: LayerId, patch: LayerPatch): Sprite {
  const layer = requireLayer(sprite, id)
  const isSame = Object.entries(patch).every(([key, value]) => layer[key as keyof Layer] === value)
  if (isSame) return sprite
  return { ...sprite, layers: replaceLayer(sprite.layers, id, () => [{ ...layer, ...patch } as Layer]) }
}

/** Yeni katmanı reference katmanının hemen üstüne koyar; verilmezse en üste. */
export function insertLayer(sprite: Sprite, layer: Layer, reference?: LayerId): Sprite {
  const layers =
    reference === undefined
      ? [...sprite.layers, layer]
      : replaceLayer(sprite.layers, reference, (below) => [below, layer])
  return { ...sprite, layers, nextId: Math.max(sprite.nextId, layer.id + 1) }
}

/** Katmanı ve içindekileri siler. İçerik katmanı kalmayacaksa hata verir. */
export function removeLayer(sprite: Sprite, id: LayerId): Sprite {
  const removed = celLayers([requireLayer(sprite, id)])
  const layers = replaceLayer(sprite.layers, id, () => [])
  const rest = celLayers(layers)
  if (rest.length === 0) throw new Error('Son katman silinemez')
  // Silinen haritanın karoları, başka katman kullanmıyorsa birlikte gider.
  const uses = (list: readonly CelLayer[], tilesetId: number): boolean =>
    list.some((layer) => layer.type === 'tilemap' && layer.tilesetId === tilesetId)
  const tilesets = sprite.tilesets.filter((item) => !uses(removed, item.id) || uses(rest, item.id))
  return dropOrphans({ ...sprite, layers, tilesets })
}

/** Katmanı hedefin üstüne, altına veya (grupsa) içine taşır. */
export function moveLayer(
  sprite: Sprite,
  id: LayerId,
  targetId: LayerId,
  place: 'above' | 'below' | 'into',
): Sprite {
  const layer = requireLayer(sprite, id)
  // Bir grup kendi içine taşınamaz.
  if (id === targetId || (layer.type === 'group' && findLayer(layer.children, targetId))) return sprite
  if (layer.type === 'image' && layer.background) return sprite
  const without = replaceLayer(sprite.layers, id, () => [])
  const layers = replaceLayer(without, targetId, (target) => {
    if (place === 'into') {
      return target.type === 'group' ? [{ ...target, children: [...target.children, layer] }] : [target, layer]
    }
    const isBackground = target.type === 'image' && target.background
    return place === 'above' || isBackground ? [target, layer] : [layer, target]
  })
  return { ...sprite, layers }
}

/** Katmanı içindekilerle birlikte kopyalar. Kopya kendi görüntülerini kullanır; bağlar kopyada da korunur. */
export function duplicateLayer(sprite: Sprite, id: LayerId, name: string): { sprite: Sprite; layerId: LayerId } {
  let { nextId } = sprite
  const cels = new Map(sprite.cels)
  const images = new Map(sprite.images)
  const copy = (layer: Layer): Layer => {
    const copyId = nextId++
    if (layer.type === 'group') return { ...layer, id: copyId, children: layer.children.map(copy) }
    const copiedImages = new Map<ImageId, ImageId>()
    for (const frame of sprite.frames) {
      const cel = getCel(sprite, layer.id, frame.id)
      if (!cel) continue
      if (!copiedImages.has(cel.imageId)) {
        copiedImages.set(cel.imageId, nextId)
        images.set(nextId++, getImage(sprite, cel.imageId))
      }
      cels.set(celKey(copyId, frame.id), { ...cel, imageId: copiedImages.get(cel.imageId)! })
    }
    return layer.type === 'image' ? { ...layer, id: copyId, background: false } : { ...layer, id: copyId }
  }
  const duplicate = { ...copy(requireLayer(sprite, id)), name }
  const layers = replaceLayer(sprite.layers, id, (layer) => [layer, duplicate])
  return { sprite: { ...sprite, layers, cels, images, nextId }, layerId: duplicate.id }
}

export function groupLayer(sprite: Sprite, id: LayerId, name: string): { sprite: Sprite; layerId: LayerId } {
  const layerId = sprite.nextId
  const layers = replaceLayer(sprite.layers, id, (layer) => [newGroupLayer(layerId, name, [layer])])
  return { sprite: { ...sprite, layers, nextId: layerId + 1 }, layerId }
}

export function ungroupLayer(sprite: Sprite, id: LayerId): Sprite {
  const layers = replaceLayer(sprite.layers, id, (layer) => (layer.type === 'group' ? layer.children : [layer]))
  return { ...sprite, layers }
}

// --- Kareler ---

/** Yeni boş kareyi verilen sıraya (verilmezse sona) ekler. */
export function addFrame(
  sprite: Sprite,
  duration = DEFAULT_FRAME_DURATION,
  index = sprite.frames.length,
): { sprite: Sprite; frameId: FrameId } {
  const frameId = sprite.nextId
  const frames = sprite.frames.toSpliced(index, 0, { id: frameId, duration })
  let next: Sprite = { ...shiftFrameIndexes(sprite, index, 1), frames, nextId: frameId + 1 }
  // Referans görseli yeni karelerde de görünür.
  const neighbor = sprite.frames[Math.max(0, index - 1)]
  for (const layer of celLayers(sprite.layers)) {
    if (isReference(layer) && getCel(sprite, layer.id, neighbor.id)) next = linkCel(next, layer.id, neighbor.id, frameId)
  }
  return { sprite: next, frameId }
}

/** Kareler eklenince etiket ve slice'ların sıra numaralarını kaydırır. */
function shiftFrameIndexes(sprite: Sprite, index: number, count: number): Sprite {
  return {
    ...sprite,
    // Etiketin içine veya hemen sonuna eklenen kare etikete dahil olur.
    tags: sprite.tags.map((tag) => ({
      ...tag,
      from: tag.from >= index && index > 0 ? tag.from + count : tag.from,
      to: tag.to >= index || tag.to === index - 1 ? tag.to + count : tag.to,
    })),
    slices: sprite.slices.map((slice) => ({
      ...slice,
      keys: slice.keys.map((key) =>
        key.frame >= index && key.frame > 0 ? { ...key, frame: key.frame + count } : key,
      ),
    })),
  }
}

/** from-to (dahil) karelerini siler. En az bir kare kalmalıdır. */
export function removeFrames(sprite: Sprite, from: number, to = from): Sprite {
  const count = to - from + 1
  if (count >= sprite.frames.length) throw new Error('Son kare silinemez')
  const map = (index: number): number => (index > to ? index - count : Math.min(index, from))
  const tags = sprite.tags
    .filter((tag) => tag.from < from || tag.to > to)
    .map((tag) => ({ ...tag, from: map(tag.from), to: tag.to > to ? tag.to - count : Math.min(tag.to, from - 1) }))
  const slices = sprite.slices.map((slice) => {
    // Aynı kareye düşen anahtarlardan sonuncusu geçerlidir.
    const keys = new Map(slice.keys.map((key) => [map(key.frame), key]))
    return { ...slice, keys: [...keys].map(([frame, key]) => ({ ...key, frame })) }
  })
  return dropOrphans({ ...sprite, tags, slices, frames: sprite.frames.toSpliced(from, count) })
}

/** from-to karelerinin kopyasını hemen arkalarına ekler. */
export function duplicateFrames(sprite: Sprite, from: number, to: number, linked = false): Sprite {
  let next = sprite
  sprite.frames.slice(from, to + 1).forEach((frame, offset) => {
    const added = addFrame(next, frame.duration, to + 1 + offset)
    next = added.sprite
    for (const layer of celLayers(sprite.layers)) {
      const cel = getCel(sprite, layer.id, frame.id)
      if (cel) next = putCel(next, layer.id, added.frameId, linked ? cel : copyImage(next, cel))
    }
  })
  return next
}

type CelContent = Omit<Cel, 'imageId'> & { readonly image: PixelImage }

const copyImage = (sprite: Sprite, { imageId, ...cel }: Cel): CelContent => ({
  ...cel, image: getImage(sprite, imageId),
})

export function reverseFrames(sprite: Sprite, from: number, to: number): Sprite {
  if (from >= to) return sprite
  const part = sprite.frames.slice(from, to + 1).reverse()
  return { ...sprite, frames: sprite.frames.toSpliced(from, part.length, ...part) }
}

/** from-to karelerini, silinmelerinden önceki sıraya göre target'ın önüne taşır. */
export function moveFrames(sprite: Sprite, from: number, to: number, target: number): Sprite {
  if (target >= from && target <= to + 1) return sprite
  const count = to - from + 1
  const part = sprite.frames.slice(from, to + 1)
  const rest = sprite.frames.toSpliced(from, count)
  return { ...sprite, frames: rest.toSpliced(target > to ? target - count : target, 0, ...part) }
}

export function setFrameDuration(sprite: Sprite, from: number, to: number, duration: number): Sprite {
  if (sprite.frames.every((frame, index) => index < from || index > to || frame.duration === duration)) return sprite
  return {
    ...sprite,
    frames: sprite.frames.map((frame, index) => (index >= from && index <= to ? { ...frame, duration } : frame)),
  }
}

// --- Cel'ler ---

/**
 * Cel'in görüntüsüne, sprite koordinatlarıyla çizer; cel yoksa oluşturur, sprite'ı örtmüyorsa büyütür.
 * Bağlı cel'lerin hepsi değişir.
 */
export function drawOnCel(
  sprite: Sprite,
  layerId: LayerId,
  frameId: FrameId,
  draw: (draft: ImageDraft) => void,
): Sprite {
  if (requireCelSlot(sprite, layerId, frameId).type !== 'image') throw new Error('Bu katmana piksel çizilemez')
  const cel = getCel(sprite, layerId, frameId)
  if (!cel) {
    const blank = PixelImage.blank(sprite.width, sprite.height, sprite.colorMode, emptyPixel(sprite))
    const image = blank.edit(draw)
    return image === blank ? sprite : putCel(sprite, layerId, frameId, { image })
  }

  const stored = getImage(sprite, cel.imageId)
  const area = union(spriteBounds(sprite), { x: cel.x, y: cel.y, width: stored.width, height: stored.height })
  const isCovered = area.width === stored.width && area.height === stored.height
  const before = isCovered ? stored : placeImage(stored, cel, area, emptyPixel(sprite))
  const { x: dx, y: dy } = area
  const after = before.edit((draft) =>
    draw(
      dx === 0 && dy === 0
        ? draft
        : {
            width: sprite.width,
            height: sprite.height,
            getPixel: (x, y) => draft.getPixel(x - dx, y - dy),
            setPixel: (x, y, value) => draft.setPixel(x - dx, y - dy, value),
          },
    ),
  )
  if (after === before) return sprite
  const images = new Map(sprite.images).set(cel.imageId, after)
  return updateCel({ ...sprite, images }, layerId, frameId, { x: dx, y: dy })
}

/** Görüntüyü, area'yı kaplayan daha büyük (veya küçük) bir görüntünün içine yerleştirir. */
export function placeImage(image: PixelImage, at: Point, area: Rect, empty: number): PixelImage {
  return PixelImage.from(area.width, area.height, image.mode, (x, y) =>
    image.pixelOr(x + area.x - at.x, y + area.y - at.y, empty),
  )
}

/** Cel'i koyar. image verilirse yeni bir görüntü olur, imageId verilirse o görüntüye bağlanır. */
export function putCel(
  sprite: Sprite,
  layerId: LayerId,
  frameId: FrameId,
  content: Cel | (Partial<CelContent> & Pick<CelContent, 'image'>),
): Sprite {
  requireCelSlot(sprite, layerId, frameId)
  const cels = new Map(sprite.cels)
  if ('imageId' in content) {
    cels.set(celKey(layerId, frameId), content)
    return dropOrphans({ ...sprite, cels })
  }
  const { image, ...rest } = content
  const imageId = sprite.nextId
  cels.set(celKey(layerId, frameId), { imageId, x: 0, y: 0, opacity: 255, zIndex: 0, ...rest })
  const images = new Map(sprite.images).set(imageId, image)
  return dropOrphans({ ...sprite, cels, images, nextId: imageId + 1 })
}

export function removeCel(sprite: Sprite, layerId: LayerId, frameId: FrameId): Sprite {
  if (!getCel(sprite, layerId, frameId)) return sprite
  const cels = new Map(sprite.cels)
  cels.delete(celKey(layerId, frameId))
  return dropOrphans({ ...sprite, cels })
}

/** Bağlı cel'ler konum ve opaklığı da paylaşır; zIndex her karenin kendisinindir. */
export function updateCel(
  sprite: Sprite,
  layerId: LayerId,
  frameId: FrameId,
  { zIndex, ...shared }: Partial<Omit<Cel, 'imageId'>>,
): Sprite {
  const target = getCel(sprite, layerId, frameId)
  if (!target) throw new Error('Değiştirilecek cel boş')
  const cels = new Map(sprite.cels)
  for (const frame of sprite.frames) {
    const cel = getCel(sprite, layerId, frame.id)
    if (cel?.imageId === target.imageId) cels.set(celKey(layerId, frame.id), { ...cel, ...shared })
  }
  const key = celKey(layerId, frameId)
  cels.set(key, { ...cels.get(key)!, zIndex: zIndex ?? target.zIndex })
  return { ...sprite, cels }
}

export function moveCel(sprite: Sprite, layerId: LayerId, frameId: FrameId, x: number, y: number): Sprite {
  const cel = getCel(sprite, layerId, frameId)
  if (cel?.x === x && cel.y === y) return sprite
  return updateCel(sprite, layerId, frameId, { x, y })
}

/** Hedef karede, kaynak karedeki görüntünün aynısını kullanan bağlı bir cel oluşturur. */
export function linkCel(sprite: Sprite, layerId: LayerId, from: FrameId, to: FrameId): Sprite {
  const source = getCel(sprite, layerId, from)
  if (!source) throw new Error('Bağlanacak cel boş')
  return putCel(sprite, layerId, to, source)
}

/** Cel'i bağlı olduğu diğerlerinden ayırır; bundan sonra yalnızca kendisi değişir. */
export function unlinkCel(sprite: Sprite, layerId: LayerId, frameId: FrameId): Sprite {
  const cel = getCel(sprite, layerId, frameId)
  if (!cel || !isLinked(sprite, layerId, frameId)) return sprite
  return putCel(sprite, layerId, frameId, copyImage(sprite, cel))
}

export function isLinked(sprite: Sprite, layerId: LayerId, frameId: FrameId): boolean {
  const imageId = getCel(sprite, layerId, frameId)?.imageId
  return (
    imageId !== undefined &&
    sprite.frames.some((frame) => frame.id !== frameId && getCel(sprite, layerId, frame.id)?.imageId === imageId)
  )
}

/** Her görüntüyü bir kez dönüştürür; onu kullanan cel'lerin konumunu da birlikte verir. */
export function mapCels(
  sprite: Sprite,
  change: (
    image: PixelImage,
    cel: Cel,
    layer: CelLayer,
    frameId: FrameId,
  ) => Partial<CelContent> | null,
  isTarget: (layer: CelLayer, frameId: FrameId) => boolean = () => true,
): Sprite {
  const cels = new Map(sprite.cels)
  const images = new Map(sprite.images)
  const results = new Map<ImageId, Partial<Cel> | null>()
  const slots = celLayers(sprite.layers).flatMap((layer) => sprite.frames.map((frame) => ({ layer, frame })))
  // Bağlı cel'lerden biri hedefse hepsi birlikte değişir.
  const targets = new Set(
    slots.filter(({ layer, frame }) => isTarget(layer, frame.id)).map(({ layer, frame }) => getCel(sprite, layer.id, frame.id)?.imageId),
  )
  for (const { layer, frame } of slots) {
    const cel = getCel(sprite, layer.id, frame.id)
    if (!cel || !targets.has(cel.imageId)) continue
    if (!results.has(cel.imageId)) {
      const result = change(getImage(sprite, cel.imageId), cel, layer, frame.id)
      const { image, ...patch } = result ?? {}
      if (image) images.set(cel.imageId, image)
      results.set(cel.imageId, result && patch)
    }
    const patch = results.get(cel.imageId)
    if (patch) cels.set(celKey(layer.id, frame.id), { ...cel, ...patch })
    else cels.delete(celKey(layer.id, frame.id))
  }
  return dropOrphans({ ...sprite, cels, images })
}

function requireCelSlot(sprite: Sprite, layerId: LayerId, frameId: FrameId): CelLayer {
  const layer = requireLayer(sprite, layerId)
  if (layer.type === 'group') throw new Error('Gruba çizilemez')
  if (!sprite.frames.some((frame) => frame.id === frameId)) {
    throw new Error(`Kare bulunamadı: ${frameId}`)
  }
  return layer
}

/** Silinen katman ve karelerin cel'lerini, ardından kimsenin kullanmadığı görüntüleri atar. */
export function dropOrphans(sprite: Sprite): Sprite {
  const cels = new Map<string, Cel>()
  const images = new Map<ImageId, PixelImage>()
  for (const layer of celLayers(sprite.layers)) {
    for (const frame of sprite.frames) {
      const cel = getCel(sprite, layer.id, frame.id)
      if (!cel) continue
      cels.set(celKey(layer.id, frame.id), cel)
      images.set(cel.imageId, getImage(sprite, cel.imageId))
    }
  }
  return { ...sprite, cels, images }
}
