import { rgba } from './color'
import { mixColors } from './gradient'
import { hsvToRgb } from './hsv'
import { DEFAULT_PALETTE, type Palette } from './palette'

const hex = (text: string): Palette =>
  text.split(' ').map((color) => {
    const value = Number.parseInt(color, 16)
    return rgba(value >> 16, (value >> 8) & 0xff, value & 0xff)
  })

/** Koyudan açığa, gölgede soğuk ışıkta sıcak tona kayan renk geçişi. */
const ramp = (hue: number, saturation: number, steps: number): Palette =>
  Array.from({ length: steps }, (_, i) => {
    const light = i / (steps - 1)
    return hsvToRgb({
      h: (hue + (light - 0.5) * -34 + 360) % 360, s: saturation * (1.1 - light * 0.75), v: 0.22 + light * 0.76,
    })
  })
const grays = (count: number): Palette =>
  Array.from({ length: count }, (_, i) => mixColors(rgba(0, 0, 0), rgba(255, 255, 255), i / (count - 1)))
const cube = (levels: readonly number[]): Palette =>
  levels.flatMap((r) => levels.flatMap((g) => levels.map((b) => rgba(r, g, b))))

/** Kendi paletlerimiz ile eski donanımların sabit renkleri. */
export const PALETTE_PRESETS = {
  spritepad16: { name: 'SpritePad 16', colors: DEFAULT_PALETTE.slice(1) },
  spritepad32: {
    name: 'SpritePad 32',
    colors: [...grays(4), ...[5, 32, 95, 165, 215, 285, 335].flatMap((hue) => ramp(hue, 0.78, 4))],
  },
  spritepad64: {
    name: 'SpritePad 64',
    colors: [...grays(8), ...[2, 26, 48, 92, 140, 178, 212, 244, 284, 326].flatMap((hue) => ramp(hue, 0.8, 5)), ...ramp(25, 0.42, 6)],
  },
  mono: { name: '1-bit', colors: grays(2) },
  gray16: { name: 'Gray 16', colors: grays(16) },
  gameboy: { name: 'Game Boy', colors: hex('0f380f 306230 8bac0f 9bbc0f') },
  c64: {
    name: 'Commodore 64',
    colors: hex('000000 ffffff 68372b 70a4b2 6f3d86 588d43 352879 b8c76f 6f4f25 433900 9a6759 444444 6c6c6c 9ad284 6c5eb5 959595'),
  },
  cga: {
    name: 'CGA',
    colors: hex('000000 0000aa 00aa00 00aaaa aa0000 aa00aa aa5500 aaaaaa 555555 5555ff 55ff55 55ffff ff5555 ff55ff ffff55 ffffff'),
  },
  ega64: { name: 'EGA 64', colors: cube([0, 0x55, 0xaa, 0xff]) },
  zx: {
    name: 'ZX Spectrum',
    colors: hex('000000 0000d8 d80000 d800d8 00d800 00d8d8 d8d800 d8d8d8 0000ff ff0000 ff00ff 00ff00 00ffff ffff00 ffffff'),
  },
  web: { name: 'Web 216', colors: cube([0, 0x33, 0x66, 0x99, 0xcc, 0xff]) },
} as const satisfies Record<string, { name: string; colors: Palette }>

export type PresetId = keyof typeof PALETTE_PRESETS
export const PRESET_IDS = Object.keys(PALETTE_PRESETS) as PresetId[]
