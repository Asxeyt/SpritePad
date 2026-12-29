import { alpha, blendNormal, blue, green, mul8, red, rgba } from './color'

/** Sıra, .aseprite dosyasındaki numaralardır. */
export const BLEND_MODES = [
  'normal', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'colorDodge', 'colorBurn', 'hardLight',
  'softLight', 'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity', 'addition',
  'subtract', 'divide',
] as const
export type BlendMode = (typeof BLEND_MODES)[number]

type Channel = (backdrop: number, source: number) => number
type Rgb = readonly [number, number, number]

const hardLight: Channel = (b, s) => (s < 128 ? mul8(b, s * 2) : screen(b, s * 2 - 255))
const screen: Channel = (b, s) => b + s - mul8(b, s)

/** Kanalları birbirinden bağımsız karıştıran modlar. */
const CHANNELS: Partial<Record<BlendMode, Channel>> = {
  multiply: mul8,
  screen,
  overlay: (b, s) => hardLight(s, b),
  darken: Math.min,
  lighten: Math.max,
  colorDodge: (b, s) => (b === 0 ? 0 : s === 255 ? 255 : Math.min(255, (b * 255) / (255 - s))),
  colorBurn: (b, s) => (b === 255 ? 255 : s === 0 ? 0 : 255 - Math.min(255, ((255 - b) * 255) / s)),
  hardLight,
  softLight(b, s) {
    const x = b / 255
    const y = s / 255
    const d = x <= 0.25 ? ((16 * x - 12) * x + 4) * x : Math.sqrt(x)
    return 255 * (y <= 0.5 ? x - (1 - 2 * y) * x * (1 - x) : x + (2 * y - 1) * (d - x))
  },
  difference: (b, s) => Math.abs(b - s),
  exclusion: (b, s) => b + s - 2 * mul8(b, s),
  addition: (b, s) => Math.min(255, b + s),
  subtract: (b, s) => Math.max(0, b - s),
  divide: (b, s) => (b === 0 ? 0 : b >= s ? 255 : (b * 255) / s),
}

const luminosity = ([r, g, b]: Rgb): number => 0.3 * r + 0.59 * g + 0.11 * b
const saturation = (color: Rgb): number => Math.max(...color) - Math.min(...color)

function setLuminosity(color: Rgb, target: number): Rgb {
  const shift = target - luminosity(color)
  const moved = color.map((c) => c + shift)
  const low = Math.min(...moved)
  const high = Math.max(...moved)
  return moved.map((c) => {
    if (low < 0) return target + ((c - target) * target) / (target - low)
    if (high > 255) return target + ((c - target) * (255 - target)) / (high - target)
    return c
  }) as unknown as Rgb
}

function setSaturation(color: Rgb, target: number): Rgb {
  const low = Math.min(...color)
  const range = Math.max(...color) - low
  return color.map((c) => (range === 0 ? 0 : ((c - low) * target) / range)) as unknown as Rgb
}

/** Ton, doygunluk ve parlaklığı birlikte ele alan modlar. */
const COLORS: Partial<Record<BlendMode, (backdrop: Rgb, source: Rgb) => Rgb>> = {
  hue: (b, s) => setLuminosity(setSaturation(s, saturation(b)), luminosity(b)),
  saturation: (b, s) => setLuminosity(setSaturation(b, saturation(s)), luminosity(b)),
  color: (b, s) => setLuminosity(s, luminosity(b)),
  luminosity: (b, s) => setLuminosity(b, luminosity(s)),
}

/** src'yi dst üzerine verilen modda bindirir. opacity: 0-255. */
export function blend(mode: BlendMode, dst: number, src: number, opacity: number): number {
  const backdropAlpha = alpha(dst)
  if (mode === 'normal' || backdropAlpha === 0 || alpha(src) === 0) return blendNormal(dst, src, opacity)

  const backdrop: Rgb = [red(dst), green(dst), blue(dst)]
  const source: Rgb = [red(src), green(src), blue(src)]
  const channel = CHANNELS[mode]
  const mixed = channel
    ? source.map((value, index) => channel(backdrop[index], value))
    : COLORS[mode]!(backdrop, source)
  // Zemin yarı saydamsa karışım etkisi de o oranda azalır.
  const [r, g, b] = source.map((value, index) =>
    Math.round(value + ((mixed[index] - value) * backdropAlpha) / 255),
  )
  return blendNormal(dst, rgba(r, g, b, alpha(src)), opacity)
}
