import { visitSimilar, type FillOptions } from './fill'
import {
  constrainToSquare, intersect, plotEllipse, plotLine, plotPolygon, rectFromCorners, type Point, type Rect,
} from './geometry'
import { combineMasks, Mask, type SelectionMode } from './mask'
import { pixelToRgba } from './pixel-color'
import { celBounds, celPixelReader } from './render'
import { emptyPixel, findLayer, getCel, spriteBounds, type Sprite } from './sprite'
import { NO_MODIFIERS, type DrawTarget, type Gesture, type Modifiers } from './tools'

export const SELECTION_TOOLS = ['marquee', 'ellipseMarquee', 'lasso', 'polygonLasso', 'magicWand'] as const
export type SelectionTool = (typeof SELECTION_TOOLS)[number]

/** Seçim araçları da çizim gibi çalışır; tek fark, sprite'ın piksellerini değil seçimini değiştirmeleridir. */
export function beginSelection(
  tool: SelectionTool,
  target: DrawTarget,
  mode: SelectionMode,
  options: FillOptions,
  start: Point,
): Gesture {
  switch (tool) {
    case 'marquee':
    case 'ellipseMarquee':
      return new Marquee(target.sprite, mode, tool === 'ellipseMarquee', start)
    case 'lasso':
      return new Lasso(target.sprite, mode, start)
    case 'polygonLasso':
      return new PolygonLasso(target.sprite, mode, start)
    case 'magicWand':
      return { sprite: select(target.sprite, mode, similarArea(target, options, start)), move() {}, shift() {} }
  }
}

function select(sprite: Sprite, mode: SelectionMode, mask: Mask | null): Sprite {
  const selection = combineMasks(sprite.selection, mask, mode)
  return selection === sprite.selection ? sprite : { ...sprite, selection }
}

class Marquee implements Gesture {
  #end: Point
  #modifiers = NO_MODIFIERS
  sprite: Sprite

  constructor(
    readonly before: Sprite,
    readonly mode: SelectionMode,
    readonly isEllipse: boolean,
    private start: Point,
  ) {
    this.#end = start
    // Sürüklemeden tıklamak seçimi kaldırır.
    this.sprite = select(before, mode, null)
  }

  move(point: Point, modifiers: Modifiers): void {
    this.#end = point
    this.#modifiers = modifiers
    this.#update()
  }

  shift(dx: number, dy: number): void {
    this.start = { x: this.start.x + dx, y: this.start.y + dy }
    this.#end = { x: this.#end.x + dx, y: this.#end.y + dy }
    this.#update()
  }

  #update(): void {
    const end = this.#modifiers.constrain ? constrainToSquare(this.start, this.#end) : this.#end
    const start = this.#modifiers.fromCenter
      ? { x: 2 * this.start.x - end.x, y: 2 * this.start.y - end.y }
      : this.start
    const rect = rectFromCorners(start, end)
    const area = spriteBounds(this.before)
    const mask = this.isEllipse
      ? Mask.plotted(intersect(rect, area), (plot) => plotEllipse(rect, true, plot))
      : Mask.rect(intersect(rect, area))
    this.sprite = select(this.before, this.mode, mask)
  }
}

const polygonMask = (points: readonly Point[], area: Rect): Mask | null =>
  Mask.plotted(area, (plot) => plotPolygon(points, plot))

class Lasso implements Gesture {
  #points: Point[]
  sprite: Sprite

  constructor(
    readonly before: Sprite,
    readonly mode: SelectionMode,
    start: Point,
  ) {
    this.#points = [start]
    this.sprite = select(before, mode, null)
  }

  move(point: Point): void {
    const last = this.#points[this.#points.length - 1]
    plotLine(last, point, (x, y) => {
      if (x !== last.x || y !== last.y) this.#points.push({ x, y })
    })
    this.#update()
  }

  shift(dx: number, dy: number): void {
    this.#points = this.#points.map(({ x, y }) => ({ x: x + dx, y: y + dy }))
    this.#update()
  }

  #update(): void {
    this.sprite = select(this.before, this.mode, polygonMask(this.#points, spriteBounds(this.before)))
  }
}

/** Her tıklama bir köşe koyar. İlk köşeye tıklamak, çift tıklamak veya Enter tamamlar. */
class PolygonLasso implements Gesture {
  readonly #corners: Point[]
  #cursor: Point
  sprite: Sprite

  constructor(
    readonly before: Sprite,
    readonly mode: SelectionMode,
    start: Point,
  ) {
    this.#corners = [start]
    this.#cursor = start
    this.sprite = select(before, mode, null)
  }

  move(point: Point): void {
    this.#cursor = point
    this.#update()
  }

  shift(): void {}

  release(): boolean {
    return true
  }

  press(point: Point): boolean {
    const [first] = this.#corners
    const last = this.#corners[this.#corners.length - 1]
    const isSame = (a: Point): boolean => a.x === point.x && a.y === point.y
    if (isSame(first) || isSame(last)) {
      this.#cursor = last
      this.#update()
      return true
    }
    this.#corners.push(point)
    this.move(point)
    return false
  }

  #update(): void {
    this.sprite = select(
      this.before, this.mode, polygonMask([...this.#corners, this.#cursor], spriteBounds(this.before)),
    )
  }
}

/** Etkin katmanda, tıklanan piksele benzeyen alan. Boş yerler de seçilebilir. */
function similarArea({ sprite, layerId, frameId }: DrawTarget, options: FillOptions, start: Point): Mask | null {
  const layer = findLayer(sprite.layers, layerId)
  if (!layer || layer.type === 'group') return null
  const cel = getCel(sprite, layerId, frameId)
  const empty = emptyPixel(sprite)
  const bounds = cel && celBounds(sprite, layer, cel)
  const read = cel && celPixelReader(sprite, layer, cel)
  const getPixel = (x: number, y: number): number => {
    if (!bounds || !read) return empty
    const px = x - bounds.x
    const py = y - bounds.y
    return px >= 0 && py >= 0 && px < bounds.width && py < bounds.height ? read(px, py) : empty
  }
  return Mask.plotted(spriteBounds(sprite), (plot) =>
    visitSimilar({ width: sprite.width, height: sprite.height, getPixel }, start, pixelToRgba(sprite), options, plot),
  )
}
