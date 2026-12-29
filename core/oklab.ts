import { blue, green, red, rgba } from './color'

/** Gözün algısına yakın renk uzayı. l: 0-1 parlaklık, c: canlılık, h: derece. Tonlar HSV'dekilerden farklı yerdedir. */
export interface Lch {
  readonly l: number
  readonly c: number
  readonly h: number
}

const toLinear = (value: number): number => {
  const v = value / 255
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
}
const fromLinear = (v: number): number => 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)

// Katsayılar Björn Ottosson'un yayımladığı Oklab tanımındandır.
export function toLab(color: number): readonly [l: number, a: number, b: number] {
  const [r, g, b] = [toLinear(red(color)), toLinear(green(color)), toLinear(blue(color))]
  const x = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const y = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const z = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [
    0.2104542553 * x + 0.793617785 * y - 0.0040720468 * z,
    1.9779984951 * x - 2.428592205 * y + 0.4505937099 * z,
    0.0259040371 * x + 0.7827717662 * y - 0.808675766 * z,
  ]
}

export function toLch(color: number): Lch {
  const [l, a, b] = toLab(color)
  return { l, c: Math.hypot(a, b), h: ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360 }
}

function channelsOf({ l, c, h }: Lch): readonly number[] {
  const angle = (h * Math.PI) / 180
  const [a, b] = [c * Math.cos(angle), c * Math.sin(angle)]
  const x = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const y = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const z = (l - 0.0894841775 * a - 1.291485548 * b) ** 3
  return [
    4.0767416621 * x - 3.3077115913 * y + 0.2309699292 * z,
    -1.2684380046 * x + 2.6097574011 * y - 0.3413193965 * z,
    -0.0041960863 * x - 0.7034186147 * y + 1.707614701 * z,
  ]
}

const isShowable = (channels: readonly number[]): boolean => channels.every((value) => value > -0.0005 && value < 1.0005)

/** Ekranda gösterilemeyen renklerin parlaklığı ve tonu korunur, canlılığı azaltılır. */
export function fromLch(color: Lch, a = 255): number {
  let channels = channelsOf(color)
  if (!isShowable(channels)) {
    let [low, high] = [0, color.c]
    for (let i = 0; i < 16; i++) {
      const middle = (low + high) / 2
      if (isShowable(channelsOf({ ...color, c: middle }))) low = middle
      else high = middle
    }
    channels = channelsOf({ ...color, c: low })
  }
  const [r, g, b] = channels.map((value) => Math.min(255, Math.max(0, Math.round(fromLinear(Math.min(1, Math.max(0, value)))))))
  return rgba(r, g, b, a)
}

/** a'dan b'ye en kısa dönüş, -180 ile 180 arası. */
export const hueDistance = (a: number, b: number): number => ((b - a + 540) % 360) - 180
