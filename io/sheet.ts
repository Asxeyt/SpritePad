import { intersect, type Rect } from '../core/geometry'
import { packBoxes, nextPowerOfTwo, type Packing, type Size } from '../core/packing'
import { renderLayers } from '../core/render'
import { sliceAt } from '../core/slices'
import { celLayers, isReference, spriteBounds, type Layer, type Slice, type Sprite, type Tag } from '../core/sprite'
import { toHex } from '../core/hsv'
import { enlarge, type Picture } from './pictures'

export const SHEET_LAYOUTS = ['packed', 'rows', 'columns', 'horizontal', 'vertical'] as const
export type SheetLayout = (typeof SHEET_LAYOUTS)[number]
export const SHEET_SPLITS = ['none', 'layers', 'slices'] as const
export type SheetSplit = (typeof SHEET_SPLITS)[number]
export const DATA_FORMATS = ['hash', 'array', 'none'] as const
export type DataFormat = (typeof DATA_FORMATS)[number]

export interface SheetOptions {
  readonly layout: SheetLayout
  /** 'rows' ve 'columns' düzeninde bir sıradaki kare sayısı */
  readonly perLine: number
  readonly split: SheetSplit
  /** Karelerin çevresindeki boşluk atılır; yeri veri dosyasına yazılır. */
  readonly trim: boolean
  /** Aynı görünen kareler resimde bir kez yer alır. */
  readonly merge: boolean
  readonly skipEmpty: boolean
  readonly powerOfTwo: boolean
  /** Resmin kenarındaki ve kareler arasındaki boşluk, piksel */
  readonly border: number
  readonly gap: number
  /** Kenar pikselleri bir piksel dışa taşar; oyun motorunda karelerin kenarında çizgi görünmesini önler. */
  readonly extrude: boolean
  readonly scale: number
}

/** Son kullanılan ayarlar; bir sonraki dışa aktarmada hazır gelir. */
export interface SheetSettings extends SheetOptions {
  readonly data: DataFormat
  /** Karelerin veri dosyasındaki adı; {name}, {layer}, {slice}, {tag}, {frame} ve {tagframe} yer tutucudur. */
  readonly pattern: string
}

export const DEFAULT_SHEET: SheetSettings = {
  layout: 'packed', perLine: 8, split: 'none', trim: false, merge: true, skipEmpty: false, powerOfTwo: false, border: 0, gap: 0,
  extrude: false, scale: 1, data: 'hash', pattern: '{name}-{layer}-{slice}-{frame}',
}

export interface SheetSource {
  readonly sprite: Sprite
  readonly name: string
  /** İki uç dahil; verilmezse bütün kareler. */
  readonly from?: number
  readonly to?: number
}

/** Resimde yer alacak tek bir kare. */
interface Item {
  readonly name: string
  readonly picture: Picture
}

export interface SheetFrame {
  readonly name: string
  /** Resimdeki yeri */
  readonly frame: Rect
  /** Kırpılmamış karenin içindeki yeri */
  readonly source: Rect
  readonly sourceSize: Size
  readonly duration: number
}

export interface Sheet {
  readonly picture: Picture
  readonly frames: readonly SheetFrame[]
  readonly tags: readonly Tag[]
  readonly slices: readonly Slice[]
  readonly layers: readonly Layer[]
}

/** Kalıptaki {…} yerlerini doldurur; boş kalanların tiresi de gider. */
export function frameName(pattern: string, values: Record<string, string>): string {
  return pattern
    .replace(/\{(\w+)\}/g, (whole, key: string) => values[key] ?? whole)
    .replace(/([-_ ])[-_ ]+/g, '$1').replace(/^[-_ ]+|[-_ ]+$/g, '') || values.frame
}

function collectItems(sources: readonly SheetSource[], { split, scale }: SheetOptions, pattern: string): { items: Item[]; frames: number[] } {
  const items: Item[] = []
  const frames: number[] = []
  for (const { sprite, name, from = 0, to = sprite.frames.length - 1 } of sources) {
    const add = (index: number, layers: readonly Layer[], area: Rect, extra: Record<string, string>): void => {
      const tag = sprite.tags.find((item) => item.from <= index && index <= item.to)
      const values = {
        name, layer: '', slice: '', frame: String(index - from), tag: tag?.name ?? '', tagframe: tag ? String(index - tag.from) : '', ...extra,
      }
      const { id, duration } = sprite.frames[index]
      const colors = renderLayers(sprite, layers, id, area)
      items.push({ name: frameName(pattern, values), picture: enlarge({ width: area.width, height: area.height, colors, duration }, scale) })
      frames.push(index)
    }
    const indexes = Array.from({ length: to - from + 1 }, (_, i) => from + i)
    const drawn = sprite.layers.filter((layer) => !isReference(layer))
    if (split === 'layers') {
      for (const layer of celLayers(drawn, true)) for (const index of indexes) add(index, [layer], spriteBounds(sprite), { layer: layer.name })
    } else if (split === 'slices') {
      for (const slice of sprite.slices) {
        for (const index of indexes) {
          const area = sliceAt(slice, index)?.bounds
          if (area) add(index, drawn, area, { slice: slice.name })
        }
      }
    } else for (const index of indexes) add(index, drawn, spriteBounds(sprite), {})
  }
  return { items, frames }
}

function contentOf({ width, height, colors }: Picture): Rect | null {
  let [left, top, right, bottom] = [width, height, -1, -1]
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (colors[y * width + x] === 0) continue
      left = Math.min(left, x)
      right = Math.max(right, x)
      top = Math.min(top, y)
      bottom = y
    }
  }
  return right < 0 ? null : { x: left, y: top, width: right - left + 1, height: bottom - top + 1 }
}

/** Kareleri tek resimde toplar. Sığdıracak kare yoksa null. */
export function buildSheet(sources: readonly SheetSource[], options: SheetOptions, pattern: string): Sheet | null {
  const { layout, perLine, trim, merge, skipEmpty, powerOfTwo, border, gap, extrude } = options
  const { items, frames } = collectItems(sources, options, pattern)
  const kept = items.flatMap((item, index) => {
    const content = contentOf(item.picture)
    if (!content && skipEmpty) return []
    const { width, height } = item.picture
    const area = trim ? (content ?? { x: 0, y: 0, width: 1, height: 1 }) : { x: 0, y: 0, width, height }
    return [{ ...item, area, index: frames[index] }]
  })
  if (kept.length === 0) return null

  // Aynı görünen kareler aynı kutuyu paylaşır.
  const boxes: { picture: Picture; area: Rect }[] = []
  const known = new Map<string, number>()
  const boxOf = kept.map(({ picture, area }) => {
    if (merge) {
      const key = `${area.width}×${pixelsOf(picture, area).join()}`
      const existing = known.get(key)
      if (existing !== undefined) return existing
      known.set(key, boxes.length)
    }
    return boxes.push({ picture, area }) - 1
  })

  const edge = extrude ? 1 : 0
  // Aradaki boşluk her kutunun sağına ve altına eklenir, sonra dış kenardan düşülür.
  const sizes = boxes.map(({ area }) => ({ width: area.width + edge * 2 + gap, height: area.height + edge * 2 + gap }))
  const { width: packedWidth, height: packedHeight, places } = arrange(sizes, layout, perLine, powerOfTwo && border === 0 && gap === 0)
  const grow = powerOfTwo ? nextPowerOfTwo : (value: number) => value
  const width = grow(packedWidth - gap + border * 2)
  const height = grow(packedHeight - gap + border * 2)

  const colors = new Uint32Array(width * height)
  boxes.forEach(({ picture, area }, index) => {
    const place = places[index]
    for (let y = -edge; y < area.height + edge; y++) {
      const sourceY = area.y + Math.min(area.height - 1, Math.max(0, y))
      const row = (border + place.y + edge + y) * width + border + place.x + edge
      for (let x = -edge; x < area.width + edge; x++) {
        colors[row + x] = picture.colors[sourceY * picture.width + area.x + Math.min(area.width - 1, Math.max(0, x))]
      }
    }
  })

  const [first] = sources
  const isWhole = sources.length === 1
  return {
    picture: { width, height, colors, duration: 0 },
    frames: kept.map(({ name, picture, area }, index) => {
      const place = places[boxOf[index]]
      return {
        name, duration: picture.duration, source: area, sourceSize: { width: picture.width, height: picture.height },
        frame: { x: border + place.x + edge, y: border + place.y + edge, width: area.width, height: area.height },
      }
    }),
    // Etiketler, karelerin veri dosyasındaki sırasını göstermeli; kareler bölündüyse sprite'ınkini gösterir.
    tags: !isWhole ? [] : first.sprite.tags.flatMap((tag) => {
      const inside = kept.map(({ index }, at) => ({ index, at: options.split === 'none' ? at : index })).filter(({ index }) => index >= tag.from && index <= tag.to)
      return inside.length === 0 ? [] : [{ ...tag, from: inside[0].at, to: inside.at(-1)!.at }]
    }),
    slices: isWhole ? first.sprite.slices : [],
    layers: isWhole ? first.sprite.layers : [],
  }
}

function pixelsOf({ width, colors }: Picture, area: Rect): number[] {
  const pixels: number[] = []
  for (let y = area.y; y < area.y + area.height; y++) pixels.push(...colors.subarray(y * width + area.x, y * width + area.x + area.width))
  return pixels
}

function arrange(sizes: readonly Size[], layout: SheetLayout, perLine: number, powerOfTwo: boolean): Packing {
  if (layout === 'packed') return packBoxes(sizes, powerOfTwo)
  const count = layout === 'horizontal' || layout === 'vertical' ? sizes.length : Math.min(perLine, sizes.length)
  const width = Math.max(...sizes.map((size) => size.width))
  const height = Math.max(...sizes.map((size) => size.height))
  const isRow = layout === 'rows' || layout === 'horizontal'
  const lines = Math.ceil(sizes.length / count)
  const places = sizes.map((_, i) => {
    const [at, line] = [i % count, Math.floor(i / count)]
    return isRow ? { x: at * width, y: line * height } : { x: line * width, y: at * height }
  })
  return { width: width * (isRow ? count : lines), height: height * (isRow ? lines : count), places }
}

// --- Veri dosyası ---

const size = ({ width, height }: Size) => ({ w: width, h: height })
const rect = ({ x, y, width, height }: Rect) => ({ x, y, w: width, h: height })
const DIRECTIONS = { forward: 'forward', reverse: 'reverse', pingpong: 'pingpong', pingpongReverse: 'pingpong_reverse' }
const userData = ({ color, note }: { color?: number; note?: string }) =>
  ({ ...(color !== undefined && { color: toHex(color).padEnd(9, 'f') }), ...(note && { data: note }) })

/** Oyun motorlarının tanıdığı yaygın JSON düzeni; kareler adlarıyla (hash) veya sırayla (array). */
export function sheetData(sheet: Sheet, format: Exclude<DataFormat, 'none'>, image: string, app: string, version: string, scale: number): string {
  const entries = sheet.frames.map(({ name, frame, source, sourceSize, duration }) => [name, {
    frame: rect(frame), rotated: false,
    trimmed: source.width !== sourceSize.width || source.height !== sourceSize.height,
    spriteSourceSize: rect(source), sourceSize: size(sourceSize), duration,
  }] as const)
  const layers = (items: readonly Layer[], group?: string): object[] => items.flatMap((layer) => [
    {
      name: layer.name, ...(group !== undefined && { group }), ...(layer.type !== 'group' && { opacity: layer.opacity, blendMode: layer.blendMode }),
      ...userData(layer),
    },
    ...(layer.type === 'group' ? layers(layer.children, layer.name) : []),
  ])
  const scaled = (area: Rect) => rect({ x: area.x * scale, y: area.y * scale, width: area.width * scale, height: area.height * scale })
  const data = {
    frames: format === 'hash'
      ? Object.fromEntries(uniqueNames(entries))
      : entries.map(([filename, entry]) => ({ filename, ...entry })),
    meta: {
      app, version, image, format: 'RGBA8888', size: size(sheet.picture), scale: '1',
      frameTags: sheet.tags.map(({ name, from, to, direction, repeat, ...rest }) =>
        ({ name, from, to, direction: DIRECTIONS[direction], ...(repeat > 0 && { repeat: String(repeat) }), ...userData(rest) })),
      layers: layers(sheet.layers),
      slices: sheet.slices.map(({ name, keys, ...rest }) => ({
        name, ...userData(rest),
        keys: keys.map(({ frame, bounds, center, pivot }) => ({
          frame, bounds: scaled(bounds), ...(center && { center: scaled(center) }), ...(pivot && { pivot: { x: pivot.x * scale, y: pivot.y * scale } }),
        })),
      })),
    },
  }
  return JSON.stringify(data, null, 1)
}

/** Aynı adlı kareler birbirini ezmesin diye sonrakilere sayı eklenir. */
function uniqueNames<T>(entries: readonly (readonly [string, T])[]): [string, T][] {
  const used = new Set<string>()
  return entries.map(([name, value]) => {
    let unique = name
    for (let i = 2; used.has(unique); i++) unique = `${name}-${i}`
    used.add(unique)
    return [unique, value]
  })
}

// --- Sheet'i karelere bölme ---

export interface SheetGrid {
  readonly width: number
  readonly height: number
  /** İlk karenin yeri */
  readonly x: number
  readonly y: number
  /** Kareler arasındaki boşluk */
  readonly gapX: number
  readonly gapY: number
  readonly order: 'rows' | 'columns'
  readonly skipEmpty: boolean
}

/** Sheet'e tam sığan hücreler, kare sırasıyla. */
export function gridCells(sheet: Size, { width, height, x, y, gapX, gapY, order }: Omit<SheetGrid, 'skipEmpty'>): Rect[] {
  const columns = Math.max(0, Math.floor((sheet.width - x + gapX) / (width + gapX)))
  const rows = Math.max(0, Math.floor((sheet.height - y + gapY) / (height + gapY)))
  return Array.from({ length: columns * rows }, (_, i) => {
    const [column, row] = order === 'rows' ? [i % columns, Math.floor(i / columns)] : [Math.floor(i / rows), i % rows]
    return { x: x + column * (width + gapX), y: y + row * (height + gapY), width, height }
  }).filter((cell) => {
    const inside = intersect(cell, { x: 0, y: 0, ...sheet })
    return inside.width === width && inside.height === height
  })
}
