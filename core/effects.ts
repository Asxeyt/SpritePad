import { brushPixels } from './brush'
import { alpha, blue, green, red, rgba } from './color'
import { plotLine, type Point } from './geometry'
import { mixColors } from './gradient'
import type { ImageDraft } from './image'
import { pixelEncoder, pixelToRgba } from './pixel-color'
import { drawOnCel, emptyPixel, type Sprite } from './sprite'
import { createStamp, mirrors, wrapPoint, type Stamp } from './stamp'
import type { DrawOptions, DrawTarget, Gesture, Modifiers } from './tools'

/** Basılı tutuldukça imlecin çevresine rastgele damlalar atar. */
export class Spray implements Gesture {
  readonly #stamp: Stamp
  #at: Point
  #pressure: number
  sprite: Sprite

  constructor(readonly target: DrawTarget, readonly options: DrawOptions, start: Point) {
    this.#stamp = createStamp(target, options)
    this.#at = start
    this.#pressure = options.startPressure ?? 1
    this.sprite = target.sprite
    this.tick()
  }

  move(point: Point, { pressure = 1 }: Modifiers): void {
    this.#at = point
    this.#pressure = pressure
  }

  shift(): void {}

  tick(): void {
    const { sprayRadius = 8, sprayAmount = 4, random = Math.random } = this.options
    this.sprite = drawOnCel(this.sprite, this.target.layerId, this.target.frameId, (draft) => {
      for (let i = 0; i < sprayAmount; i++) {
        // Karekök, damlaların ortada yığılmasını önler.
        const distance = Math.sqrt(random()) * sprayRadius
        const angle = random() * Math.PI * 2
        const x = Math.round(this.#at.x + Math.cos(angle) * distance)
        const y = Math.round(this.#at.y + Math.sin(angle) * distance)
        this.#stamp(draft, new Map(), x, y, this.#pressure)
      }
    })
  }
}

/** Sprite'ın kendi piksellerini değiştiren fırçalar: bulanıklaştırır, sürükler veya karıştırır. */
export class Effect implements Gesture {
  readonly #kind: 'blur' | 'smudge' | 'jumble'
  readonly #target: DrawTarget
  readonly #options: DrawOptions
  readonly #toRgba: (pixel: number) => number
  readonly #encode: (color: number) => number
  readonly #mirrors: ((point: Point) => Point)[]
  #last: Point
  sprite: Sprite

  constructor(kind: 'blur' | 'smudge' | 'jumble', target: DrawTarget, options: DrawOptions, start: Point) {
    this.#kind = kind
    this.#target = target
    this.#options = options
    this.#toRgba = pixelToRgba(target.sprite)
    const encode = pixelEncoder(target.sprite)
    // Paletli modda yarı saydam piksel olmaz.
    this.#encode = target.sprite.colorMode === 'indexed'
      ? (color) => (alpha(color) < 128 ? emptyPixel(target.sprite) : encode((color | 0xff000000) >>> 0))
      : encode
    this.#mirrors = mirrors(target.sprite, options)
    this.#last = start
    this.sprite = target.sprite
    if (kind !== 'smudge') this.#apply([start])
  }

  move(point: Point): void {
    const path: Point[] = []
    plotLine(this.#last, point, (x, y) => path.push({ x, y }))
    if (path.length > 1) this.#apply(path.slice(1))
  }

  shift(): void {}

  #apply(path: readonly Point[]): void {
    this.sprite = drawOnCel(this.sprite, this.#target.layerId, this.#target.frameId, (draft) => {
      for (const point of path) {
        this.#step(draft, point)
        this.#last = point
      }
    })
  }

  #step(draft: ImageDraft, point: Point): void {
    const { sprite } = this.#target
    const last = this.#last
    const { brush, random = Math.random } = this.#options
    const strength = (this.#options.strength ?? 50) / 100
    const read = (at: Point): number => {
      const inside = wrapPoint(sprite, this.#options, at)
      return inside ? draft.getPixel(inside.x, inside.y) : emptyPixel(sprite)
    }
    // Yeni değerler, bütün fırça eski hâliyle okunduktan sonra yazılır.
    const changes: [x: number, y: number, pixel: number][] = []
    for (const mirror of this.#mirrors) {
      for (const pixel of brushPixels({ ...brush, ownColors: false })) {
        const x = point.x + pixel.x
        const y = point.y + pixel.y
        const at = wrapPoint(sprite, this.#options, mirror({ x, y }))
        if (!at || (sprite.selection && !sprite.selection.has(at.x, at.y))) continue
        const readBeside = (dx: number, dy: number): number => read(mirror({ x: x + dx, y: y + dy }))
        const current = draft.getPixel(at.x, at.y)
        if (this.#kind === 'jumble') {
          const range = Math.max(1, Math.ceil(strength * 3))
          const offset = (): number => Math.floor(random() * (2 * range + 1)) - range
          // Yer değiştirdikleri için renklerin sayısı değişmez.
          const other = wrapPoint(sprite, this.#options, mirror({ x: x + offset(), y: y + offset() }))
          if (!other || (sprite.selection && !sprite.selection.has(other.x, other.y))) continue
          draft.setPixel(at.x, at.y, draft.getPixel(other.x, other.y))
          draft.setPixel(other.x, other.y, current)
          continue
        }
        const before = this.#toRgba(current)
        const mixed = this.#kind === 'blur'
          ? averageColor((dx, dy) => this.#toRgba(readBeside(dx, dy)))
          : this.#toRgba(readBeside(last.x - point.x, last.y - point.y))
        const color = mixColors(before, mixed, strength)
        if (color !== before) changes.push([at.x, at.y, this.#encode(color)])
      }
    }
    for (const [x, y, pixel] of changes) draft.setPixel(x, y, pixel)
  }
}

/** Komşu dokuz pikselin ortalaması; yakın olan ağır basar. */
function averageColor(read: (dx: number, dy: number) => number): number {
  let [r, g, b, a, total] = [0, 0, 0, 0, 0]
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const weight = (2 - Math.abs(dx)) * (2 - Math.abs(dy))
      const color = read(dx, dy)
      const share = alpha(color) * weight
      r += red(color) * share
      g += green(color) * share
      b += blue(color) * share
      a += share
      total += weight
    }
  }
  return a === 0 ? 0 : rgba(Math.round(r / a), Math.round(g / a), Math.round(b / a), Math.round(a / total))
}
