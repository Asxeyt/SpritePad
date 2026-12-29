import { describe, expect, it } from 'vitest'
import { brushPixels } from '../../src/core/brush'
import {
  constrainLine, constrainToSquare, plotEllipse, plotLine, plotRectangle, type Point,
} from '../../src/core/geometry'

function draw(width: number, height: number, plot: (put: (x: number, y: number) => void) => void): string[] {
  const rows = Array.from({ length: height }, () => new Array<string>(width).fill('.'))
  plot((x, y) => {
    if (rows[y]?.[x] === undefined) throw new Error(`alan dışı: ${x},${y}`)
    rows[y][x] = '#'
  })
  return rows.map((row) => row.join(''))
}

const ellipse = (width: number, height: number, filled: boolean) =>
  draw(width, height, (put) => plotEllipse({ x: 0, y: 0, width, height }, filled, put))

describe('elips', () => {
  it('bilinen küçük daireleri çizer', () => {
    expect(ellipse(3, 3, true)).toEqual(['.#.', '###', '.#.'])
    expect(ellipse(4, 4, true)).toEqual(['.##.', '####', '####', '.##.'])
    expect(ellipse(7, 7, false)).toEqual([
      '..###..', '.#...#.', '#.....#', '#.....#', '#.....#', '.#...#.', '..###..',
    ])
  })

  it('her boyutta alanı tam doldurur, simetriktir ve boşluk bırakmaz', () => {
    for (let width = 1; width <= 40; width++) {
      for (let height = 1; height <= 40; height++) {
        const label = `${width}x${height}`
        for (const filled of [false, true]) {
          const rows = ellipse(width, height, filled)
          expect(rows[0], label).toContain('#')
          expect(rows.some((row) => row[0] === '#'), label).toBe(true)
          expect(rows, label).toEqual(rows.toReversed())
          expect(rows, label).toEqual(rows.map((row) => [...row].reverse().join('')))
        }
        const outline = ellipse(width, height, false)
        const filled = ellipse(width, height, true)
        filled.forEach((row, y) => {
          // Her satır tek parça olmalı ve dolu hâlin sınırı çizgiyle aynı olmalı.
          expect(row, label).toMatch(/^\.*#+\.*$/)
          expect(outline[y].indexOf('#'), label).toBe(row.indexOf('#'))
        })
        for (let y = 1; y < height; y++) {
          // Ardışık satırların sol sınırları birbirine değmeli.
          const left = outline[y].indexOf('#')
          const previous = outline[y - 1]
          const touches = [left - 1, left, left + 1].some((x) => previous[x] === '#')
          const reaches = outline[y].slice(0, Math.ceil(width / 2) + 1).includes('#')
          expect(touches || reaches, label).toBe(true)
        }
      }
    }
  })
})

describe('çizgi ve dikdörtgen', () => {
  it('çizgi iki uca da değer ve atlama yapmaz', () => {
    for (const to of [{ x: 7, y: 3 }, { x: -5, y: 9 }, { x: 0, y: 0 }, { x: -4, y: -4 }, { x: 0, y: -6 }]) {
      const path: Point[] = []
      plotLine({ x: 0, y: 0 }, to, (x, y) => path.push({ x, y }))
      expect(path[0]).toEqual({ x: 0, y: 0 })
      expect(path.at(-1)).toEqual(to)
      expect(path).toHaveLength(Math.max(Math.abs(to.x), Math.abs(to.y)) + 1)
    }
  })

  it('dikdörtgenin çerçevesi ve dolusu', () => {
    const rectangle = (filled: boolean) =>
      draw(4, 3, (put) => plotRectangle({ x: 0, y: 0, width: 4, height: 3 }, filled, put))
    expect(rectangle(false)).toEqual(['####', '#..#', '####'])
    expect(rectangle(true)).toEqual(['####', '####', '####'])
    expect(draw(1, 3, (put) => plotRectangle({ x: 0, y: 0, width: 1, height: 3 }, false, put)))
      .toEqual(['#', '#', '#'])
  })

  it('Shift ile kareye ve düzgün açılara oturur', () => {
    const origin = { x: 5, y: 5 }
    expect(constrainToSquare(origin, { x: 9, y: 3 })).toEqual({ x: 9, y: 1 })
    expect(constrainLine(origin, { x: 15, y: 6 })).toEqual({ x: 15, y: 5 })
    expect(constrainLine(origin, { x: 1, y: 9 })).toEqual({ x: 1, y: 9 })

    // 2:1 çizginin her basamağı tam iki piksel olmalı.
    const end = constrainLine({ x: 0, y: 0 }, { x: 11, y: 5 })
    const rows = new Map<number, number>()
    plotLine({ x: 0, y: 0 }, end, (_, y) => rows.set(y, (rows.get(y) ?? 0) + 1))
    expect([...rows.values()]).toEqual([2, 2, 2, 2, 2, 2])
  })
})

it('fırça istenen boyuttadır ve imleci içerir', () => {
  for (let size = 1; size <= 64; size++) {
    for (const shape of ['square', 'circle'] as const) {
      const pixels = brushPixels({ size, shape })
      const xs = pixels.map((pixel) => pixel.x)
      expect(Math.max(...xs) - Math.min(...xs) + 1).toBe(size)
      expect(pixels.some(({ x, y }) => x === 0 && y === 0)).toBe(true)
    }
  }
})
