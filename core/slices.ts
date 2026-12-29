import { dragPlacement, type Handle } from './floating'
import type { Point, Rect } from './geometry'
import type { Slice, SliceKey, Sprite } from './sprite'
import type { Gesture, Modifiers } from './tools'

/** Slice'ın bu karede geçerli olan hâli; henüz başlamadıysa null. */
export function sliceAt({ keys }: Slice, frame: number): SliceKey | null {
  let current: SliceKey | null = null
  for (const key of keys) if (key.frame <= frame && (!current || key.frame > current.frame)) current = key
  return current && current.bounds.width > 0 && current.bounds.height > 0 ? current : null
}

const replaceSlice = (sprite: Sprite, id: number, change: (slice: Slice) => Slice): Sprite =>
  ({ ...sprite, slices: sprite.slices.map((slice) => (slice.id === id ? change(slice) : slice)) })

export const updateSlice = (sprite: Sprite, id: number, patch: Partial<Omit<Slice, 'id'>>): Sprite =>
  replaceSlice(sprite, id, (slice) => ({ ...slice, ...patch }))

/** O karede geçerli olan hâli değiştirir. splits: önceki kareler eski hâliyle kalır, bu kareden sonrası değişir. */
export function updateSliceKey(sprite: Sprite, id: number, frame: number, patch: Partial<SliceKey>, splits = false): Sprite {
  return replaceSlice(sprite, id, (slice) => {
    const current = sliceAt(slice, frame) ?? slice.keys[0]
    const at = splits ? frame : current.frame
    const next = { ...current, ...patch, frame: at }
    const keys = [...slice.keys.filter((key) => key.frame !== at), next]
    return { ...slice, keys: keys.sort((a, b) => a.frame - b.frame) }
  })
}

export function addSlice(sprite: Sprite, name: string, bounds: Rect, color?: number): Sprite {
  const slice: Slice = { id: sprite.nextId, name, keys: [{ frame: 0, bounds }], ...(color !== undefined && { color }) }
  return { ...sprite, slices: [...sprite.slices, slice], nextId: sprite.nextId + 1 }
}

export const removeSlices = (sprite: Sprite, ids: readonly number[]): Sprite =>
  ({ ...sprite, slices: sprite.slices.filter(({ id }) => !ids.includes(id)) })

/** Noktadaki slice; üst üste binenlerden küçük olan. */
export function sliceUnder(sprite: Sprite, frame: number, { x, y }: Point): Slice | null {
  let best: { slice: Slice; area: number } | null = null
  for (const slice of sprite.slices) {
    const bounds = sliceAt(slice, frame)?.bounds
    if (!bounds || x < bounds.x || y < bounds.y || x >= bounds.x + bounds.width || y >= bounds.y + bounds.height) continue
    const area = bounds.width * bounds.height
    if (!best || area <= best.area) best = { slice, area }
  }
  return best?.slice ?? null
}

/** Slice aracı: boş yerden sürüklemek yeni bir slice açar, var olanı veya tutamağını sürüklemek onu değiştirir. */
export class SliceGesture implements Gesture {
  /** Değiştirilen veya açılan slice. */
  readonly id: number
  #start: Point
  #last: Point
  #modifiers: Modifiers = { constrain: false, fromCenter: false, pressure: 1 }

  constructor(
    readonly original: Sprite, readonly frame: number, start: Point,
    readonly target: { readonly name: string } | { readonly id: number; readonly bounds: Rect; readonly handle: Handle },
  ) {
    this.#start = start
    this.#last = start
    this.id = 'id' in target ? target.id : original.nextId
  }

  get sprite(): Sprite {
    const { target, original, frame } = this
    if ('id' in target) {
      const { bounds, handle } = target
      const from = this.#start
      if (from.x === this.#last.x && from.y === this.#last.y) return original
      const moved = dragPlacement({ ...bounds, angle: 0 }, handle, from, this.#last, this.#modifiers)
      return updateSliceKey(original, target.id, frame, { bounds: straight(moved) })
    }
    // Sürüklemeden tıklamak slice açmaz.
    if (this.#start.x === this.#last.x && this.#start.y === this.#last.y) return original
    return addSlice(original, target.name, dragged(this.#start, this.#last, this.#modifiers))
  }

  move(point: Point, modifiers: Modifiers): void {
    this.#last = point
    this.#modifiers = modifiers
  }

  shift(dx: number, dy: number): void {
    this.#start = { x: this.#start.x + dx, y: this.#start.y + dy }
    this.#last = { x: this.#last.x + dx, y: this.#last.y + dy }
  }
}

/** Ters çevrilmiş kutunun eni ve boyu eksidir ama köşesi yine sol üsttür. En az bir piksel kalır. */
function straight({ x, y, width, height }: Rect): Rect {
  const w = Math.max(1, Math.abs(Math.round(width)))
  const h = Math.max(1, Math.abs(Math.round(height)))
  return { x: Math.round(x), y: Math.round(y), width: w, height: h }
}

function dragged(from: Point, to: Point, { constrain, fromCenter }: Modifiers): Rect {
  let [dx, dy] = [to.x - from.x, to.y - from.y]
  if (constrain) {
    const side = Math.max(Math.abs(dx), Math.abs(dy))
    ;[dx, dy] = [dx < 0 ? -side : side, dy < 0 ? -side : side]
  }
  const start = fromCenter ? { x: from.x - dx, y: from.y - dy } : from
  const end = { x: from.x + dx, y: from.y + dy }
  const [x, y] = [Math.min(start.x, end.x), Math.min(start.y, end.y)]
  return { x, y, width: Math.abs(end.x - start.x) + 1, height: Math.abs(end.y - start.y) + 1 }
}
