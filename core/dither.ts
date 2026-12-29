export const ORDERED_DITHERS = ['bayer2', 'bayer4', 'bayer8'] as const
export type OrderedDither = (typeof ORDERED_DITHERS)[number]
export type Dither = 'none' | OrderedDither | 'diffusion'

/** Bayer matrisi: bir küçüğünden türetilir. */
function bayer(size: number): number[][] {
  if (size === 1) return [[0]]
  const half = bayer(size / 2)
  return Array.from({ length: size }, (_, y) =>
    Array.from({ length: size }, (_, x) => {
      const quarter = [[0, 2], [3, 1]][Math.floor((2 * y) / size)][Math.floor((2 * x) / size)]
      return 4 * half[y % (size / 2)][x % (size / 2)] + quarter
    }),
  )
}
const MATRICES = { bayer2: bayer(2), bayer4: bayer(4), bayer8: bayer(8) }

/** Pikselin 0 ile 1 arasındaki eşiği. Oran bundan büyükse ikinci renk kullanılır. */
export function threshold(dither: OrderedDither, x: number, y: number): number {
  const matrix = MATRICES[dither]
  const size = matrix.length
  return (matrix[((y % size) + size) % size][((x % size) + size) % size] + 0.5) / (size * size)
}
