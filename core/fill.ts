import { alpha, blue, green, red } from './color'
import type { Point } from './geometry'
import type { ImageDraft } from './image'

export interface FillOptions {
  /** 0-255: kanal başına kabul edilen en büyük fark. */
  readonly tolerance: number
  /** Yalnızca birbirine değen pikselleri mi, tüm görüntüdeki benzerlerini mi kapsasın? */
  readonly contiguous: boolean
}

type Readable = Pick<ImageDraft, 'width' | 'height' | 'getPixel'>

/** target'a kanal başına en çok tolerance kadar benzeyen renkler. */
export const isSimilar = (color: number, target: number, tolerance: number): boolean =>
  Math.abs(red(color) - red(target)) <= tolerance &&
  Math.abs(green(color) - green(target)) <= tolerance &&
  Math.abs(blue(color) - blue(target)) <= tolerance &&
  Math.abs(alpha(color) - alpha(target)) <= tolerance

/** Başlangıç pikseline benzeyen her pikseli bir kez dolaşır. Çaprazdan ve izin verilmeyen yerden geçmez. */
export function visitSimilar(
  image: Readable,
  start: Point,
  toRgba: (pixel: number) => number,
  { tolerance, contiguous }: FillOptions,
  visit: (x: number, y: number, pixel: number) => void,
  isAllowed: (x: number, y: number) => boolean = () => true,
): void {
  const { width, height } = image
  if (start.x < 0 || start.y < 0 || start.x >= width || start.y >= height) return

  const targetPixel = image.getPixel(start.x, start.y)
  const target = toRgba(targetPixel)
  const matches = (pixel: number): boolean =>
    pixel === targetPixel || (tolerance > 0 && isSimilar(toRgba(pixel), target, tolerance))

  if (!contiguous) {
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const pixel = image.getPixel(x, y)
        if (matches(pixel) && isAllowed(x, y)) visit(x, y, pixel)
      }
    }
    return
  }

  const seen = new Uint8Array(width * height)
  const pending = [start.y * width + start.x]
  seen[pending[0]] = 1
  const queue = (index: number): void => {
    if (seen[index]) return
    seen[index] = 1
    pending.push(index)
  }
  for (let index = pending.pop(); index !== undefined; index = pending.pop()) {
    const x = index % width
    const y = (index - x) / width
    const pixel = image.getPixel(x, y)
    if (!matches(pixel) || !isAllowed(x, y)) continue
    visit(x, y, pixel)
    if (x > 0) queue(index - 1)
    if (x < width - 1) queue(index + 1)
    if (y > 0) queue(index - width)
    if (y < height - 1) queue(index + width)
  }
}
