import { plotPolygon, type Point, type Rect } from './geometry'

/** Dikdörtgene oturan elipsin çevresi; piksel merkezlerinden geçen kapalı bir yol. */
export function arcPath({ x, y, width, height }: Rect): Point[] {
  const rx = (width - 1) / 2
  const ry = (height - 1) / 2
  const steps = Math.max(12, Math.ceil(Math.PI * (rx + ry)))
  return Array.from({ length: steps + 1 }, (_, i) => {
    const angle = (i / steps) * Math.PI * 2
    return { x: x + rx + rx * Math.cos(angle), y: y + ry + ry * Math.sin(angle) }
  })
}

/** Yolun çevresindeki piksellerin ne kadar kapandığı: 1 tam, 0 hiç. Anahtar "x,y". */
export function softCoverage(
  path: readonly Point[],
  { radius, isFilled }: { radius: number; isFilled: boolean },
): Map<string, number> {
  const coverage = new Map<string, number>()
  const reach = radius + 0.5
  for (let i = 0; i < Math.max(1, path.length - 1); i++) {
    const a = path[i]
    const b = path[i + 1] ?? a
    const [dx, dy] = [b.x - a.x, b.y - a.y]
    const squared = dx * dx + dy * dy
    for (let y = Math.ceil(Math.min(a.y, b.y) - reach); y <= Math.max(a.y, b.y) + reach; y++) {
      for (let x = Math.ceil(Math.min(a.x, b.x) - reach); x <= Math.max(a.x, b.x) + reach; x++) {
        const along = squared === 0 ? 0 : Math.min(1, Math.max(0, ((x - a.x) * dx + (y - a.y) * dy) / squared))
        const amount = Math.min(1, reach - Math.hypot(x - a.x - dx * along, y - a.y - dy * along))
        if (amount <= 0) continue
        const key = `${x},${y}`
        if (amount > (coverage.get(key) ?? 0)) coverage.set(key, amount)
      }
    }
  }
  if (isFilled) {
    for (const [x, y] of insideOf(path)) coverage.set(`${x},${y}`, 1)
  }
  return coverage
}

/** Merkezi yolun içinde kalan pikseller; kenar çizgisi sayılmaz. */
function insideOf(path: readonly Point[]): [number, number][] {
  const inside: [number, number][] = []
  plotPolygon(path, (x, y) => inside.push([x, y]), false)
  return inside
}
