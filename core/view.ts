import type { Point } from './geometry'

const STEPS = [
  1 / 32, 1 / 16, 1 / 12, 1 / 8, 1 / 6, 1 / 4, 1 / 3, 1 / 2,
  1, 2, 3, 4, 5, 6, 8, 10, 12, 16, 20, 24, 32, 40, 48, 64, 96, 128,
]
export const MIN_ZOOM = STEPS[0]
export const MAX_ZOOM = STEPS[STEPS.length - 1]

/** Sprite'ın ekrandaki yeri. */
export interface View {
  /** Kullanıcının seçtiği yakınlık. */
  readonly zoom: number
  /** Bir sprite pikselinin ekrandaki gerçek boyutu; bkz. pixelScale. */
  readonly scale: number
  /** Sprite'ın sol üst köşesinin görünümdeki yeri. */
  readonly x: number
  readonly y: number
}

/** Piksel oranı kare olmayan sprite'larda en ve boy ayrı ölçeklenir. */
export interface StretchedView extends View {
  readonly scaleX: number
  readonly scaleY: number
}

export const stretchView = (view: View, ratio: Size): StretchedView => ({
  ...view, scaleX: view.scale * ratio.width, scaleY: view.scale * ratio.height,
})

interface Size {
  readonly width: number
  readonly height: number
}

/**
 * Sprite'ı görünüme sığdıran yakınlaştırma. Pikseller eşit kalsın diye yalnızca
 * tam katlar (1, 2, 3...) veya tam bölümler (1/2, 1/3...) döner.
 */
export function fitZoom(view: Size, sprite: Size): number {
  const scale = Math.min(view.width / sprite.width, view.height / sprite.height)
  if (!(scale > 0)) return 1
  const zoom = scale >= 1 ? Math.floor(scale) : 1 / Math.ceil(1 / scale)
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom))
}

export function stepZoom(zoom: number, direction: 1 | -1): number {
  // Ondalık yuvarlama farkı aynı basamağı yeni basamak saymasın.
  const next =
    direction > 0
      ? STEPS.find((step) => step > zoom * 1.001)
      : STEPS.findLast((step) => step < zoom * 0.999)
  return next ?? zoom
}

/**
 * %125 veya %150 ölçekli ekranlarda pikseller farklı kalınlıkta görünmesin diye boyutu
 * tam sayıda ekran noktasına yuvarlar.
 */
export function pixelScale(zoom: number, pixelRatio: number): number {
  const dots = zoom * pixelRatio
  return dots < 1 ? zoom : Math.round(dots) / pixelRatio
}

const snap = (value: number, pixelRatio: number): number => Math.round(value * pixelRatio) / pixelRatio

export function centerView(view: Size, sprite: Size, zoom: number, pixelRatio = 1): View {
  const scale = pixelScale(zoom, pixelRatio)
  return {
    zoom,
    scale,
    x: snap((view.width - sprite.width * scale) / 2, pixelRatio),
    y: snap((view.height - sprite.height * scale) / 2, pixelRatio),
  }
}

/** Verilen ekran noktasının altındaki piksel yerinde kalacak biçimde yakınlaştırır. */
export function zoomAt(view: View, zoom: number, anchor: Point, pixelRatio = 1): View {
  const scale = pixelScale(zoom, pixelRatio)
  const ratio = scale / view.scale
  return {
    zoom,
    scale,
    x: snap(anchor.x - (anchor.x - view.x) * ratio, pixelRatio),
    y: snap(anchor.y - (anchor.y - view.y) * ratio, pixelRatio),
  }
}

/** Ekran noktasının sprite üzerindeki kesirli yeri. */
export function toSpritePosition(view: View & Partial<StretchedView>, point: Point): Point {
  return { x: (point.x - view.x) / (view.scaleX ?? view.scale), y: (point.y - view.y) / (view.scaleY ?? view.scale) }
}

export function toSpritePoint(view: View & Partial<StretchedView>, point: Point): Point {
  const { x, y } = toSpritePosition(view, point)
  return { x: Math.floor(x), y: Math.floor(y) }
}
