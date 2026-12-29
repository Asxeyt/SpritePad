import { celBounds, changedArea, renderFrame } from '../../../core/render'
import type { Rect } from '../../../core/geometry'
import type { PixelImage } from '../../../core/image'
import type { Palette } from '../../../core/palette'
import { pixelToRgba } from '../../../core/pixel-color'
import { celLayers, getCel, getImage, isReference, type FrameId, type Sprite } from '../../../core/sprite'
import type { SpriteDocument } from '../../../core/workspace'

/** Sprite'ın piksellerini gerçek boyutunda tutar; değişince yalnızca değişen alanı yeniler. */
export class SpriteSurface {
  readonly canvas = document.createElement('canvas')
  readonly #context = this.canvas.getContext('2d')!
  #shown: { sprite: Sprite; frameId: FrameId } | null = null

  update(sprite: Sprite, frameId: FrameId): void {
    const { width, height } = sprite
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width
      this.canvas.height = height
      this.#shown = null
    }
    const area =
      this.#shown?.frameId === frameId
        ? changedArea(this.#shown.sprite, sprite, frameId)
        : { x: 0, y: 0, width, height }
    this.#shown = { sprite, frameId }
    if (!area) return
    const pixels = renderFrame(sprite, frameId, area)
    this.#context.putImageData(new ImageData(pixels, area.width, area.height), area.x, area.y)
  }
}

/** Bellekte tutulan karelerin toplam piksel sınırı (yaklaşık 256 MB). */
const MAX_CACHED_PIXELS = 64_000_000

/** Karelerin çizilmiş hâlleri. Oynatırken ve onion skin'de her kare baştan hesaplanmaz. */
class SurfaceCache {
  /** En son kullanılan sonda */
  readonly #surfaces = new Map<FrameId, SpriteSurface>()

  get(sprite: Sprite, frameId: FrameId): SpriteSurface {
    const surface = this.#surfaces.get(frameId) ?? new SpriteSurface()
    this.#surfaces.delete(frameId)
    this.#surfaces.set(frameId, surface)
    surface.update(sprite, frameId)
    const limit = Math.max(1, Math.floor(MAX_CACHED_PIXELS / (sprite.width * sprite.height)))
    for (const id of this.#surfaces.keys()) {
      if (this.#surfaces.size <= limit) break
      this.#surfaces.delete(id)
    }
    return surface
  }
}

const caches = new WeakMap<SpriteDocument, SurfaceCache>()

/** Tuval ve önizleme penceresi aynı kareleri paylaşır. */
export function surfacesOf(document: SpriteDocument): SurfaceCache {
  let cache = caches.get(document)
  if (!cache) caches.set(document, (cache = new SurfaceCache()))
  return cache
}

/** Fare basılıyken çizilen ve henüz geçmişe girmemiş hâl; diğer bölmeler ve önizleme penceresi de gösterir. */
class LiveSprites {
  readonly #sprites = new WeakMap<SpriteDocument, { sprite: Sprite; owner: object }>()
  readonly #listeners = new Set<() => void>()

  get(document: SpriteDocument): Sprite | undefined {
    return this.#sprites.get(document)?.sprite
  }

  /** null: owner'ın süren bir çizimi yok. */
  set(document: SpriteDocument, owner: object, sprite: Sprite | null): void {
    const current = this.#sprites.get(document)
    if (sprite ? current?.sprite === sprite : current?.owner !== owner) return
    if (sprite) this.#sprites.set(document, { sprite, owner })
    else this.#sprites.delete(document)
    for (const listener of this.#listeners) listener()
  }

  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener)
    return () => this.#listeners.delete(listener)
  }
}

export const liveSprites = new LiveSprites()

/** Tuvalde kendi çözünürlüğüyle çizilen referans görseli. */
export interface ReferencePicture {
  readonly image: OffscreenCanvas
  readonly bounds: Rect
  /** 0-1 */
  readonly opacity: number
  /** Bütün çizim katmanlarının üstündeyse önde çizilir. */
  readonly isInFront: boolean
}

const referenceImages = new WeakMap<PixelImage, { palette: Palette; canvas: OffscreenCanvas }>()

export function referencesOf(sprite: Sprite, frameId: FrameId): ReferencePicture[] {
  const layers = celLayers(sprite.layers, true)
  const top = layers.findLastIndex((layer) => !isReference(layer))
  return layers.flatMap((layer, index) => {
    const cel = isReference(layer) ? getCel(sprite, layer.id, frameId) : undefined
    if (!cel) return []
    return [{
      image: referenceImage(sprite, getImage(sprite, cel.imageId)), bounds: celBounds(sprite, layer, cel),
      opacity: (layer.opacity / 255) * (cel.opacity / 255), isInFront: index > top,
    }]
  })
}

function referenceImage(sprite: Sprite, image: PixelImage): OffscreenCanvas {
  const cached = referenceImages.get(image)
  if (cached && (sprite.colorMode !== 'indexed' || cached.palette === sprite.palette)) return cached.canvas
  const { width, height } = image
  const toRgba = pixelToRgba(sprite)
  const colors = Uint32Array.from({ length: width * height }, (_, i) => toRgba(image.getPixel(i % width, Math.floor(i / width))))
  const canvas = new OffscreenCanvas(width, height)
  canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(colors.buffer), width, height), 0, 0)
  referenceImages.set(image, { palette: sprite.palette, canvas })
  return canvas
}
