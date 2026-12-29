import type { Brush } from './brush'
import { Contour, Curve, Polygon } from './curves'
import { Effect, Spray } from './effects'
import { visitSimilar, type FillOptions } from './fill'
import {
  constrainLine, constrainToSquare, plotEllipse, plotLine, plotRectangle, rectFromCorners, type Point,
} from './geometry'
import type { ImageDraft } from './image'
import type { OrderedDither } from './dither'
import { Gradient, type GradientType } from './gradient'
import { inkPaint, replacingPainter, type Ink } from './ink'
import { pixelToRgba } from './pixel-color'
import { shadePainter } from './shades'
import { arcPath, softCoverage } from './soft'
import { celReader, createPlacer, createSoftPaint, createStamp, type Painted, type PlaceOptions, type Stamp } from './stamp'
import { drawOnCel, type FrameId, type LayerId, type Sprite } from './sprite'

export const DRAWING_TOOLS = [
  'pencil', 'eraser', 'bucket', 'gradient', 'replaceColor', 'line', 'rectangle', 'filledRectangle', 'ellipse', 'filledEllipse',
  'curve', 'polygon', 'contour', 'spray', 'shade', 'blur', 'smudge', 'jumble',
] as const
export type DrawingTool = (typeof DRAWING_TOOLS)[number]

/** Fırça boyutu ve biçimini kullananlar. */
const BRUSH_TOOLS: readonly string[] = [
  'pencil', 'eraser', 'replaceColor', 'line', 'rectangle', 'ellipse', 'curve', 'polygon', 'contour', 'spray', 'shade', 'blur', 'smudge', 'jumble',
]
export const usesBrush = (tool: string): boolean => BRUSH_TOOLS.includes(tool)
/** Mürekkep seçeneğine uyanlar. */
const INK_TOOLS: readonly string[] = ['pencil', 'bucket', 'line', 'rectangle', 'filledRectangle', 'ellipse', 'filledEllipse', 'curve', 'polygon', 'contour', 'spray']
export const usesInk = (tool: string): boolean => INK_TOOLS.includes(tool)

/** Kenar yumuşatma seçeneği olanlar. */
const SOFT_TOOLS: readonly string[] = ['line', 'ellipse', 'filledEllipse', 'curve', 'polygon', 'contour']
export const canSoften = (tool: string): boolean => SOFT_TOOLS.includes(tool)

export const PRESSURE_MODES = ['off', 'size', 'opacity', 'both'] as const
export type PressureMode = (typeof PRESSURE_MODES)[number]

export const SHADE_MODES = ['darken', 'lighten'] as const
export type ShadeMode = (typeof SHADE_MODES)[number]

export interface DrawTarget {
  readonly sprite: Sprite
  readonly layerId: LayerId
  readonly frameId: FrameId
}

export interface DrawOptions extends FillOptions, PlaceOptions {
  /** RGBA */
  readonly color: number
  /** RGBA; arka plan katmanında silgi saydam bırakamaz, bu rengi sürer. */
  readonly eraseColor: number
  readonly brush: Brush
  readonly pixelPerfect: boolean
  /** Diğer renk; geçişin gittiği uç. */
  readonly otherColor?: number
  readonly ink?: Ink
  readonly ramp?: readonly number[]
  /** Shading Ink'in yönü: 1 ramp'ın sonuna, -1 başına doğru */
  readonly shade?: 1 | -1
  readonly gradientType?: GradientType
  readonly gradientDither?: 'none' | OrderedDither
  /** Çizgi ve şekillerin kenarı ara tonlarla yumuşasın mı? */
  readonly antialias?: boolean
  /** Kalem basıncının neyi değiştirdiği */
  readonly pressure?: PressureMode
  /** Hareketin başındaki basınç, 0-1 */
  readonly startPressure?: number
  /** Piksel */
  readonly sprayRadius?: number
  /** Her adımda atılan damla sayısı */
  readonly sprayAmount?: number
  /** Gölgelendir, Bulanıklaştır ve Bulaştır'ın kuvveti, yüzde */
  readonly strength?: number
  readonly shadeMode?: ShadeMode
  /** Gölgenin maviye, ışığın sarıya kayması, yüzde */
  readonly shadeShift?: number
  /** Renk değil, karo numarası gibi karıştırılmayacak bir değer çizilir. */
  readonly raw?: boolean
  /** Denemelerde sabit sonuç almak için */
  readonly random?: () => number
}

export interface Modifiers {
  /** Kare, daire veya düzgün açılı çizgi. */
  readonly constrain: boolean
  /** Basılan nokta şeklin köşesi değil merkezi olur. */
  readonly fromCenter: boolean
  /** Kalem basıncı, 0-1; farede 1 */
  readonly pressure?: number
}

export const NO_MODIFIERS: Modifiers = { constrain: false, fromCenter: false }

/** Basılıp sürüklenen ve bırakılan tek bir çizim hareketi. Her adımda sprite'ın son hâlini verir. */
export interface Gesture {
  readonly sprite: Sprite
  move(point: Point, modifiers: Modifiers): void
  /** Şekli boyutunu değiştirmeden kaydırır. Serbest çizimde etkisi yoktur. */
  shift(dx: number, dy: number): void
  /** Tuş bırakılınca çağrılır. true dönerse hareket bitmemiştir, yeni tıklama bekler. */
  release?(): boolean
  /** Çok tıklamalı araçlarda sonraki tıklama. true dönerse şekil tamamlanmıştır. */
  press?(point: Point): boolean
  /** Tuş basılı kaldıkça düzenli aralıklarla çağrılır. */
  tick?(): void
}

/** lineFrom verilirse serbest çizim o noktadan düz bir çizgiyle başlar. */
export function beginGesture(
  tool: DrawingTool,
  target: DrawTarget,
  options: DrawOptions,
  start: Point,
  lineFrom?: Point,
): Gesture {
  switch (tool) {
    case 'pencil':
    case 'replaceColor':
    case 'eraser': {
      const kind = tool === 'pencil' ? 'ink'
        : tool === 'eraser' ? 'erase'
          : options.raw ? replaceValue(celReader(target)(start.x, start.y), options.color) : replacingPainter(pixelToRgba(target.sprite)(celReader(target)(start.x, start.y)), options.tolerance, options.color, target.sprite)
      const stroke = new Stroke(target, options, createStamp(target, options, kind), lineFrom ?? start)
      if (lineFrom) stroke.move(start)
      return stroke
    }
    case 'shade': {
      const { shadeMode = 'darken', shadeShift = 0, strength = 50 } = options
      const paint = shadePainter(target.sprite, ((shadeMode === 'darken' ? -1 : 1) * strength * 0.6) / 100, shadeShift / 100)
      const stroke = new Stroke(target, { ...options, pixelPerfect: false }, createStamp(target, options, paint), lineFrom ?? start)
      if (lineFrom) stroke.move(start)
      return stroke
    }
    case 'bucket':
      return new Fill(target, options, start)
    case 'gradient':
      return new Gradient(target, {
        type: options.gradientType ?? 'linear', dither: options.gradientDither ?? 'none',
        from: options.color, to: options.otherColor ?? options.eraseColor,
      }, start)
    case 'curve':
      return new Curve(target, options, start)
    case 'polygon':
      return new Polygon(target, options, start)
    case 'contour':
      return new Contour(target, options, start)
    case 'spray':
      return new Spray(target, options, start)
    case 'blur':
    case 'smudge':
    case 'jumble':
      return new Effect(tool, target, options, start)
    default:
      return new Shape(tool, target, options, start)
  }
}

const replaceValue = (from: number, to: number) => (pixel: number): number => (pixel === from ? to : pixel)

class Stroke implements Gesture {
  readonly #target: DrawTarget
  readonly #stamp: Stamp
  readonly #painted: Painted = new Map()
  readonly #pixelPerfect: boolean
  /** Kesinleşen pikseller. */
  #settled: Sprite
  /** Pixel Perfect'te son nokta, köşe olup olmadığı anlaşılana kadar kesinleşmez. */
  #pending: PressedPoint | null = null
  #lastSettled: Point | null = null
  #last: PressedPoint
  sprite: Sprite

  constructor(target: DrawTarget, options: DrawOptions, stamp: Stamp, start: Point) {
    this.#target = target
    this.#stamp = stamp
    // Kalın fırçada köşe pikselleri görünmez; ayıklamak yalnızca çizgiyi inceltirdi.
    this.#pixelPerfect = options.pixelPerfect && options.brush.size === 1 && options.brush.shape !== 'custom'
    this.#settled = target.sprite
    this.sprite = target.sprite
    this.#last = { ...start, pressure: options.startPressure ?? 1 }
    this.#extend([this.#last])
  }

  move(point: Point, { pressure = 1 }: Modifiers = NO_MODIFIERS): void {
    const last = this.#last
    if (point.x === last.x && point.y === last.y && pressure === last.pressure) return
    const points: Point[] = []
    plotLine(last, point, (x, y) => points.push({ x, y }))
    this.#last = { ...point, pressure }
    // Basınç iki nokta arasında düzgün değişir.
    const path = points.map((at, i) => ({
      ...at, pressure: last.pressure + ((pressure - last.pressure) * i) / Math.max(1, points.length - 1),
    }))
    this.#extend(points.length === 1 ? [this.#last] : path.slice(1))
  }

  shift(): void {}

  #extend(path: PressedPoint[]): void {
    this.#settled = this.#draw(this.#settled, (draft) => {
      for (const point of path) {
        if (!this.#pixelPerfect) {
          this.#stamp(draft, this.#painted, point.x, point.y, point.pressure)
          continue
        }
        // Yalnızca basınç değiştiyse nokta aynıdır.
        if (this.#pending?.x === point.x && this.#pending.y === point.y) {
          this.#pending = point
          continue
        }
        if (this.#pending && !isCorner(this.#lastSettled, this.#pending, point)) {
          this.#stamp(draft, this.#painted, this.#pending.x, this.#pending.y, this.#pending.pressure)
          this.#lastSettled = this.#pending
        }
        this.#pending = point
      }
    })
    const pending = this.#pending
    this.sprite = pending
      ? this.#draw(this.#settled, (draft) => {
          // Bu nokta köşe çıkıp silinebilir; boyanmış sayılmasın diye geçici bir küme verilir.
          const index = pending.y * this.#settled.width + pending.x
          if (!this.#painted.has(index)) this.#stamp(draft, new Map(), pending.x, pending.y, pending.pressure)
        })
      : this.#settled
  }

  #draw(sprite: Sprite, draw: (draft: ImageDraft) => void): Sprite {
    return drawOnCel(sprite, this.#target.layerId, this.#target.frameId, draw)
  }
}

interface PressedPoint extends Point {
  readonly pressure: number
}

/** Ortadaki nokta, çapraz geçilebilecek yerde fazladan bir köşe mi oluşturuyor? */
export function isCorner(before: Point | null, middle: Point, after: Point): boolean {
  if (!before) return false
  const isStep = (a: Point, b: Point): boolean => Math.abs(a.x - b.x) + Math.abs(a.y - b.y) === 1
  return (
    isStep(before, middle) && isStep(middle, after) && before.x !== after.x && before.y !== after.y
  )
}

type ShapeTool = 'line' | 'rectangle' | 'filledRectangle' | 'ellipse' | 'filledEllipse'

class Shape implements Gesture {
  readonly #tool: ShapeTool
  readonly #target: DrawTarget
  readonly #stamp: Stamp
  readonly #fillStamp: Stamp
  readonly #paintSoft: ReturnType<typeof createSoftPaint> | null
  readonly #radius: number
  #start: Point
  #end: Point
  #modifiers = NO_MODIFIERS
  sprite: Sprite

  constructor(tool: ShapeTool, target: DrawTarget, options: DrawOptions, start: Point) {
    this.#tool = tool
    this.#target = target
    this.#stamp = createStamp(target, options)
    this.#fillStamp = createStamp(target, options, 'ink', { size: 1, shape: 'square' })
    this.#paintSoft = options.antialias && canSoften(tool) ? createSoftPaint(target, options) : null
    this.#radius = options.brush.size / 2
    this.#start = start
    this.#end = start
    this.sprite = this.#draw()
  }

  move(point: Point, modifiers: Modifiers): void {
    this.#end = point
    this.#modifiers = modifiers
    this.sprite = this.#draw()
  }

  shift(dx: number, dy: number): void {
    this.#start = { x: this.#start.x + dx, y: this.#start.y + dy }
    this.#end = { x: this.#end.x + dx, y: this.#end.y + dy }
    this.sprite = this.#draw()
  }

  #draw(): Sprite {
    const { sprite, layerId, frameId } = this.#target
    const isLine = this.#tool === 'line'
    const constrain = isLine ? constrainLine : constrainToSquare
    const end = this.#modifiers.constrain ? constrain(this.#start, this.#end) : this.#end
    const start = this.#modifiers.fromCenter
      ? { x: 2 * this.#start.x - end.x, y: 2 * this.#start.y - end.y }
      : this.#start

    return drawOnCel(sprite, layerId, frameId, (draft) => {
      if (this.#paintSoft) {
        const isFilled = this.#tool === 'filledEllipse'
        const path = isLine ? [start, end] : arcPath(rectFromCorners(start, end))
        this.#paintSoft(draft, softCoverage(path, { radius: isFilled ? 0.5 : this.#radius, isFilled }))
        return
      }
      const painted: Painted = new Map()
      const outline = (x: number, y: number): void => this.#stamp(draft, painted, x, y)
      const inside = (x: number, y: number): void => this.#fillStamp(draft, painted, x, y)
      if (isLine) return plotLine(start, end, outline)
      const bounds = rectFromCorners(start, end)
      const plot =
        this.#tool === 'rectangle' || this.#tool === 'filledRectangle' ? plotRectangle : plotEllipse
      if (this.#tool === 'filledRectangle' || this.#tool === 'filledEllipse') plot(bounds, true, inside)
      else plot(bounds, false, outline)
    })
  }
}

class Fill implements Gesture {
  readonly sprite: Sprite

  constructor({ sprite, layerId, frameId }: DrawTarget, options: DrawOptions, start: Point) {
    const { width, height, selection } = sprite
    const paint = inkPaint(sprite, options, options.color)
    const starts: Point[] = []
    createPlacer({ ...sprite, selection: null }, options)(start, (x, y) => starts.push({ x, y }))
    this.sprite = drawOnCel(sprite, layerId, frameId, (draft) => {
      const filled = new Set<number>()
      for (const at of starts) {
        // Simetrideki eşi aynı alana düşüyorsa o alan ikinci kez boyanmaz.
        if (filled.has(at.y * width + at.x)) continue
        visitSimilar(
          { width, height, getPixel: draft.getPixel }, at, pixelToRgba(sprite), options,
          (x, y, pixel) => {
            filled.add(y * width + x)
            draft.setPixel(x, y, paint(pixel))
          },
          (x, y) => (!selection || selection.has(x, y)) && !filled.has(y * width + x),
        )
      }
    })
  }

  move(): void {}
  shift(): void {}
}
