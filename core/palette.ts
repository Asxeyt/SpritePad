import { rgba } from './color'

export type Palette = readonly number[]

const hex = (value: number): number =>
  rgba((value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff)

/** Yeni sprite'ların paleti. Sıra 0 saydamdır. Hazır paletler Faz 4'te gelecek. */
export const DEFAULT_PALETTE: Palette = [
  rgba(0, 0, 0, 0),
  hex(0x14151a),
  hex(0x3b3f4a),
  hex(0x7b8290),
  hex(0xc3c8d1),
  hex(0xfafaf5),
  hex(0x6b2b2e),
  hex(0xc8443c),
  hex(0xee8a3c),
  hex(0xf7cf5b),
  hex(0x2c5e3f),
  hex(0x5fae4e),
  hex(0x23416f),
  hex(0x3f8fd2),
  hex(0x8fdbe8),
  hex(0x8a4f9e),
]
