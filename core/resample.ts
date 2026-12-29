import { alpha, blue, green, red, rgba } from './color'
import { PixelImage } from './image'

/** Saat yönünde 90 derecelik dönüş sayısı. */
export type QuarterTurns = 1 | 2 | 3

export function rotateImage(image: PixelImage, turns: QuarterTurns): PixelImage {
  const { width: w, height: h, mode } = image
  if (turns === 2) return PixelImage.from(w, h, mode, (x, y) => image.getPixel(w - 1 - x, h - 1 - y))
  return turns === 1
    ? PixelImage.from(h, w, mode, (x, y) => image.getPixel(y, h - 1 - x))
    : PixelImage.from(h, w, mode, (x, y) => image.getPixel(w - 1 - y, x))
}

export type FlipAxis = 'horizontal' | 'vertical'

export function flipImage(image: PixelImage, axis: FlipAxis): PixelImage {
  const { width: w, height: h, mode } = image
  return PixelImage.from(w, h, mode, (x, y) =>
    axis === 'horizontal' ? image.getPixel(w - 1 - x, y) : image.getPixel(x, h - 1 - y),
  )
}

/** Keskin ölçekleme: her yeni piksel en yakın eski pikselin aynısıdır. */
export function scaleNearest(image: PixelImage, width: number, height: number): PixelImage {
  return PixelImage.from(width, height, image.mode, (x, y) =>
    image.getPixel(
      Math.min(image.width - 1, Math.floor(((x + 0.5) * image.width) / width)),
      Math.min(image.height - 1, Math.floor(((y + 0.5) * image.height) / height)),
    ),
  )
}

/** Yumuşak ölçekleme (bilinear). Saydam komşuların rengi karışmasın diye alfayla ağırlıklı hesaplar. */
export function scaleSmooth(
  image: PixelImage,
  width: number,
  height: number,
  toRgba: (pixel: number) => number,
  encode: (color: number) => number,
): PixelImage {
  const clamp = (value: number, max: number): number => Math.min(max, Math.max(0, value))
  return PixelImage.from(width, height, image.mode, (x, y) => {
    const sourceX = ((x + 0.5) * image.width) / width - 0.5
    const sourceY = ((y + 0.5) * image.height) / height - 0.5
    const left = Math.floor(sourceX)
    const top = Math.floor(sourceY)
    let [r, g, b, a] = [0, 0, 0, 0]
    for (let i = 0; i < 4; i++) {
      const column = left + (i & 1)
      const row = top + (i >> 1)
      const weight = (1 - Math.abs(sourceX - column)) * (1 - Math.abs(sourceY - row))
      const color = toRgba(image.getPixel(clamp(column, image.width - 1), clamp(row, image.height - 1)))
      const share = weight * alpha(color)
      r += red(color) * share
      g += green(color) * share
      b += blue(color) * share
      a += share
    }
    return encode(a < 0.5 ? 0 : rgba(Math.round(r / a), Math.round(g / a), Math.round(b / a), Math.round(a)))
  })
}

/** Scale2x: eğik kenarları basamaklarını koruyarak iki katına büyütür. Yeni renk üretmez. */
function scale2x(source: Uint32Array, width: number, height: number): Uint32Array {
  const result = new Uint32Array(source.length * 4)
  const at = (x: number, y: number): number =>
    source[Math.min(height - 1, Math.max(0, y)) * width + Math.min(width - 1, Math.max(0, x))]
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const center = source[y * width + x]
      const [up, left, right, down] = [at(x, y - 1), at(x - 1, y), at(x + 1, y), at(x, y + 1)]
      const isEdge = up !== down && left !== right
      const to = y * 4 * width + x * 2
      result[to] = isEdge && left === up ? left : center
      result[to + 1] = isEdge && up === right ? right : center
      result[to + width * 2] = isEdge && left === down ? left : center
      result[to + width * 2 + 1] = isEdge && down === right ? right : center
    }
  }
  return result
}

/** RotSprite'ın ilk adımı: görüntünün, kenarları düzgünleştirilmiş 8 katı büyük hâli. */
export function enlargeForRotation(image: PixelImage) {
  const { width, height } = image
  let pixels: Uint32Array = Uint32Array.from({ length: width * height }, (_, i) => image.getPixel(i % width, Math.floor(i / width)))
  let [w, h] = [width, height]
  for (let i = 0; i < 3; i++) {
    pixels = scale2x(pixels, w, h)
    w *= 2
    h *= 2
  }
  return { width: w, height: h, pixels }
}
