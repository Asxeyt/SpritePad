import { blue, green, red, rgba } from '../core/color'
import { MAX_FRAME_DURATION, type Sprite } from '../core/sprite'
import { countColors, quantize, type Histogram } from '../core/quantize'
import { UserError } from '../i18n/user-error'
import { Reader, Writer } from './binary'
import { checkSize, indexPixels, spriteFromImages, type Picture } from './pictures'

const FLI = 0xaf11
const FLC = 0xaf12
const FRAME = 0xf1fa
const CHUNK = { color256: 4, wordDelta: 7, color64: 11, byteDelta: 12, black: 13, runs: 15, copy: 16 }

const magicOf = (bytes: Uint8Array): number => bytes[4] | (bytes[5] << 8)
export const isFlc = (bytes: Uint8Array): boolean => bytes.length > 128 && [FLI, FLC].includes(magicOf(bytes))

export function decodeFlc(bytes: Uint8Array, layerName: string): Sprite {
  if (!isFlc(bytes)) throw new UserError('error.damaged')
  const file = new Reader(bytes)
  file.position = 6
  const count = file.u16()
  const width = file.u16()
  const height = file.u16()
  checkSize(width, height)
  file.skip(4)
  const speed = file.u32()
  // FLI hızı 1/70 saniye, FLC hızı milisaniye cinsindendir.
  const duration = Math.max(1, Math.round(magicOf(bytes) === FLI ? (speed * 1000) / 70 : speed)) || 1
  const palette = new Uint32Array(256).fill(rgba(0, 0, 0))
  const pixels = new Uint8Array(width * height)
  const pictures: Picture[] = []

  file.position = 128
  while (file.remaining >= 16 && pictures.length < count) {
    const start = file.position
    const size = file.u32()
    const type = file.u16()
    if (size < 6) throw new UserError('error.damaged')
    if (type === FRAME) {
      const chunks = file.u16()
      file.skip(8)
      for (let i = 0; i < chunks; i++) {
        const at = file.position
        const length = file.u32()
        if (length < 6) throw new UserError('error.damaged')
        readChunk(file, file.u16(), { width, height, palette, pixels })
        file.position = Math.min(bytes.length, at + length)
      }
      pictures.push({ width, height, colors: Uint32Array.from(pixels, (index) => palette[index]), duration })
    }
    file.position = Math.min(bytes.length, start + size)
  }
  if (pictures.length === 0) throw new UserError('error.damaged')
  return spriteFromImages(joinRepeats(pictures), layerName)
}

/** Bütün kareler aynı sürede oynadığı için uzun kareler dosyada tekrarlanır; okurken tek kareye iner. */
function joinRepeats(pictures: readonly Picture[]): Picture[] {
  const result: Picture[] = []
  for (const picture of pictures) {
    const last = result.at(-1)
    if (last && last.duration + picture.duration <= MAX_FRAME_DURATION && last.colors.every((color, i) => color === picture.colors[i])) {
      result[result.length - 1] = { ...last, duration: last.duration + picture.duration }
    } else result.push(picture)
  }
  return result
}

interface Screen {
  readonly width: number
  readonly height: number
  readonly palette: Uint32Array
  readonly pixels: Uint8Array
}

function readChunk(file: Reader, type: number, { width, height, palette, pixels }: Screen): void {
  const put = (x: number, y: number, index: number): void => {
    if (x < width && y < height) pixels[y * width + x] = index
  }
  switch (type) {
    case CHUNK.color256:
    case CHUNK.color64: {
      const scale = type === CHUNK.color64 ? 255 / 63 : 1
      const level = (): number => Math.min(255, Math.round(file.u8() * scale))
      let index = 0
      for (let packets = file.u16(); packets > 0; packets--) {
        index += file.u8()
        for (let n = file.u8() || 256; n > 0; n--) palette[index++ & 255] = rgba(level(), level(), level())
      }
      return
    }
    case CHUNK.black:
      pixels.fill(0)
      return
    case CHUNK.copy:
      pixels.set(file.take(width * height))
      return
    case CHUNK.runs:
      for (let y = 0; y < height; y++) {
        file.skip(1)
        for (let x = 0; x < width;) {
          const size = (file.u8() << 24) >> 24
          if (size === 0) break
          if (size > 0) {
            const index = file.u8()
            for (let i = 0; i < size; i++) put(x++, y, index)
          } else for (let i = 0; i < -size; i++) put(x++, y, file.u8())
        }
      }
      return
    case CHUNK.byteDelta: {
      const first = file.u16()
      const lines = file.u16()
      for (let y = first; y < first + lines; y++) {
        let x = 0
        for (let packets = file.u8(); packets > 0; packets--) {
          x += file.u8()
          const size = (file.u8() << 24) >> 24
          if (size < 0) {
            const index = file.u8()
            for (let i = 0; i < -size; i++) put(x++, y, index)
          } else for (let i = 0; i < size; i++) put(x++, y, file.u8())
        }
      }
      return
    }
    case CHUNK.wordDelta: {
      let y = 0
      for (let lines = file.u16(); lines > 0; lines--) {
        let packets = file.u16()
        // İlk iki bit sözcüğün türünü söyler: satır atlama, son pikseli yazma veya paket sayısı.
        while (packets >= 0x8000) {
          if (packets >= 0xc000) y += 0x10000 - packets
          else put(width - 1, y, packets & 0xff)
          packets = file.u16()
        }
        let x = 0
        for (; packets > 0; packets--) {
          x += file.u8()
          const size = (file.u8() << 24) >> 24
          if (size < 0) {
            const [a, b] = [file.u8(), file.u8()]
            for (let i = 0; i < -size; i++) {
              put(x++, y, a)
              put(x++, y, b)
            }
          } else for (let i = 0; i < size * 2; i++) put(x++, y, file.u8())
        }
        y++
      }
    }
  }
}

const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b))

/** 256 renge iner; renkler opak olmalıdır. Kare süreleri farklıysa uzun kareler tekrarlanır. */
export function encodeFlc(pictures: readonly Picture[]): Uint8Array<ArrayBuffer> {
  const { width, height } = pictures[0]
  const all: Histogram = new Map()
  for (const { colors } of pictures) countColors(colors, all)
  const palette = (all.size <= 256 ? [...all.keys()] : quantize(all, 256)).map((color) => (color | 0xff000000) >>> 0)
  let step = pictures.reduce((result, { duration }) => gcd(result, duration), 0)
  // Çok farklı süreler dosyayı şişirmesin; sığmazsa süreler yaklaşık olur.
  while (pictures.reduce((sum, { duration }) => sum + Math.max(1, Math.round(duration / step)), 0) > 4000) step *= 2
  const repeats = pictures.map(({ duration }) => Math.max(1, Math.round(duration / step)))

  const file = new Writer().u32(0).u16(FLC, repeats.reduce((a, b) => a + b), width, height, 8, 3).u32(step).zeros(108)
  const offsets: number[] = []
  const writeFrame = (picture: Picture | null, hasPalette: boolean): void => {
    offsets.push(file.length)
    const start = file.length
    file.u32(0).u16(FRAME, picture ? (hasPalette ? 2 : 1) : 0).zeros(8)
    if (picture && hasPalette) {
      file.u32(6 + 4 + 768).u16(CHUNK.color256, 1).u8(0, 0)
      for (let i = 0; i < 256; i++) file.u8(red(palette[i] ?? 0), green(palette[i] ?? 0), blue(palette[i] ?? 0))
    }
    if (picture) writePixels(file, indexPixels(picture.colors, palette), width, height)
    file.patchU32(start, file.length - start)
  }
  pictures.forEach((picture, index) => {
    writeFrame(picture, index === 0)
    for (let i = 1; i < repeats[index]; i++) writeFrame(null, false)
  })
  // Başa dönerken kullanılan fazladan kare.
  writeFrame(pictures[0], false)
  file.patchU32(0, file.length)
  file.patchU32(80, offsets[0])
  file.patchU32(84, offsets[1])
  return file.finish()
}

function writePixels(file: Writer, indexes: Uint8Array, width: number, height: number): void {
  const packed = new Writer().u32(0).u16(CHUNK.runs)
  for (let y = 0; y < height; y++) {
    packed.u8(0)
    const row = indexes.subarray(y * width, (y + 1) * width)
    for (let x = 0; x < width;) {
      let run = 1
      while (run < 127 && x + run < width && row[x + run] === row[x]) run++
      if (run > 1) {
        packed.u8(run, row[x])
        x += run
        continue
      }
      let end = x + 1
      while (end < width && end - x < 127 && (end + 1 >= width || row[end] !== row[end + 1])) end++
      packed.u8(256 - (end - x)).raw(row.subarray(x, end))
      x = end
    }
  }
  if (packed.length % 2 === 1) packed.u8(0)
  if (packed.length > indexes.length + 7) {
    file.u32(6 + indexes.length + (indexes.length % 2)).u16(CHUNK.copy).raw(indexes).zeros(indexes.length % 2)
    return
  }
  packed.patchU32(0, packed.length)
  file.raw(packed.finish())
}
