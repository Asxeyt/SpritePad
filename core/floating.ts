import { blendNormal, alpha, gray, grayToRgba, red } from './color'
import { intersect, type Point, type Rect } from './geometry'
import { PixelImage } from './image'
import { Mask } from './mask'
import { pixelEncoder } from './pixel-color'
import { enlargeForRotation } from './resample'
import {
  drawOnCel, emptyPixel, findLayer, getCel, getImage, spriteBounds, type FrameId, type LayerId, type Sprite,
} from './sprite'
import type { Modifiers } from './tools'

/** Yüzen parçanın yeri: dönmeden önceki dikdörtgeni ve merkez çevresindeki açısı. */
export interface Placement {
  readonly x: number
  readonly y: number
  /** Eksi değer aynalar. */
  readonly width: number
  readonly height: number
  /** Derece, saat yönünde */
  readonly angle: number
}

/** nearest: her piksel en yakın pikselin aynısı. rotsprite: döndürürken kenarları düzgün tutar. */
export const ROTATION_METHODS = ['nearest', 'rotsprite'] as const
export type RotationMethod = (typeof ROTATION_METHODS)[number]

/** RotSprite parçayı 64 kat bellekle işler; bundan büyük parçalar düz yöntemle döner. */
const MAX_ROTSPRITE_PIXELS = 512 * 512

/** Belgede yüzen parça; görüntü katmanında Floating, karo katmanında LensFloating. */
export interface FloatingPiece {
  placement: Placement
  method: RotationMethod
  readonly label: 'command.edit.move' | 'command.edit.paste'
  readonly base: Sprite
  readonly sprite: Sprite
  readonly isMoved: boolean
}

/** Taşınan veya yapıştırılan parça. Yerine bırakılana kadar altındaki pikselleri bozmaz. */
export class Floating implements FloatingPiece {
  #placement: Placement
  #sprite: Sprite | null = null
  #method: RotationMethod = 'nearest'
  #enlarged: ReturnType<typeof enlargeForRotation> | null = null

  constructor(
    /** Vazgeçilirse dönülecek hâl. */
    readonly original: Sprite,
    /** Parça kaldırılmış hâl. */
    readonly base: Sprite,
    readonly layerId: LayerId,
    readonly frameId: FrameId,
    readonly pixels: PixelImage,
    /** Parçanın hangi pikselleri dolu; (0, 0) sol üstü. */
    readonly mask: Mask,
    at: Point,
    readonly label: 'command.edit.move' | 'command.edit.paste',
  ) {
    this.#placement = { ...at, width: pixels.width, height: pixels.height, angle: 0 }
  }

  get placement(): Placement {
    return this.#placement
  }

  set placement(placement: Placement) {
    this.#placement = placement
    this.#sprite = null
  }

  get method(): RotationMethod {
    return this.#method
  }

  set method(method: RotationMethod) {
    this.#method = method
    this.#sprite = null
  }

  /** Parçanın yeni yerine çizilmiş hâli. */
  get sprite(): Sprite {
    return (this.#sprite ??= this.#stamp())
  }

  /** Yalnızca kaldırılıp aynı yere bırakıldıysa değişiklik yoktur. */
  get isMoved(): boolean {
    const { x, y, width, height, angle } = this.#placement
    const { bounds } = this.original.selection ?? {}
    return (
      this.label === 'command.edit.paste' ||
      x !== bounds?.x || y !== bounds.y || width !== this.pixels.width || height !== this.pixels.height || angle !== 0
    )
  }

  #stamp(): Sprite {
    const { base, pixels, mask } = this
    const locate = inversePlacement(this.#placement)
    const area = intersect(placementBounds(this.#placement), spriteBounds(base))
    const empty = emptyPixel(base)
    const { angle, width, height } = this.#placement
    const isScaled = Math.abs(width) !== pixels.width || Math.abs(height) !== pixels.height
    const usesRotSprite =
      this.#method === 'rotsprite' && (angle % 90 !== 0 || isScaled) && pixels.width * pixels.height <= MAX_ROTSPRITE_PIXELS
    const enlarged = usesRotSprite ? (this.#enlarged ??= enlargeForRotation(pixels)) : null
    /** Parçanın bu noktaya düşen pikseli; parçanın dışında null. */
    const source = (x: number, y: number): number | null => {
      const { u, v } = locate(x, y)
      const px = Math.floor(exact(u * pixels.width))
      const py = Math.floor(exact(v * pixels.height))
      if (enlarged && u >= 0 && v >= 0 && u < 1 && v < 1) {
        const pixel = enlarged.pixels[Math.floor(v * enlarged.height) * enlarged.width + Math.floor(u * enlarged.width)]
        // Düzgünleşen kenar, maskenin bir pikselini aşabilir.
        return pixel !== empty || mask.has(px, py) ? pixel : null
      }
      return mask.has(px, py) ? pixels.getPixel(px, py) : null
    }
    const selection = Mask.from(area, (x, y) => source(x, y) !== null)
    const drawn = drawOnCel(base, this.layerId, this.frameId, (draft) => {
      for (let y = area.y; y < area.y + area.height; y++) {
        for (let x = area.x; x < area.x + area.width; x++) {
          const pixel = source(x, y) ?? empty
          if (pixel !== empty) draft.setPixel(x, y, over(base.colorMode, draft.getPixel(x, y), pixel))
        }
      }
    })
    return { ...drawn, selection }
  }
}

function over(mode: Sprite['colorMode'], under: number, pixel: number): number {
  if (mode === 'indexed') return pixel
  if (mode === 'rgb') return blendNormal(under, pixel, 255)
  const mixed = blendNormal(grayToRgba(under), grayToRgba(pixel), 255)
  return gray(red(mixed), alpha(mixed))
}

const RADIANS = Math.PI / 180
/** 90 derecenin katlarında kesin 0, 1 ve -1 versin diye çok küçük hatalar atılır. */
const exact = (value: number): number => Math.round(value * 1e12) / 1e12

/** Dönüş merkezi. 90 derecede en ile boy farkı tekse pikseller yarım kaymasın diye merkez de kaydırılır. */
function centerOf({ x, y, width, height, angle }: Placement): Point {
  const isSideways = Math.abs(angle % 180) === 90
  const shift = isSideways && (Math.abs(width) + Math.abs(height)) % 2 === 1 ? 0.5 : 0
  return { x: x + Math.abs(width) / 2 + shift, y: y + Math.abs(height) / 2 }
}

/** Parçanın dört köşesi; sol üstten saat yönünde. */
export function placementCorners(placement: Placement): Point[] {
  const center = centerOf(placement)
  const cos = exact(Math.cos(placement.angle * RADIANS))
  const sin = exact(Math.sin(placement.angle * RADIANS))
  const w = Math.abs(placement.width) / 2
  const h = Math.abs(placement.height) / 2
  return [[-w, -h], [w, -h], [w, h], [-w, h]].map(([x, y]) => ({
    x: center.x + x * cos - y * sin,
    y: center.y + x * sin + y * cos,
  }))
}

export function placementBounds(placement: Placement): Rect {
  const corners = placementCorners(placement)
  const left = Math.floor(Math.min(...corners.map(({ x }) => x)))
  const top = Math.floor(Math.min(...corners.map(({ y }) => y)))
  return {
    x: left,
    y: top,
    width: Math.ceil(Math.max(...corners.map(({ x }) => x))) - left,
    height: Math.ceil(Math.max(...corners.map(({ y }) => y))) - top,
  }
}

/** Kutunun tutamağı: x ve y, merkeze göre yönü (-1, 0 veya 1). */
export type Handle = 'move' | 'rotate' | { readonly x: -1 | 0 | 1; readonly y: -1 | 0 | 1 }

/** Tutamağı from'dan to'ya sürüklemenin sonucu. Noktalar kesirli sprite koordinatlarıdır. */
export function dragPlacement(
  start: Placement,
  handle: Handle,
  from: Point,
  to: Point,
  { constrain, fromCenter }: Modifiers,
): Placement {
  const [dx, dy] = [to.x - from.x, to.y - from.y]
  if (handle === 'move') {
    // Shift yalnızca yatay veya dikey taşır.
    const [mx, my] = !constrain ? [dx, dy] : Math.abs(dx) > Math.abs(dy) ? [dx, 0] : [0, dy]
    return { ...start, x: start.x + Math.round(mx), y: start.y + Math.round(my) }
  }
  const center = centerOf(start)
  if (handle === 'rotate') {
    const direction = (point: Point): number => Math.atan2(point.y - center.y, point.x - center.x) / RADIANS
    const step = constrain ? 15 : 1
    const angle = Math.round((start.angle + direction(to) - direction(from)) / step) * step
    return { ...start, angle: ((angle % 360) + 360) % 360 }
  }

  const cos = exact(Math.cos(start.angle * RADIANS))
  const sin = exact(Math.sin(start.angle * RADIANS))
  const [oldWidth, oldHeight] = [Math.abs(start.width), Math.abs(start.height)]
  const spread = fromCenter ? 2 : 1
  let width = oldWidth + handle.x * (dx * cos + dy * sin) * spread
  let height = oldHeight + handle.y * (dy * cos - dx * sin) * spread
  if (constrain && handle.x !== 0 && handle.y !== 0) {
    const ratio = Math.max(Math.abs(width) / oldWidth, Math.abs(height) / oldHeight)
    width = Math.sign(width || 1) * oldWidth * ratio
    height = Math.sign(height || 1) * oldHeight * ratio
  }
  // Boyut hiç sıfır olmaz; tutamak karşıya geçerse parça aynalanır.
  width = Math.round(width) || 1
  height = Math.round(height) || 1

  // Tutulan kenarın karşısı yerinde kalır; merkez, büyümenin yarısı kadar kayar.
  const [shiftX, shiftY] = fromCenter
    ? [0, 0]
    : [(handle.x * (width - oldWidth)) / 2, (handle.y * (height - oldHeight)) / 2]
  const middle = { x: center.x + shiftX * cos - shiftY * sin, y: center.y + shiftX * sin + shiftY * cos }
  const placement: Placement = {
    ...start,
    width: width * Math.sign(start.width), height: height * Math.sign(start.height),
    x: middle.x - Math.abs(width) / 2, y: middle.y - Math.abs(height) / 2,
  }
  // Dönmemiş parça piksel ızgarasına oturur.
  return start.angle === 0 ? { ...placement, x: Math.round(placement.x), y: Math.round(placement.y) } : placement
}

/** Ekrandaki pikselin, parçanın neresinden geldiğini bulan işlev; u ve v parçanın içinde 0-1 arasıdır. */
function inversePlacement(placement: Placement) {
  const center = centerOf(placement)
  const cos = exact(Math.cos(placement.angle * RADIANS))
  const sin = exact(Math.sin(placement.angle * RADIANS))
  return (x: number, y: number): { u: number; v: number } => {
    const dx = x + 0.5 - center.x
    const dy = y + 0.5 - center.y
    return { u: (dx * cos + dy * sin) / placement.width + 0.5, v: (dy * cos - dx * sin) / placement.height + 0.5 }
  }
}

/** Seçili pikselleri katmandan kaldırıp yüzen parça yapar. background, arka planda açılan yerin rengidir. */
export function liftSelection(
  sprite: Sprite,
  layerId: LayerId,
  frameId: FrameId,
  background: number,
): Floating | null {
  const { selection } = sprite
  if (!selection) return null
  const { bounds } = selection
  const { pixels, mask } = copyPixels(sprite, layerId, frameId, selection)
  return new Floating(
    sprite, clearPixels(sprite, layerId, frameId, selection, background), layerId, frameId, pixels, mask, bounds,
    'command.edit.move',
  )
}

/** Seçili piksellerin kopyasını yüzdürür; asılları yerinde kalır. */
export function floatCopy(sprite: Sprite, layerId: LayerId, frameId: FrameId): Floating | null {
  if (!sprite.selection) return null
  const { pixels, mask } = copyPixels(sprite, layerId, frameId, sprite.selection)
  return new Floating(sprite, sprite, layerId, frameId, pixels, mask, sprite.selection.bounds, 'command.edit.move')
}

/** Seçimdeki pikseller; seçim olmayan yerler boştur. */
export function copyPixels(sprite: Sprite, layerId: LayerId, frameId: FrameId, selection: Mask) {
  const { x, y, width, height } = selection.bounds
  const cel = getCel(sprite, layerId, frameId)
  const image = cel && getImage(sprite, cel.imageId)
  const empty = emptyPixel(sprite)
  const pixels = PixelImage.from(width, height, sprite.colorMode, (px, py) =>
    cel && image && selection.has(x + px, y + py) ? image.pixelOr(x + px - cel.x, y + py - cel.y, empty) : empty,
  )
  return { pixels, mask: selection.translate(-x, -y) }
}

export function clearPixels(
  sprite: Sprite,
  layerId: LayerId,
  frameId: FrameId,
  selection: Mask,
  background: number,
): Sprite {
  const layer = findLayer(sprite.layers, layerId)
  const isBackground = layer?.type === 'image' && layer.background
  const fill = isBackground ? pixelEncoder(sprite)((background | 0xff000000) >>> 0) : emptyPixel(sprite)
  return fillPixels(sprite, layerId, frameId, selection, () => fill)
}

export function fillPixels(
  sprite: Sprite,
  layerId: LayerId,
  frameId: FrameId,
  selection: Mask,
  paint: (current: number) => number,
): Sprite {
  const { x, y, width, height } = intersect(selection.bounds, spriteBounds(sprite))
  return drawOnCel(sprite, layerId, frameId, (draft) => {
    for (let py = y; py < y + height; py++) {
      for (let px = x; px < x + width; px++) {
        if (selection.has(px, py)) draft.setPixel(px, py, paint(draft.getPixel(px, py)))
      }
    }
  })
}
