import { constrainLine, plotLine, plotPolygon, type Point } from './geometry'
import type { ImageDraft } from './image'
import { softCoverage } from './soft'
import { createSoftPaint, createStamp, type Painted, type Stamp } from './stamp'
import { drawOnCel, type Sprite } from './sprite'
import { isCorner, type DrawOptions, type DrawTarget, type Gesture, type Modifiers } from './tools'

const samePoint = (a: Point, b: Point): boolean => a.x === b.x && a.y === b.y

/** Bir noktalar dizisini çizgi veya dolu şekil olarak çizer. */
class PathPainter {
  readonly #stamp: Stamp
  readonly #fill: Stamp
  readonly #soft: ReturnType<typeof createSoftPaint> | null

  constructor(readonly target: DrawTarget, readonly options: DrawOptions) {
    this.#stamp = createStamp(target, options)
    this.#fill = createStamp(target, options, 'ink', { size: 1, shape: 'square' })
    this.#soft = options.antialias ? createSoftPaint(target, options) : null
  }

  draw(path: readonly Point[], isFilled: boolean): Sprite {
    const { sprite, layerId, frameId } = this.target
    return drawOnCel(sprite, layerId, frameId, (draft) => {
      if (this.#soft) {
        const closed = isFilled ? [...path, path[0]] : path
        this.#soft(draft, softCoverage(closed, { radius: this.options.brush.size / 2, isFilled }))
      } else this.#drawHard(draft, path, isFilled)
    })
  }

  #drawHard(draft: ImageDraft, path: readonly Point[], isFilled: boolean): void {
    const painted: Painted = new Map()
    const whole = path.map(({ x, y }) => ({ x: Math.round(x), y: Math.round(y) }))
    if (isFilled) plotPolygon(whole, (x, y) => this.#fill(draft, painted, x, y))
    const closed = isFilled ? [...whole, whole[0]] : whole
    for (const { x, y } of linePixels(closed)) this.#stamp(draft, painted, x, y)
  }
}

/** Köşelerdeki fazla pikseller atılmış, bitişik yol. */
function linePixels(path: readonly Point[]): Point[] {
  const pixels: Point[] = [path[0]]
  for (let i = 1; i < path.length; i++) {
    plotLine(path[i - 1], path[i], (x, y) => {
      if (samePoint(pixels[pixels.length - 1], { x, y })) return
      if (pixels.length > 1 && isCorner(pixels[pixels.length - 2], pixels[pixels.length - 1], { x, y })) pixels.pop()
      pixels.push({ x, y })
    })
  }
  return pixels
}

type CurvePoints = readonly [start: Point, first: Point, second: Point, end: Point]

/** Önce iki uç sürüklenir, sonra iki tıklamayla eğriliği verilir. */
export class Curve implements Gesture {
  readonly #painter: PathPainter
  #points: CurvePoints
  #step: 'ends' | 'first' | 'second' | 'done' = 'ends'
  sprite: Sprite

  constructor(target: DrawTarget, options: DrawOptions, start: Point) {
    this.#painter = new PathPainter(target, options)
    this.#points = [start, start, start, start]
    this.sprite = this.#draw()
  }

  move(point: Point, { constrain }: Modifiers): void {
    const [start, first, , end] = this.#points
    if (this.#step === 'ends') {
      const to = constrain ? constrainLine(start, point) : point
      this.#points = [start, start, to, to]
    } else if (this.#step === 'first') this.#points = [start, point, point, end]
    else this.#points = [start, first, point, end]
    this.sprite = this.#draw()
  }

  shift(dx: number, dy: number): void {
    this.#points = this.#points.map(({ x, y }) => ({ x: x + dx, y: y + dy })) as unknown as CurvePoints
    this.sprite = this.#draw()
  }

  release(): boolean {
    const [start, , , end] = this.#points
    if (this.#step === 'ends') {
      if (samePoint(start, end)) return false
      this.#step = 'first'
    }
    return this.#step !== 'done'
  }

  press(point: Point): boolean {
    this.move(point, { constrain: false, fromCenter: false })
    this.#step = this.#step === 'first' ? 'second' : 'done'
    return this.#step === 'done'
  }

  #draw(): Sprite {
    const [a, b, c, d] = this.#points
    const length = Math.hypot(b.x - a.x, b.y - a.y) + Math.hypot(c.x - b.x, c.y - b.y) + Math.hypot(d.x - c.x, d.y - c.y)
    const steps = Math.max(1, Math.ceil(length))
    const path = Array.from({ length: steps + 1 }, (_, i) => {
      const t = i / steps
      const s = 1 - t
      const at = (key: 'x' | 'y'): number =>
        s * s * s * a[key] + 3 * s * s * t * b[key] + 3 * s * t * t * c[key] + t * t * t * d[key]
      return { x: at('x'), y: at('y') }
    })
    return this.#painter.draw(path, false)
  }
}

/** Her tıklama bir köşe koyar; ilk köşeye tıklamak, çift tıklamak veya Enter kapatıp doldurur. */
export class Polygon implements Gesture {
  readonly #painter: PathPainter
  #corners: Point[]
  #cursor: Point
  sprite: Sprite

  constructor(target: DrawTarget, options: DrawOptions, start: Point) {
    this.#painter = new PathPainter(target, options)
    this.#corners = [start]
    this.#cursor = start
    this.sprite = this.#draw()
  }

  move(point: Point, { constrain }: Modifiers): void {
    this.#cursor = constrain ? constrainLine(this.#corners[this.#corners.length - 1], point) : point
    this.sprite = this.#draw()
  }

  shift(dx: number, dy: number): void {
    const shifted = ({ x, y }: Point): Point => ({ x: x + dx, y: y + dy })
    this.#corners = this.#corners.map(shifted)
    this.#cursor = shifted(this.#cursor)
    this.sprite = this.#draw()
  }

  release(): boolean {
    // İlk kenar sürüklenerek de çizilebilir.
    if (this.#corners.length === 1 && !samePoint(this.#corners[0], this.#cursor)) this.#corners.push(this.#cursor)
    return true
  }

  press(point: Point): boolean {
    const last = this.#corners[this.#corners.length - 1]
    if (samePoint(point, this.#corners[0]) || samePoint(point, last)) {
      this.#cursor = last
      this.sprite = this.#draw()
      return true
    }
    this.#corners.push(this.#cursor)
    this.sprite = this.#draw()
    return false
  }

  #draw(): Sprite {
    return this.#painter.draw([...this.#corners, this.#cursor], true)
  }
}

/** Serbest çizilen çizginin içini doldurur. */
export class Contour implements Gesture {
  readonly #painter: PathPainter
  #points: Point[]
  sprite: Sprite

  constructor(target: DrawTarget, options: DrawOptions, start: Point) {
    this.#painter = new PathPainter(target, options)
    this.#points = [start]
    this.sprite = this.#painter.draw(this.#points, true)
  }

  move(point: Point): void {
    if (samePoint(point, this.#points[this.#points.length - 1])) return
    this.#points.push(point)
    this.sprite = this.#painter.draw(this.#points, true)
  }

  shift(dx: number, dy: number): void {
    this.#points = this.#points.map(({ x, y }) => ({ x: x + dx, y: y + dy }))
    this.sprite = this.#painter.draw(this.#points, true)
  }
}
