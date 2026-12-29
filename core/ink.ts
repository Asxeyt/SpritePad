import { alpha, blendNormal } from './color'
import { isSimilar } from './fill'
import { painter, pixelToRgba, rgbaToPixel } from './pixel-color'
import { emptyPixel, findLayer, type Sprite } from './sprite'
import type { DrawOptions, DrawTarget } from './tools'

/** simple: rengi sürer. lockAlpha: yalnızca dolu pikselleri boyar. shading: pikseli ramp içinde bir basamak kaydırır. */
export const INKS = ['simple', 'lockAlpha', 'shading'] as const
export type Ink = (typeof INKS)[number]

/** Bir pikselin yeni değerini eskisinden hesaplar. */
export type Paint = (current: number) => number

/** Saydam pikseller saydam kalır, diğerlerinin saydamlığı değişmez. */
export function lockedPainter(color: number, sprite: Sprite): Paint {
  const paint = painter(color, sprite)
  const empty = emptyPixel(sprite)
  switch (sprite.colorMode) {
    case 'indexed':
      return (current) => (current === empty ? current : paint(current))
    case 'grayscale':
      return (current) => (current >>> 8 === 0 ? current : (paint(current | 0xff00) & 0xff) | (current & 0xff00))
    case 'rgb':
      return (current) => {
        if (alpha(current) === 0) return current
        const mixed = blendNormal((current | 0xff000000) >>> 0, color, 255)
        return ((mixed & 0xffffff) | (current & 0xff000000)) >>> 0
      }
  }
}

/** Ramp'taki rengi step kadar ileri veya geri alır; ramp dışındaki renklere dokunmaz. */
export function shadingPainter(ramp: readonly number[], step: 1 | -1, sprite: Sprite): Paint {
  const next = new Map<number, number>()
  const pixels = ramp.map((color) => rgbaToPixel(color, sprite))
  pixels.forEach((pixel, index) => next.set(pixel, pixels[index + step] ?? pixel))
  return (current) => next.get(current) ?? current
}

/** Yalnızca target'a benzeyen pikselleri boyar. */
export function replacingPainter(target: number, tolerance: number, color: number, sprite: Sprite): Paint {
  const paint = painter(color, sprite)
  const toRgba = pixelToRgba(sprite)
  return (current) => (isSimilar(toRgba(current), target, tolerance) ? paint(current) : current)
}

/** Silgi arka planda silme rengini sürer, diğer katmanlarda pikseli boşaltır. */
export function eraserPaint({ sprite, layerId }: DrawTarget, eraseColor: number): Paint {
  const layer = findLayer(sprite.layers, layerId)
  if (layer?.type === 'image' && layer.background) return painter((eraseColor | 0xff000000) >>> 0, sprite)
  const empty = emptyPixel(sprite)
  return () => empty
}

export function inkPaint(sprite: Sprite, { ink = 'simple', ramp = [], shade = 1, raw }: DrawOptions, color: number): Paint {
  if (raw) return () => color
  if (ink === 'lockAlpha') return lockedPainter(color, sprite)
  if (ink === 'shading') return shadingPainter(ramp, shade, sprite)
  return painter(color, sprite)
}

/** amount: 0-1 */
export const scaleAlpha = (color: number, amount: number): number =>
  ((color & 0xffffff) | (Math.round(alpha(color) * amount) << 24)) >>> 0
