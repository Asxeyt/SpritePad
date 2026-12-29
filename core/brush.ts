import { plotEllipse, plotRectangle, type Point } from './geometry'

export const BRUSH_SHAPES = ['circle', 'square', 'custom'] as const
export type BrushShape = (typeof BRUSH_SHAPES)[number]

export const MAX_BRUSH_SIZE = 64

/** Çizimden alınan fırça. */
export interface BrushImage {
  readonly width: number
  readonly height: number
  /** RGBA, satır satır; 0 boş */
  readonly pixels: readonly number[]
}

export interface Brush {
  readonly size: number
  readonly shape: BrushShape
  /** Yalnızca custom'da */
  readonly image?: BrushImage | null
  /** Custom fırça kendi renkleriyle mi, seçili renkle mi çizsin? */
  readonly ownColors?: boolean
}

export interface BrushPixel extends Point {
  /** RGBA; yoksa çizim rengi kullanılır. */
  readonly color?: number
}

const cache = new Map<string, readonly BrushPixel[]>()
const images = new WeakMap<BrushImage, { own: readonly BrushPixel[]; plain: readonly BrushPixel[] }>()

/** Fırçanın kapladığı pikseller, imlecin bulunduğu piksele göre. */
export function brushPixels({ size, shape, image, ownColors = true }: Brush): readonly BrushPixel[] {
  if (shape === 'custom' && image) {
    let pixels = images.get(image)
    if (!pixels) images.set(image, (pixels = imagePixels(image)))
    return ownColors ? pixels.own : pixels.plain
  }
  const isSquare = shape === 'square'
  const key = `${isSquare}${size}`
  const cached = cache.get(key)
  if (cached) return cached

  const origin = -Math.floor(size / 2)
  const bounds = { x: origin, y: origin, width: size, height: size }
  const pixels: BrushPixel[] = []
  const plot = isSquare ? plotRectangle : plotEllipse
  plot(bounds, true, (x, y) => pixels.push({ x, y }))
  cache.set(key, pixels)
  return pixels
}

function imagePixels({ width, height, pixels }: BrushImage) {
  const own = pixels.flatMap((color, index): BrushPixel[] =>
    color >>> 24 === 0
      ? []
      : [{ x: (index % width) - Math.floor(width / 2), y: Math.floor(index / width) - Math.floor(height / 2), color }],
  )
  return { own, plain: own.map(({ x, y }) => ({ x, y })) }
}
