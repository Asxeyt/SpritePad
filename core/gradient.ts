import { alpha, blue, green, red, rgba } from './color'
import { threshold, type OrderedDither } from './dither'
import { constrainLine, type Point } from './geometry'
import { painter } from './pixel-color'
import { drawOnCel, type Sprite } from './sprite'
import type { DrawTarget, Gesture, Modifiers } from './tools'

export const GRADIENT_TYPES = ['linear', 'radial'] as const
export type GradientType = (typeof GRADIENT_TYPES)[number]

export interface GradientOptions {
  readonly type: GradientType
  /** Seçilirse ara renk üretilmez; iki uç renk desenle karışır. */
  readonly dither: 'none' | OrderedDither
  readonly from: number
  readonly to: number
}

/** amount: 0 ise a, 1 ise b. Saydam uçta renk kararmasın diye alfa ile ağırlıklanır. */
export function mixColors(a: number, b: number, amount: number): number {
  const alphaA = alpha(a) * (1 - amount)
  const alphaB = alpha(b) * amount
  const total = alphaA + alphaB
  if (total === 0) return 0
  const mix = (x: number, y: number): number => Math.round((x * alphaA + y * alphaB) / total)
  return rgba(mix(red(a), red(b)), mix(green(a), green(b)), mix(blue(a), blue(b)), Math.round(total))
}

/** Basılan noktadan sürüklenen noktaya geçiş; seçimin içini, seçim yoksa bütün cel'i doldurur. */
export class Gradient implements Gesture {
  #start: Point
  #end: Point
  sprite: Sprite

  constructor(readonly target: DrawTarget, readonly options: GradientOptions, start: Point) {
    this.#start = start
    this.#end = start
    this.sprite = target.sprite
  }

  move(point: Point, { constrain }: Modifiers): void {
    this.#end = constrain ? constrainLine(this.#start, point) : point
    this.#draw()
  }

  shift(dx: number, dy: number): void {
    this.#start = { x: this.#start.x + dx, y: this.#start.y + dy }
    this.#end = { x: this.#end.x + dx, y: this.#end.y + dy }
    this.#draw()
  }

  #draw(): void {
    const { sprite, layerId, frameId } = this.target
    const { type, dither, from, to } = this.options
    const start = this.#start
    const dx = this.#end.x - start.x
    const dy = this.#end.y - start.y
    const squared = dx * dx + dy * dy
    // Sürüklenmeden bırakılan tıklama hiçbir şeyi değiştirmez.
    if (squared === 0) {
      this.sprite = sprite
      return
    }
    const amountAt = type === 'linear'
      ? (x: number, y: number) => ((x - start.x) * dx + (y - start.y) * dy) / squared
      : (x: number, y: number) => Math.sqrt(((x - start.x) ** 2 + (y - start.y) ** 2) / squared)
    // Aynı renk için palette her seferinde yeniden aranmaz.
    const paints = new Map<number, (current: number) => number>()
    const paintOf = (color: number) => {
      let paint = paints.get(color)
      if (!paint) paints.set(color, (paint = painter(color, sprite)))
      return paint
    }
    const { x: left, y: top, width, height } = sprite.selection?.bounds ?? { x: 0, y: 0, width: sprite.width, height: sprite.height }
    this.sprite = drawOnCel(sprite, layerId, frameId, (draft) => {
      for (let y = Math.max(0, top); y < Math.min(sprite.height, top + height); y++) {
        for (let x = Math.max(0, left); x < Math.min(sprite.width, left + width); x++) {
          if (sprite.selection && !sprite.selection.has(x, y)) continue
          const amount = Math.min(1, Math.max(0, amountAt(x, y)))
          const color = dither === 'none' ? mixColors(from, to, amount) : amount > threshold(dither, x, y) ? to : from
          draft.setPixel(x, y, paintOf(color)(draft.getPixel(x, y)))
        }
      }
    })
  }
}
