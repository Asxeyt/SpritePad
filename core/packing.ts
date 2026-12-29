import type { Rect } from './geometry'

export interface Size {
  readonly width: number
  readonly height: number
}

export interface Packing extends Size {
  /** Verilen sırayla her kutunun sol üst köşesi. */
  readonly places: readonly { readonly x: number; readonly y: number }[]
}

/** Kutuları boş yer en az kalacak biçimde dizer (MaxRects). Sığmazsa null. */
function packInto(boxes: readonly Size[], order: readonly number[], width: number, height: number): Packing | null {
  let free: Rect[] = [{ x: 0, y: 0, width, height }]
  const places: { x: number; y: number }[] = new Array(boxes.length)
  let bottom = 0
  let right = 0
  for (const index of order) {
    const box = boxes[index]
    let best: Rect | null = null
    let bestScore = Infinity
    for (const area of free) {
      if (area.width < box.width || area.height < box.height) continue
      // Kutunun alt kenarı ne kadar yukarıda kalırsa o kadar iyi; eşitse daha soldaki.
      const score = (area.y + box.height) * 65536 + area.x
      if (score < bestScore) [best, bestScore] = [area, score]
    }
    if (!best) return null
    const used: Rect = { x: best.x, y: best.y, width: box.width, height: box.height }
    places[index] = { x: used.x, y: used.y }
    right = Math.max(right, used.x + used.width)
    bottom = Math.max(bottom, used.y + used.height)
    free = free.flatMap((area) => cut(area, used))
    free = free.filter((area, i) => !free.some((other, j) => i !== j && contains(other, area) && (!contains(area, other) || j < i)))
  }
  return { width: right, height: bottom, places }
}

const contains = (a: Rect, b: Rect): boolean =>
  b.x >= a.x && b.y >= a.y && b.x + b.width <= a.x + a.width && b.y + b.height <= a.y + a.height

/** Boş alandan kullanılan yeri çıkarır; kalan parçalar birbirinin üstüne binebilir. */
function cut(area: Rect, used: Rect): Rect[] {
  const [right, bottom] = [area.x + area.width, area.y + area.height]
  const [usedRight, usedBottom] = [used.x + used.width, used.y + used.height]
  if (used.x >= right || usedRight <= area.x || used.y >= bottom || usedBottom <= area.y) return [area]
  const parts: Rect[] = []
  if (used.x > area.x) parts.push({ ...area, width: used.x - area.x })
  if (usedRight < right) parts.push({ ...area, x: usedRight, width: right - usedRight })
  if (used.y > area.y) parts.push({ ...area, height: used.y - area.y })
  if (usedBottom < bottom) parts.push({ ...area, y: usedBottom, height: bottom - usedBottom })
  return parts
}

export const nextPowerOfTwo = (value: number): number => 2 ** Math.ceil(Math.log2(Math.max(1, value)))

/** Kutuları en küçük alana dizer; eşit alanlardan kareye en yakın olanı seçer. */
export function packBoxes(boxes: readonly Size[], powerOfTwo = false): Packing {
  if (boxes.length === 0) return { width: 0, height: 0, places: [] }
  const order = boxes.map((_, index) => index).sort((a, b) =>
    boxes[b].height - boxes[a].height || boxes[b].width - boxes[a].width || a - b)
  const widest = Math.max(...boxes.map(({ width }) => width))
  const total = boxes.reduce((sum, { width }) => sum + width, 0)
  const area = boxes.reduce((sum, { width, height }) => sum + width * height, 0)

  const widths = new Set<number>()
  if (powerOfTwo) for (let width = nextPowerOfTwo(widest); width < nextPowerOfTwo(total) * 2; width *= 2) widths.add(width)
  else {
    // Kare civarındaki genişlikler denenir; ilk kutuların toplamları da iyi adaylardır.
    const side = Math.sqrt(area)
    for (let factor = 0.6; factor <= 2; factor += 0.1) widths.add(Math.min(total, Math.max(widest, Math.round(side * factor))))
    let sum = 0
    for (const index of order) {
      sum += boxes[index].width
      if (sum >= widest && sum <= side * 2) widths.add(sum)
      if (widths.size > 48) break
    }
  }

  let best: Packing | null = null
  const cost = ({ width, height }: Packing): number => width * height * 4 + Math.abs(width - height)
  for (const width of widths) {
    const packing = packInto(boxes, order, width, Infinity)
    if (!packing) continue
    const result = powerOfTwo
      ? { ...packing, width: nextPowerOfTwo(packing.width), height: nextPowerOfTwo(packing.height) }
      : packing
    if (!best || cost(result) < cost(best)) best = result
  }
  return best!
}
