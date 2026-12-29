import { intersect, isEmptyRect, rectContains, union, type Rect } from './geometry'

export const SELECTION_MODES = ['replace', 'add', 'subtract', 'intersect'] as const
export type SelectionMode = (typeof SELECTION_MODES)[number]

/** Seçili pikseller. Değiştirilemez; yalnızca kendi sınırları içindeki bitleri saklar. */
export class Mask {
  /** bits null ise bounds'un tamamı seçilidir. */
  private constructor(
    readonly bounds: Rect,
    readonly bits: Uint8Array | null,
  ) {}

  /** Alan boşsa seçim de yoktur: null. */
  static rect(bounds: Rect): Mask | null {
    return isEmptyRect(bounds) ? null : new Mask(bounds, null)
  }

  /** test'in kabul ettiği pikseller. Hiçbiri kabul edilmezse null. */
  static from(area: Rect, test: (x: number, y: number) => boolean): Mask | null {
    if (isEmptyRect(area)) return null
    const bits = new Uint8Array(area.width * area.height)
    let [left, top, right, bottom, count] = [area.width, area.height, -1, -1, 0]
    for (let y = 0, i = 0; y < area.height; y++) {
      for (let x = 0; x < area.width; x++, i++) {
        if (!test(area.x + x, area.y + y)) continue
        bits[i] = 1
        count++
        if (x < left) left = x
        if (x > right) right = x
        if (y < top) top = y
        bottom = y
      }
    }
    if (count === 0) return null
    const bounds = { x: area.x + left, y: area.y + top, width: right - left + 1, height: bottom - top + 1 }
    if (count === bounds.width * bounds.height) return new Mask(bounds, null)
    if (bounds.width === area.width && bounds.height === area.height) return new Mask(bounds, bits)
    const cropped = new Uint8Array(bounds.width * bounds.height)
    for (let y = 0; y < bounds.height; y++) {
      const start = (top + y) * area.width + left
      cropped.set(bits.subarray(start, start + bounds.width), y * bounds.width)
    }
    return new Mask(bounds, cropped)
  }

  /** Çizim işlevinin verdiği pikseller; area dışındakiler atılır. */
  static plotted(area: Rect, draw: (plot: (x: number, y: number) => void) => void): Mask | null {
    const bits = new Uint8Array(area.width * area.height)
    draw((x, y) => {
      if (rectContains(area, x, y)) bits[(y - area.y) * area.width + x - area.x] = 1
    })
    return Mask.from(area, (x, y) => bits[(y - area.y) * area.width + x - area.x] === 1)
  }

  has(x: number, y: number): boolean {
    const { bounds, bits } = this
    if (!rectContains(bounds, x, y)) return false
    return bits === null || bits[(y - bounds.y) * bounds.width + x - bounds.x] === 1
  }

  translate(dx: number, dy: number): Mask {
    return new Mask({ ...this.bounds, x: this.bounds.x + dx, y: this.bounds.y + dy }, this.bits)
  }

  crop(area: Rect): Mask | null {
    const inside = intersect(this.bounds, area)
    if (inside.width === this.bounds.width && inside.height === this.bounds.height) return this
    return this.bits === null ? Mask.rect(inside) : Mask.from(inside, (x, y) => this.has(x, y))
  }
}

export function combineMasks(current: Mask | null, next: Mask | null, mode: SelectionMode): Mask | null {
  switch (mode) {
    case 'replace':
      return next
    case 'add':
      if (!current || !next) return current ?? next
      return Mask.from(union(current.bounds, next.bounds), (x, y) => current.has(x, y) || next.has(x, y))
    case 'subtract':
      if (!current || !next) return current
      return Mask.from(current.bounds, (x, y) => current.has(x, y) && !next.has(x, y))
    case 'intersect':
      if (!current || !next) return null
      return Mask.from(intersect(current.bounds, next.bounds), (x, y) => current.has(x, y) && next.has(x, y))
  }
}

/** Hiçbir şey seçili değilken ters çevirmek her şeyi seçer. */
export const invertMask = (mask: Mask | null, area: Rect): Mask | null =>
  mask ? Mask.from(area, (x, y) => !mask.has(x, y)) : Mask.rect(area)

/** Seçimi her yöne size piksel büyütür (köşeler yuvarlak kalır). */
export function growMask(mask: Mask, size: number, area: Rect): Mask | null {
  return dilate(area, size, (x, y) => mask.has(x, y))
}

export function shrinkMask(mask: Mask, size: number): Mask | null {
  // Küçültmek, dışarıyı büyütmektir. Görüntü kenarı da dışarı sayılır.
  const { x, y, width, height } = mask.bounds
  const around = { x: x - size, y: y - size, width: width + 2 * size, height: height + 2 * size }
  const outside = dilate(around, size, (px, py) => !mask.has(px, py))
  return Mask.from(mask.bounds, (px, py) => mask.has(px, py) && !outside?.has(px, py))
}

/** Seçimin içte kalan, size piksel kalınlığındaki kenarı. */
export function borderMask(mask: Mask, size: number): Mask | null {
  const inner = shrinkMask(mask, size)
  return Mask.from(mask.bounds, (x, y) => mask.has(x, y) && !inner?.has(x, y))
}

/** Önce satırlarda en yakın seçili piksele uzaklığı bulur, sonra sütunlarda birleştirir. */
function dilate(area: Rect, size: number, test: (x: number, y: number) => boolean): Mask | null {
  const { width, height } = area
  const far = size + 1
  const distances = new Uint16Array(width * height).fill(far)
  for (let y = 0; y < height; y++) {
    let last = -far
    for (let x = 0; x < width; x++) {
      if (test(area.x + x, area.y + y)) last = x
      distances[y * width + x] = Math.min(far, x - last)
    }
    last = width + far
    for (let x = width - 1; x >= 0; x--) {
      if (distances[y * width + x] === 0) last = x
      distances[y * width + x] = Math.min(distances[y * width + x], last - x)
    }
  }
  // Yarıçapa yarım eklemek küçük boyutlarda daha düzgün daire verir.
  const limit = (size + 0.5) ** 2
  return Mask.from(area, (px, py) => {
    const x = px - area.x
    const y = py - area.y
    for (let row = Math.max(0, y - size); row <= Math.min(height - 1, y + size); row++) {
      const distance = distances[row * width + x]
      if (distance <= size && distance ** 2 + (row - y) ** 2 < limit) return true
    }
    return false
  })
}
