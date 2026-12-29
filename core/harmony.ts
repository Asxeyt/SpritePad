import { alpha } from './color'
import { rgbToHsv, hsvToRgb } from './hsv'
import { fromLch, hueDistance, toLch } from './oklab'
import { mapColors } from './palette-ops'
import { pixelEncoder, pixelToRgba } from './pixel-color'
import { countColors, type Histogram } from './quantize'
import { renderColors } from './render'
import type { FrameId, LayerId, Sprite } from './sprite'

/** Renk çemberindeki düzenler: ana renge göre dereceler. */
export const HARMONIES = {
  monochrome: [0],
  analogous: [0, -30, 30],
  complementary: [0, 180],
  splitComplementary: [0, 150, 210],
  triadic: [0, 120, 240],
  square: [0, 90, 180, 270],
  tetradic: [0, 60, 180, 240],
} as const satisfies Record<string, readonly number[]>
export type Harmony = keyof typeof HARMONIES
export const HARMONY_IDS = Object.keys(HARMONIES) as Harmony[]

/** Bundan soluk renkler gri sayılır; tonları yoktur. */
const GRAY_CHROMA = 0.02

const isGray = (color: number): boolean => toLch(color).c < GRAY_CHROMA

/** Renk çemberindeki bir tonun en canlı hâli. */
const pureHue = (hue: number): number => hsvToRgb({ h: ((hue % 360) + 360) % 360, s: 1, v: 1 })

/** Rengin tonu değişir; gözün gördüğü parlaklığı korunur. */
function withHue(color: number, hue: number): number {
  const { l, c } = toLch(color)
  return fromLch({ l, c, h: toLch(pureHue(hue)).h }, alpha(color))
}

/** Renge uyan renkler; ilki kendisidir. */
export const harmonyColors = (color: number, harmony: Harmony): number[] =>
  HARMONIES[harmony].map((turn) => (turn === 0 ? color : withHue(color, rgbToHsv(color).h + turn)))

/** Çizimde en çok yer tutan canlı renk; hepsi griyse null. */
export function dominantColor(sprite: Sprite): number | null {
  const histogram: Histogram = new Map()
  for (const frame of sprite.frames) countColors(renderColors(sprite, frame.id), histogram)
  let best: number | null = null
  let bestWeight = 0
  for (const [color, count] of histogram) {
    if (isGray(color)) continue
    const weight = count * toLch(color).c
    if (weight > bestWeight) [best, bestWeight] = [color, weight]
  }
  return best
}

export interface HarmonyOptions {
  readonly harmony: Harmony
  /** RGBA; bütün tonlar buna göre dizilir. */
  readonly base: number
  /** Yüzde. 100'de tonlar tam yerine oturur, azaldıkça kendi çeşitliliklerini korurlar. */
  readonly strength: number
}

/** Her rengi, düzendeki en yakın tona çeker. Griler, siyah ve beyaz değişmez. */
export function harmonizer({ harmony, base, strength }: HarmonyOptions): (color: number) => number {
  const { h: baseHue } = rgbToHsv(base)
  const known = new Map<number, number>()
  return (color) => {
    let result = known.get(color)
    if (result === undefined) {
      result = color
      if (alpha(color) > 0 && !isGray(color)) {
        const { h } = rgbToHsv(color)
        const turn = HARMONIES[harmony]
          .map((angle) => hueDistance(h, baseHue + angle + 360))
          .reduce((best, item) => (Math.abs(item) < Math.abs(best) ? item : best))
        if (Math.abs(turn) >= 0.5) result = withHue(color, h + (turn * strength) / 100)
      }
      known.set(color, result)
    }
    return result
  }
}

/** Bütün sayfayı veya yalnızca cel'i (varsa seçimin içini) renk düzenine uydurur. */
export function harmonize(sprite: Sprite, options: HarmonyOptions, cel?: { readonly layerId: LayerId; readonly frameId: FrameId }): Sprite {
  if (sprite.colorMode === 'grayscale') return sprite
  const change = harmonizer(options)
  const palette = sprite.palette.map((color, index) => (index === sprite.transparentIndex ? color : change(color)))
  // Paletli çizimde paleti değiştirmek bütün pikselleri değiştirir.
  if (!cel && sprite.colorMode === 'indexed') return { ...sprite, palette }
  const toRgba = pixelToRgba(sprite)
  const encode = pixelEncoder(sprite)
  const { selection } = sprite
  const paint = (pixel: number): number => {
    const before = toRgba(pixel)
    const after = change(before)
    return after === before ? pixel : encode(after)
  }
  if (!cel) return { ...mapColors(sprite, sprite.colorMode, paint), palette }
  return mapColors(
    sprite, sprite.colorMode, (pixel, x, y) => (!selection || selection.has(x, y) ? paint(pixel) : pixel),
    (layer, frame) => layer.id === cel.layerId && frame === cel.frameId,
  )
}
