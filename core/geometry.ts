export interface Point {
  readonly x: number
  readonly y: number
}

export interface Rect {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

export const isEmptyRect = ({ width, height }: Rect): boolean => width <= 0 || height <= 0

export function intersect(a: Rect, b: Rect): Rect {
  const x = Math.max(a.x, b.x)
  const y = Math.max(a.y, b.y)
  return {
    x,
    y,
    width: Math.max(0, Math.min(a.x + a.width, b.x + b.width) - x),
    height: Math.max(0, Math.min(a.y + a.height, b.y + b.height) - y),
  }
}

export function union(a: Rect, b: Rect): Rect {
  if (isEmptyRect(a)) return b
  if (isEmptyRect(b)) return a
  const x = Math.min(a.x, b.x)
  const y = Math.min(a.y, b.y)
  return {
    x,
    y,
    width: Math.max(a.x + a.width, b.x + b.width) - x,
    height: Math.max(a.y + a.height, b.y + b.height) - y,
  }
}

export const rectContains = (rect: Rect, x: number, y: number): boolean =>
  x >= rect.x && y >= rect.y && x < rect.x + rect.width && y < rect.y + rect.height

type Plot = (x: number, y: number) => void

/** İki nokta arasındaki pikseller, iki uç dahil (Bresenham). */
export function plotLine(from: Point, to: Point, plot: Plot): void {
  let { x, y } = from
  const dx = Math.abs(to.x - x)
  const dy = -Math.abs(to.y - y)
  const stepX = x < to.x ? 1 : -1
  const stepY = y < to.y ? 1 : -1
  let error = dx + dy
  for (;;) {
    plot(x, y)
    if (x === to.x && y === to.y) return
    const doubled = 2 * error
    if (doubled >= dy) {
      error += dy
      x += stepX
    }
    if (doubled <= dx) {
      error += dx
      y += stepY
    }
  }
}

/** İki köşesi verilen, köşeleri de içeren dikdörtgen. */
export function rectFromCorners(a: Point, b: Point): Rect {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(a.x - b.x) + 1,
    height: Math.abs(a.y - b.y) + 1,
  }
}

export function plotRectangle({ x, y, width, height }: Rect, filled: boolean, plot: Plot): void {
  for (let row = 0; row < height; row++) {
    const isEdgeRow = filled || row === 0 || row === height - 1
    const step = isEdgeRow ? 1 : Math.max(1, width - 1)
    for (let column = 0; column < width; column += step) plot(x + column, y + row)
  }
}

/** Dikdörtgenin içine tam oturan elips. Çift ve tek boyutlarda da simetriktir. */
export function plotEllipse(rect: Rect, filled: boolean, plot: Plot): void {
  const { width, height } = rect
  // Her satırda çizginin en soldaki ve onun bittiği piksel; sağ taraf bunun aynasıdır.
  const outer = new Int32Array(height).fill(width)
  const inner = new Int32Array(height).fill(-1)
  walkEllipse(width, height, (x, y) => {
    const left = Math.min(x, width - 1 - x)
    outer[y] = Math.min(outer[y], left)
    inner[y] = Math.max(inner[y], left)
  })

  for (let row = 0; row < height; row++) {
    const last = width - 1 - outer[row]
    for (let column = outer[row]; column <= last; column++) {
      const isOutline = column <= inner[row] || column >= width - 1 - inner[row]
      if (filled || isOutline) plot(rect.x + column, rect.y + row)
    }
  }
}

/** Alois Zingl'in dikdörtgene oturan elips algoritması. Bazı pikselleri birden fazla kez verir. */
function walkEllipse(width: number, height: number, plot: Plot): void {
  let left = 0
  let right = width - 1
  let a = right
  const b = height - 1
  const isOddHeight = b & 1
  let dx = 4 * (1 - a) * b * b
  let dy = 4 * (isOddHeight + 1) * a * a
  let error = dx + dy + isOddHeight * a * a

  let bottom = (b + 1) >> 1
  let top = bottom - isOddHeight
  const stepY = 8 * a * a
  const stepX = 8 * b * b
  do {
    plot(right, bottom)
    plot(left, bottom)
    plot(left, top)
    plot(right, top)
    const doubled = 2 * error
    if (doubled <= dy) {
      bottom++
      top--
      dy += stepY
      error += dy
    }
    if (doubled >= dx || 2 * error > dy) {
      left++
      right--
      dx += stepX
      error += dx
    }
  } while (left <= right)

  // Çok dar elipslerde döngü erken biter; kalan uçları tamamla.
  while (bottom - top <= b) {
    plot(left - 1, bottom)
    plot(right + 1, bottom++)
    plot(left - 1, top)
    plot(right + 1, top--)
  }
}

/** Kare veya daire için: ucu, iki eksende eşit uzaklığa getirir. */
export function constrainToSquare(start: Point, end: Point): Point {
  const dx = end.x - start.x
  const dy = end.y - start.y
  const size = Math.max(Math.abs(dx), Math.abs(dy))
  return { x: start.x + (dx < 0 ? -size : size), y: start.y + (dy < 0 ? -size : size) }
}

/** Çizgiyi basamakları eşit çıkan en yakın açıya oturtur: 0°, 26,6° (2:1), 45°, 63,4°, 90°. */
export function constrainLine(start: Point, end: Point): Point {
  const dx = Math.abs(end.x - start.x)
  const dy = Math.abs(end.y - start.y)
  const signX = end.x < start.x ? -1 : 1
  const signY = end.y < start.y ? -1 : 1
  const long = Math.max(dx, dy)
  // 2:1 çizgide her basamak 2 pikseldir; uzun kenar çift sayıda piksel olmalı.
  const steps = Math.max(1, Math.round((long + 1) / 2))
  const shapes = [
    { angle: 0, x: long, y: 0 },
    { angle: 26.565, x: steps * 2 - 1, y: steps - 1 },
    { angle: 45, x: long, y: long },
    { angle: 63.435, x: steps - 1, y: steps * 2 - 1 },
    { angle: 90, x: 0, y: long },
  ]
  const angle = (Math.atan2(dy, dx) * 180) / Math.PI
  const nearest = shapes.reduce((best, shape) =>
    Math.abs(shape.angle - angle) < Math.abs(best.angle - angle) ? shape : best,
  )
  return { x: start.x + signX * nearest.x, y: start.y + signY * nearest.y }
}

/** Köşeleri verilen çokgenin içi (çift-tek kuralı) ve istenirse kenarları. */
export function plotPolygon(points: readonly Point[], plot: Plot, withEdges = true): void {
  if (points.length === 0) return
  const top = Math.ceil(points.reduce((least, { y }) => Math.min(least, y), Infinity))
  const bottom = Math.floor(points.reduce((most, { y }) => Math.max(most, y), -Infinity))
  for (let y = top; y <= bottom; y++) {
    const crossings: number[] = []
    points.forEach((a, index) => {
      const b = points[(index + 1) % points.length]
      if (a.y > y === b.y > y) return
      crossings.push(a.x + ((y - a.y) * (b.x - a.x)) / (b.y - a.y))
    })
    crossings.sort((a, b) => a - b)
    for (let i = 0; i + 1 < crossings.length; i += 2) {
      for (let x = Math.ceil(crossings[i]); x <= Math.floor(crossings[i + 1]); x++) plot(x, y)
    }
  }
  if (withEdges) points.forEach((point, index) => plotLine(point, points[(index + 1) % points.length], plot))
}
