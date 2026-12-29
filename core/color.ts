/** Renkler tek sayıda tutulur: 0xAABBGGRR. Little-endian bellekte bu R,G,B,A bayt sırasıdır. */
export function rgba(r: number, g: number, b: number, a = 255): number {
  return (r | (g << 8) | (b << 16) | (a << 24)) >>> 0
}

export const red = (c: number): number => c & 0xff
export const green = (c: number): number => (c >>> 8) & 0xff
export const blue = (c: number): number => (c >>> 16) & 0xff
export const alpha = (c: number): number => c >>> 24

/** Gri ton pikseli: 0xAAVV. */
export function gray(value: number, a = 255): number {
  return value | (a << 8)
}

export function grayToRgba(pixel: number): number {
  const v = pixel & 0xff
  return rgba(v, v, v, pixel >>> 8)
}

/** a * b / 255, yuvarlanmış. */
export function mul8(a: number, b: number): number {
  const t = a * b + 128
  return ((t >> 8) + t) >> 8
}

/** src'yi dst üzerine normal modda bindirir. opacity: 0-255. */
export function blendNormal(dst: number, src: number, opacity: number): number {
  const srcAlpha = mul8(alpha(src), opacity)
  if (srcAlpha === 0) return dst
  if (srcAlpha === 255) return src
  const dstAlpha = alpha(dst)
  if (dstAlpha === 0) return ((src & 0xffffff) | (srcAlpha << 24)) >>> 0

  const outAlpha = srcAlpha + dstAlpha - mul8(srcAlpha, dstAlpha)
  const mix = (d: number, s: number): number => d + Math.round(((s - d) * srcAlpha) / outAlpha)
  return rgba(
    mix(red(dst), red(src)),
    mix(green(dst), green(src)),
    mix(blue(dst), blue(src)),
    outAlpha,
  )
}
