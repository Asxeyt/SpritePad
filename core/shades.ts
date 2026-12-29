import { alpha } from './color'
import type { Paint } from './ink'
import { fromLch, hueDistance, toLab, toLch } from './oklab'
import { pixelEncoder, pixelToRgba } from './pixel-color'
import type { Sprite } from './sprite'

/** Gölgelerin ve ışıkların kaydığı tonlar: mavi ve sarı. */
const [COOL, WARM] = [264, 100]
const MAX_SHIFT = 60

/**
 * Rengi koyultur (amount < 0) veya açar (amount > 0); -1 siyah, 1 beyazdır.
 * shift (0-1): koyularken maviye, açılırken sarıya ne kadar kayacağı.
 */
export function shadeColor(color: number, amount: number, shift = 0): number {
  if (amount === 0) return color
  const { l, c, h } = toLch(color)
  const t = Math.min(1, Math.abs(amount))
  const turn = hueDistance(h, amount < 0 ? COOL : WARM)
  return fromLch(
    {
      l: amount < 0 ? l * (1 - t) : l + (1 - l) * t,
      c: c * (1 - t) ** (amount < 0 ? 0.6 : 0.8),
      h: h + Math.sign(turn) * Math.min(Math.abs(turn), MAX_SHIFT * shift * t),
    },
    alpha(color),
  )
}

/** Rengin count tane koyusu ve açığı; ikisi de renge en yakın olandan başlar. */
export function shadesOf(color: number, count: number, shift = 0): { darker: number[]; lighter: number[] } {
  const steps = Array.from({ length: count }, (_, i) => (i + 1) / (count + 1))
  return { darker: steps.map((step) => shadeColor(color, -step, shift)), lighter: steps.map((step) => shadeColor(color, step, shift)) }
}

/** Dolu pikselleri koyultan veya açan boya. Paletli modda paletteki bir sonraki uygun renge geçer. */
export function shadePainter(sprite: Sprite, amount: number, shift: number): Paint {
  const toRgba = pixelToRgba(sprite)
  const encode = pixelEncoder(sprite)
  const known = new Map<number, number>()
  const labs = sprite.palette.map(toLab)
  const paletteStep = (pixel: number): number => {
    const wanted = toLab(shadeColor(sprite.palette[pixel], amount, shift))
    let best = pixel
    let bestDistance = Infinity
    labs.forEach((lab, index) => {
      const step = lab[0] - labs[pixel][0]
      if (index === sprite.transparentIndex || (amount < 0 ? step > -0.01 : step < 0.01)) return
      const distance = Math.hypot(lab[0] - wanted[0], lab[1] - wanted[1], lab[2] - wanted[2])
      if (distance < bestDistance) [best, bestDistance] = [index, distance]
    })
    return best
  }
  return (current) => {
    let next = known.get(current)
    if (next === undefined) {
      const color = toRgba(current)
      next = alpha(color) === 0 ? current : sprite.colorMode === 'indexed' ? paletteStep(current) : encode(shadeColor(color, amount, shift))
      known.set(current, next)
    }
    return next
  }
}
