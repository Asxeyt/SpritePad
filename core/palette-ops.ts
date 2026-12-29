import { alpha, blue, green, red, rgba } from './color'
import { threshold, type Dither } from './dither'
import { isSimilar } from './fill'
import { mixColors } from './gradient'
import { rgbToHsv } from './hsv'
import { PixelImage, type ColorMode } from './image'
import type { Palette } from './palette'
import { nearestPaletteIndex, pixelEncoder, pixelToRgba } from './pixel-color'
import { countColors, quantize, type Histogram } from './quantize'
import { renderColors } from './render'
import {
  addFrame, celLayers, getCel, getImage, linkCel, mapCels, putCel, type CelLayer, type FrameId, type Sprite,
} from './sprite'

export const MAX_PALETTE_SIZE = 256

const mapImage = (image: PixelImage, mode: ColorMode, change: (pixel: number, x: number, y: number) => number): PixelImage =>
  image.mode === mode
    ? image.edit((draft) => {
        for (let y = 0; y < image.height; y++) {
          for (let x = 0; x < image.width; x++) {
            const before = image.getPixel(x, y)
            const after = change(before, x, y)
            if (after !== before) draft.setPixel(x, y, after)
          }
        }
      })
    : PixelImage.from(image.width, image.height, mode, (x, y) => change(image.getPixel(x, y), x, y))

type ColorTarget = (layer: CelLayer, frameId: FrameId) => boolean

/** Bütün piksel görüntülerini (karolar dahil) dönüştürür. x ve y, sprite'taki yerdir. */
export function mapColors(
  sprite: Sprite,
  mode: ColorMode,
  change: (pixel: number, x: number, y: number, isBackground: boolean) => number,
  isTarget?: ColorTarget,
): Sprite {
  const mapped = mapCels(
    sprite,
    (image, cel, layer) =>
      layer.type === 'tilemap' ? {} : { image: mapImage(image, mode, (pixel, x, y) => change(pixel, x + cel.x, y + cel.y, layer.background)) },
    isTarget,
  )
  return {
    ...mapped,
    tilesets: isTarget
      ? sprite.tilesets
      : sprite.tilesets.map((tileset) => ({ ...tileset, image: mapImage(tileset.image, mode, (pixel, x, y) => change(pixel, x, y, false)) })),
  }
}

// --- Palet düzenleme ---

/** order[i]: yeni i. sıraya gelecek rengin eski sırası. Çizimin görünüşü değişmez. */
function reorder(sprite: Sprite, order: readonly number[]): Sprite {
  const { palette, transparentIndex } = sprite
  const places = new Map(order.map((old, index) => [old, index]))
  const next = order.map((index) => palette[index])
  const moved = sprite.colorMode !== 'indexed' || order.every((old, index) => old === index)
    ? sprite
    : mapColors(sprite, 'indexed', (pixel) => places.get(pixel) ?? pixel)
  return { ...moved, palette: next, transparentIndex: places.get(transparentIndex) ?? 0 }
}

const indexes = (palette: Palette): number[] => palette.map((_, index) => index)

export function setPaletteColor(sprite: Sprite, index: number, color: number): Sprite {
  if (index === sprite.transparentIndex || sprite.palette[index] === undefined || sprite.palette[index] === color) return sprite
  return { ...sprite, palette: sprite.palette.with(index, color) }
}

/** Palette olmayan renkleri sona ekler; yer kalmadıysa fazlası atılır. */
export function addPaletteColors(sprite: Sprite, colors: readonly number[]): Sprite {
  const known = new Set(sprite.palette)
  const added = [...new Set(colors)].filter((color) => alpha(color) > 0 && !known.has(color))
  if (added.length === 0) return sprite
  return { ...sprite, palette: [...sprite.palette, ...added].slice(0, Math.max(sprite.palette.length, MAX_PALETTE_SIZE)) }
}

/** Indexed çizimde silinen rengin pikselleri kalanların en yakınını alır. */
export function removePaletteColors(sprite: Sprite, removed: readonly number[]): Sprite {
  const { palette, transparentIndex } = sprite
  const isRemoved = (index: number): boolean => removed.includes(index) && index !== transparentIndex
  const kept = indexes(palette).filter((index) => !isRemoved(index))
  // Saydamdan başka en az bir renk kalmalı.
  if (kept.length === palette.length || kept.length < 2) return sprite
  const next = kept.map((index) => palette[index])
  const nextTransparent = kept.indexOf(transparentIndex)
  const targets = indexes(palette).map((index) =>
    isRemoved(index) ? nearestPaletteIndex(palette[index], next, nextTransparent) : kept.indexOf(index),
  )
  const mapped = sprite.colorMode === 'indexed' ? mapColors(sprite, 'indexed', (pixel) => targets[pixel] ?? nextTransparent) : sprite
  return { ...mapped, palette: next, transparentIndex: nextTransparent }
}

/** Rengi, silinmeden önceki sıraya göre target'ın önüne taşır. */
export function movePaletteColor(sprite: Sprite, from: number, target: number): Sprite {
  if (target === from || target === from + 1) return sprite
  const order = indexes(sprite.palette).toSpliced(from, 1)
  return reorder(sprite, order.toSpliced(target > from ? target - 1 : target, 0, from))
}

export const PALETTE_SORTS = ['hue', 'lightness', 'saturation', 'reverse'] as const
export type PaletteSort = (typeof PALETTE_SORTS)[number]

const lightness = (color: number): number => 0.2126 * red(color) + 0.7152 * green(color) + 0.0722 * blue(color)

/** Saydam renk yerinde kalır. */
export function sortPalette(sprite: Sprite, by: PaletteSort): Sprite {
  const { palette, transparentIndex } = sprite
  const rest = indexes(palette).filter((index) => index !== transparentIndex)
  const keys = palette.map((color): number[] => {
    const { h, s } = rgbToHsv(color)
    // Griler tonlarına göre dağılmasın, başta toplansın.
    if (by === 'hue') return [s < 0.08 ? -1 : Math.floor(h / 20), lightness(color)]
    if (by === 'saturation') return [s, lightness(color)]
    return [lightness(color)]
  })
  const sorted = by === 'reverse'
    ? rest.toReversed()
    : rest.toSorted((a, b) => keys[a].reduce((order, key, i) => order || key - keys[b][i], 0))
  return reorder(sprite, sorted.toSpliced(transparentIndex, 0, transparentIndex))
}

/** İki sıra arasındaki renkleri, uçlardakiler arasında düzgün geçişe çevirir. */
export function rampPalette(sprite: Sprite, from: number, to: number): Sprite {
  const { palette, transparentIndex } = sprite
  if (to - from < 2) return sprite
  return {
    ...sprite,
    palette: palette.map((color, index) =>
      index <= from || index >= to || index === transparentIndex
        ? color
        : mixColors(palette[from], palette[to], (index - from) / (to - from)),
    ),
  }
}

/** Paletin tamamını değiştirir. Indexed çizimin pikselleri yeni paletteki en yakın renge geçer. */
export function replacePalette(sprite: Sprite, colors: readonly number[]): Sprite {
  const palette: Palette = [0, ...new Set(colors.filter((color) => alpha(color) > 0))].slice(0, MAX_PALETTE_SIZE)
  if (palette.length < 2) return sprite
  const next = { ...sprite, palette, transparentIndex: 0 }
  if (sprite.colorMode !== 'indexed') return next
  const targets = sprite.palette.map((color, index) =>
    index === sprite.transparentIndex ? 0 : nearestPaletteIndex(color | 0xff000000, palette, 0),
  )
  return { ...mapColors(sprite, 'indexed', (pixel) => targets[pixel] ?? 0), palette, transparentIndex: 0 }
}

/** Çizimde kullanılan renklerden en çok size renklik palet. */
export function paletteFromSprite(sprite: Sprite, size: number): Palette {
  const histogram: Histogram = new Map()
  for (const frame of sprite.frames) countColors(renderColors(sprite, frame.id), histogram)
  return quantize(histogram, size)
}

// --- Renk modu ---

export function convertColorMode(sprite: Sprite, mode: ColorMode, dither: Dither = 'none'): Sprite {
  if (mode === sprite.colorMode) return sprite
  const toRgba = pixelToRgba(sprite)
  const { palette } = sprite
  const read = (pixel: number, isBackground: boolean): number =>
    isBackground ? ((sprite.colorMode === 'indexed' ? (palette[pixel] ?? 0) : toRgba(pixel)) | 0xff000000) >>> 0 : toRgba(pixel)

  if (mode !== 'indexed') {
    const encode = pixelEncoder({ ...sprite, colorMode: mode })
    return { ...mapColors(sprite, mode, (pixel, _x, _y, isBackground) => encode(read(pixel, isBackground))), colorMode: mode }
  }

  const { transparentIndex } = sprite
  const encode = pixelEncoder({ ...sprite, colorMode: mode })
  // Paletli modda yarı saydamlık yoktur.
  const solid = (color: number): number => (alpha(color) < 128 ? 0 : (color | 0xff000000) >>> 0)
  if (dither === 'none') {
    return { ...mapColors(sprite, mode, (pixel, _x, _y, isBackground) => encode(solid(read(pixel, isBackground)))), colorMode: mode }
  }
  if (dither === 'diffusion') {
    const convert = (image: PixelImage, isBackground: boolean): PixelImage =>
      diffuse(image, (pixel) => solid(read(pixel, isBackground)), encode, palette, transparentIndex)
    const mapped = mapCels(sprite, (image, _cel, layer) =>
      layer.type === 'tilemap' ? {} : { image: convert(image, layer.background) })
    return {
      ...mapped, colorMode: mode, tilesets: sprite.tilesets.map((tileset) => ({ ...tileset, image: convert(tileset.image, false) })),
    }
  }
  const pairOf = pairFinder(palette, transparentIndex)
  return {
    ...mapColors(sprite, mode, (pixel, x, y, isBackground) => {
      const color = solid(read(pixel, isBackground))
      if (color === 0) return transparentIndex
      const [first, second, amount] = pairOf(color)
      return amount > threshold(dither, x, y) ? second : first
    }),
    colorMode: mode,
  }
}

/** Rengi en iyi karıştıran iki palet sırası ve ikincisinin oranı. */
function pairFinder(palette: Palette, transparentIndex: number): (color: number) => readonly [number, number, number] {
  const known = new Map<number, readonly [number, number, number]>()
  return (color) => {
    const cached = known.get(color)
    if (cached) return cached
    const first = nearestPaletteIndex(color, palette, transparentIndex)
    const channels = [red, green, blue]
    const a = channels.map((channel) => channel(palette[first] ?? 0))
    const target = channels.map((channel) => channel(color))
    let best: readonly [number, number, number] = [first, first, 0]
    let bestError = target.reduce((sum, value, i) => sum + (value - a[i]) ** 2, 0)
    palette.forEach((entry, index) => {
      if (index === first || index === transparentIndex) return
      const b = channels.map((channel) => channel(entry))
      const length = b.reduce((sum, value, i) => sum + (value - a[i]) ** 2, 0)
      if (length === 0) return
      const amount = Math.min(0.5, Math.max(0, target.reduce((sum, value, i) => sum + (value - a[i]) * (b[i] - a[i]), 0) / length))
      // Birbirine uzak renkleri karıştırmak benekli görünür; uzaklık da hesaba katılır.
      const error = target.reduce((sum, value, i) => sum + (value - a[i] - (b[i] - a[i]) * amount) ** 2, 0) + length * amount * 0.1
      if (error < bestError) {
        best = [first, index, amount]
        bestError = error
      }
    })
    known.set(color, best)
    return best
  }
}

/** Floyd–Steinberg: her pikselde kalan renk farkı komşulara dağıtılır. */
function diffuse(
  image: PixelImage,
  read: (pixel: number) => number,
  encode: (color: number) => number,
  palette: Palette,
  transparentIndex: number,
): PixelImage {
  const { width, height } = image
  const clamp = (value: number): number => Math.min(255, Math.max(0, Math.round(value)))
  let current = new Float32Array((width + 2) * 3)
  let next = new Float32Array((width + 2) * 3)
  return PixelImage.blank(width, height, 'indexed', transparentIndex).edit((draft) => {
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const color = read(image.getPixel(x, y))
        if (color === 0) continue
        const at = (x + 1) * 3
        const wanted = [red(color), green(color), blue(color)].map((value, i) => clamp(value + current[at + i]))
        const index = encode(rgba(wanted[0], wanted[1], wanted[2]))
        draft.setPixel(x, y, index)
        const got = palette[index] ?? 0
        ;[red(got), green(got), blue(got)].forEach((value, i) => {
          const error = wanted[i] - value
          current[at + 3 + i] += (error * 7) / 16
          next[at - 3 + i] += (error * 3) / 16
          next[at + i] += (error * 5) / 16
          next[at + 3 + i] += error / 16
        })
      }
      ;[current, next] = [next, current.fill(0)]
    }
  })
}

// --- Renk değiştirme ve döngü ---

export function replaceColor(sprite: Sprite, from: number, to: number, tolerance: number, isTarget?: ColorTarget): Sprite {
  const toRgba = pixelToRgba(sprite)
  const pixel = pixelEncoder(sprite)(to)
  const known = new Map<number, boolean>()
  const matches = (value: number): boolean => {
    let result = known.get(value)
    if (result === undefined) known.set(value, (result = isSimilar(toRgba(value), from, tolerance)))
    return result
  }
  const { selection } = sprite
  const before = sprite
  const after = mapColors(sprite, sprite.colorMode, (value, x, y) =>
    (!selection || selection.has(x, y)) && matches(value) ? pixel : value, isTarget ?? (selection ? () => true : undefined))
  const isSame = after.tilesets.every(({ image }, i) => image === before.tilesets[i].image) &&
    [...after.images].every(([id, image]) => before.images.get(id) === image)
  return isSame ? before : after
}

/** Kareyi, colors içindeki renkler her adımda bir sıra kayacak biçimde çoğaltır. Bir turda colors kadar kare olur. */
export function cycleColors(
  sprite: Sprite, frame: number, colors: readonly number[], direction: 1 | -1, duration: number,
): Sprite {
  const source = sprite.frames[frame]
  const toRgba = pixelToRgba(sprite)
  const encode = pixelEncoder(sprite)
  const places = new Map(colors.map((color, index) => [color, index]))
  const pixels = colors.map(encode)
  let result: Sprite = { ...sprite, frames: sprite.frames.with(frame, { ...source, duration }) }
  for (let step = 1; step < colors.length; step++) {
    const added = addFrame(result, duration, frame + step)
    result = added.sprite
    for (const layer of celLayers(sprite.layers)) {
      const cel = getCel(sprite, layer.id, source.id)
      if (!cel) continue
      const image = getImage(sprite, cel.imageId)
      const shifted = layer.type === 'tilemap' ? image : mapImage(image, sprite.colorMode, (pixel) => {
        const place = places.get(toRgba(pixel))
        return place === undefined ? pixel : pixels[(place + step * direction + colors.length * step) % colors.length]
      })
      // Döngüdeki renkleri kullanmayan katmanlar kopyalanmaz, bağlanır.
      if (shifted === image) result = linkCel(result, layer.id, source.id, added.frameId)
      else {
        const { imageId: _, ...rest } = cel
        result = putCel(result, layer.id, added.frameId, { ...rest, image: shifted })
      }
    }
  }
  return result
}

