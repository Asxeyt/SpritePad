import { alpha, blendNormal, blue, gray, grayToRgba, green, red } from './color'
import type { Palette } from './palette'
import type { Sprite } from './sprite'

type ColorSpace = Pick<Sprite, 'colorMode' | 'palette' | 'transparentIndex'>

/** Paletteki en yakın opak renk. Saydam sıra yalnızca tam saydam renk için kullanılır. */
export function nearestPaletteIndex(color: number, palette: Palette, transparentIndex: number): number {
  if (alpha(color) === 0) return transparentIndex
  let best = transparentIndex
  let bestDistance = Infinity
  palette.forEach((entry, index) => {
    if (index === transparentIndex) return
    const distance =
      (red(entry) - red(color)) ** 2 +
      (green(entry) - green(color)) ** 2 +
      (blue(entry) - blue(color)) ** 2 +
      (alpha(entry) - alpha(color)) ** 2
    if (distance < bestDistance) {
      best = index
      bestDistance = distance
    }
  })
  return best
}

/** Sprite'ın renk modundaki pikseli RGBA'ya çevirir. */
export function pixelToRgba({ colorMode, palette, transparentIndex }: ColorSpace): (pixel: number) => number {
  switch (colorMode) {
    case 'rgb':
      return (pixel) => pixel
    case 'grayscale':
      return grayToRgba
    case 'indexed':
      // Palette bulunmayan bir sıra saydam sayılır.
      return (pixel) => (pixel === transparentIndex ? 0 : (palette[pixel] ?? 0))
  }
}

/** RGBA rengi sprite'ın renk moduna çevirir. Gri tonda gözün algıladığı parlaklık kullanılır. */
export function rgbaToPixel(color: number, { colorMode, palette, transparentIndex }: ColorSpace): number {
  switch (colorMode) {
    case 'rgb':
      return color
    case 'grayscale':
      return gray(
        Math.round(0.2126 * red(color) + 0.7152 * green(color) + 0.0722 * blue(color)),
        alpha(color),
      )
    case 'indexed':
      return nearestPaletteIndex(color, palette, transparentIndex)
  }
}

/** rgbaToPixel'in, aynı renkleri yeniden aramayan hâli. Çok pikselli işler için. */
export function pixelEncoder(space: ColorSpace): (color: number) => number {
  if (space.colorMode !== 'indexed') return (color) => rgbaToPixel(color, space)
  const known = new Map<number, number>()
  return (color) => {
    let pixel = known.get(color)
    if (pixel === undefined) known.set(color, (pixel = rgbaToPixel(color, space)))
    return pixel
  }
}

/** Verilen rengi mevcut pikselin üzerine süren işlev. Yarı saydam renkler alttakiyle karışır. */
export function painter(color: number, space: ColorSpace): (current: number) => number {
  const pixel = rgbaToPixel(color, space)
  // Paletli modda ara renk olmadığı için karıştırma yapılmaz.
  if (space.colorMode === 'indexed' || alpha(color) === 255) return () => pixel
  if (alpha(color) === 0) return (current) => current
  if (space.colorMode === 'rgb') return (current) => blendNormal(current, color, 255)
  const source = grayToRgba(pixel)
  return (current) => {
    const mixed = blendNormal(grayToRgba(current), source, 255)
    return gray(red(mixed), alpha(mixed))
  }
}
