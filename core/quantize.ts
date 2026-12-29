import { alpha, blue, green, red, rgba } from './color'
import type { Palette } from './palette'

/** Renk → kaç pikselde kullanıldığı. Saydam pikseller sayılmaz. */
export type Histogram = Map<number, number>

export function countColors(colors: Uint32Array, histogram: Histogram = new Map()): Histogram {
  let last = 0
  let run = 0
  const add = (): void => void (run > 0 && alpha(last) > 0 && histogram.set(last, (histogram.get(last) ?? 0) + run))
  for (const color of colors) {
    if (color === last) {
      run++
      continue
    }
    add()
    last = color
    run = 1
  }
  add()
  return histogram
}

interface Entry {
  readonly channels: readonly [number, number, number, number]
  readonly count: number
}

interface Box {
  readonly entries: Entry[]
  readonly channel: number
  /** Ağırlıklı kare hata; en büyük kutu önce bölünür. */
  readonly error: number
  readonly mean: readonly number[]
}

function measure(entries: Entry[]): Box {
  const total = entries.reduce((sum, { count }) => sum + count, 0)
  const mean = [0, 1, 2, 3].map((i) => entries.reduce((sum, { channels, count }) => sum + channels[i] * count, 0) / total)
  const errors = [0, 1, 2, 3].map((i) =>
    entries.reduce((sum, { channels, count }) => sum + (channels[i] - mean[i]) ** 2 * count, 0),
  )
  const channel = errors.indexOf(Math.max(...errors))
  return { entries, channel, mean, error: errors[channel] }
}

/**
 * En çok size renge indirir. Renk sayısı zaten yetiyorsa renkler olduğu gibi kalır.
 * Kutuları ortalamadan böler, sonra her rengi en yakın merkeze yaklaştırarak düzeltir.
 */
export function quantize(histogram: Histogram, size: number): Palette {
  if (histogram.size <= size) return [...histogram.keys()]
  const entries = [...histogram].map(([color, count]): Entry => ({
    channels: [red(color), green(color), blue(color), alpha(color)], count,
  }))
  const boxes = [measure(entries)]
  while (boxes.length < size) {
    const worst = boxes.reduce((best, box, index) => (box.error > boxes[best].error ? index : best), 0)
    const { entries: items, channel, mean, error } = boxes[worst]
    if (error === 0) break
    boxes.splice(
      worst, 1,
      measure(items.filter(({ channels }) => channels[channel] <= mean[channel])),
      measure(items.filter(({ channels }) => channels[channel] > mean[channel])),
    )
  }

  let centers = boxes.map(({ mean }) => mean)
  // Çok renkli fotoğraflarda düzeltme uzun sürer ve fark edilmez.
  const rounds = entries.length * centers.length > 4_000_000 ? 0 : 4
  for (let round = 0; round < rounds; round++) {
    const sums = centers.map(() => [0, 0, 0, 0, 0])
    for (const { channels, count } of entries) {
      let best = 0
      let bestDistance = Infinity
      for (let i = 0; i < centers.length; i++) {
        const center = centers[i]
        const distance =
          (channels[0] - center[0]) ** 2 + (channels[1] - center[1]) ** 2 +
          (channels[2] - center[2]) ** 2 + (channels[3] - center[3]) ** 2
        if (distance < bestDistance) {
          best = i
          bestDistance = distance
        }
      }
      const sum = sums[best]
      for (let i = 0; i < 4; i++) sum[i] += channels[i] * count
      sum[4] += count
    }
    centers = centers.map((center, i) => (sums[i][4] > 0 ? sums[i].slice(0, 4).map((value) => value / sums[i][4]) : center))
  }
  const palette = centers.map(([r, g, b, a]) => rgba(Math.round(r), Math.round(g), Math.round(b), Math.round(a)))
  return [...new Set(palette)]
}
