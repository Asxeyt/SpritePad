import { alpha, blue, green, red, rgba } from './color'

/** h: 0-360, s ve v: 0-1 */
export interface Hsv {
  readonly h: number
  readonly s: number
  readonly v: number
}

export function rgbToHsv(color: number): Hsv {
  const r = red(color) / 255
  const g = green(color) / 255
  const b = blue(color) / 255
  const v = Math.max(r, g, b)
  const delta = v - Math.min(r, g, b)
  if (delta === 0) return { h: 0, s: 0, v }
  const sector = v === r ? (g - b) / delta : v === g ? (b - r) / delta + 2 : (r - g) / delta + 4
  return { h: (sector * 60 + 360) % 360, s: delta / v, v }
}

export function hsvToRgb({ h, s, v }: Hsv, a = 255): number {
  const channel = (n: number): number => {
    const k = (n + h / 60) % 6
    return Math.round(255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1))))
  }
  return rgba(channel(5), channel(3), channel(1), a)
}

const hex2 = (value: number): string => value.toString(16).padStart(2, '0')

/** #rrggbb; renk tam opak değilse #rrggbbaa. */
export function toHex(color: number): string {
  const opaque = `#${hex2(red(color))}${hex2(green(color))}${hex2(blue(color))}`
  return alpha(color) === 255 ? opaque : opaque + hex2(alpha(color))
}

/** #rgb, #rrggbb ve #rrggbbaa kabul eder; # olmasa da olur. */
export function parseHex(text: string): number | null {
  let digits = text.trim().replace(/^#/, '')
  if (!/^([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(digits)) return null
  if (digits.length === 3) digits = [...digits].map((digit) => digit + digit).join('')
  const byte = (at: number): number => parseInt(digits.slice(at, at + 2), 16)
  return rgba(byte(0), byte(2), byte(4), digits.length === 8 ? byte(6) : 255)
}
