import { unzlibSync, zlibSync } from 'fflate'
import { BLEND_MODES } from '../core/blend'
import { alpha, blue, green, red, rgba } from '../core/color'
import type { Rect } from '../core/geometry'
import { PixelImage, type ColorMode, type ImageMode } from '../core/image'
import {
  createSprite, dropOrphans, emptyPixel, getCel, getImage, MAX_SPRITE_SIZE, newGroupLayer, newImageLayer,
  isReference, newTilemapLayer, putCel, TAG_DIRECTIONS, type CelLayer, type FrameId, type Layer, type Slice, type SliceKey,
  type Sprite, type Tag, type UserData,
} from '../core/sprite'
import {
  TILE_FLIP_DIAGONAL, TILE_FLIP_X, TILE_FLIP_Y, TILE_ID_MASK, type Tileset,
} from '../core/tileset'
import { UserError } from '../i18n/user-error'
import { Reader, Writer } from './binary'

/*
 * .aseprite biçimi, Aseprite'ın herkese açık belgesine göre yazıldı:
 * https://github.com/aseprite/aseprite/blob/main/docs/ase-file-specs.md
 */

const FILE_MAGIC = 0xa5e0
const FRAME_MAGIC = 0xf1fa
const CHUNK = {
  oldPalette256: 0x0004, oldPalette64: 0x0011, layer: 0x2004, cel: 0x2005, colorProfile: 0x2007, tags: 0x2018,
  celExtra: 0x2006, palette: 0x2019, userData: 0x2020, slice: 0x2022, tileset: 0x2023,
}
const DEPTHS: Record<number, ColorMode> = { 32: 'rgb', 16: 'grayscale', 8: 'indexed' }
const LAYER_FLAG = { visible: 1, editable: 2, background: 8, collapsed: 32, reference: 64 }
const CEL = { raw: 0, linked: 1, compressed: 2, tilemap: 3 }

const bytesPerPixel = (mode: ImageMode): number => ({ rgb: 4, tilemap: 4, grayscale: 2, indexed: 1 })[mode]

export const isAseprite = (bytes: Uint8Array): boolean =>
  bytes.length >= 128 && (bytes[4] | (bytes[5] << 8)) === FILE_MAGIC

// --- Okuma ---

interface LayerEntry {
  layer: Layer
  level: number
}

export function decodeAseprite(bytes: Uint8Array): Sprite {
  if (!isAseprite(bytes)) throw new UserError('error.notAseprite')
  const reader = new Reader(bytes)
  reader.position = 6
  const frameCount = reader.u16()
  const width = reader.u16()
  const height = reader.u16()
  const colorMode = DEPTHS[reader.u16()]
  const flags = reader.u32()
  const speed = reader.u16()
  reader.skip(8)
  const transparentIndex = reader.u8()
  reader.position = 34
  const ratio = { width: reader.u8(), height: reader.u8() }
  if (!colorMode || frameCount === 0) throw new UserError('error.damaged')
  if (width < 1 || height < 1 || width > MAX_SPRITE_SIZE || height > MAX_SPRITE_SIZE) {
    throw new UserError('error.tooLarge', { width, height, max: MAX_SPRITE_SIZE })
  }

  const base = createSprite({ width, height, colorMode }, '')
  let sprite: Sprite = {
    ...base,
    transparentIndex,
    pixelRatio: ratio.width && ratio.height ? ratio : base.pixelRatio,
    layers: [],
    frames: Array.from({ length: frameCount }, (_, id) => ({ id, duration: speed || 100 })),
    nextId: frameCount,
  }
  const newId = (): number => {
    sprite = { ...sprite, nextId: sprite.nextId + 1 }
    return sprite.nextId - 1
  }

  const entries: LayerEntry[] = []
  const tags: Tag[] = []
  const slices: Slice[] = []
  const cels: { index: number; frame: number; read: (layer: CelLayer) => void; data: UserData; bounds?: Rect }[] = []
  let palette: number[] | null = null
  let hasNewPalette = false
  /** Sıradaki kullanıcı verisinin ait olduğu nesneler, sırayla. */
  let owners: ((data: UserData) => void)[] = []

  const readFrame = (frame: number): void => {
    const start = reader.position
    const size = reader.u32()
    if (reader.u16() !== FRAME_MAGIC) throw new UserError('error.damaged')
    const oldCount = reader.u16()
    const duration = reader.u16()
    reader.skip(2)
    const chunkCount = reader.u32() || oldCount
    if (duration > 0) {
      sprite = { ...sprite, frames: sprite.frames.map((item, i) => (i === frame ? { ...item, duration } : item)) }
    }
    for (let i = 0; i < chunkCount; i++) {
      const chunkStart = reader.position
      const chunkSize = reader.u32()
      const type = reader.u16()
      if (chunkSize < 6) throw new UserError('error.damaged')
      const end = chunkStart + chunkSize
      readChunk(type, new Reader(reader.take(chunkSize - 6)), frame)
      reader.position = end
    }
    reader.position = Math.max(reader.position, start + size)
  }

  const readChunk = (type: number, chunk: Reader, frame: number): void => {
    switch (type) {
      case CHUNK.oldPalette256:
      case CHUNK.oldPalette64:
        if (!hasNewPalette) palette = readOldPalette(chunk, palette ?? [], type === CHUNK.oldPalette64)
        return
      case CHUNK.palette:
        palette = readPalette(chunk, hasNewPalette ? (palette ?? []) : [])
        hasNewPalette = true
        return
      case CHUNK.layer: {
        const entry = readLayer(chunk, newId(), flags)
        entries.push(entry)
        owners = [(data) => (entry.layer = { ...entry.layer, ...data })]
        return
      }
      case CHUNK.tileset: {
        const tileset = readTileset(chunk, colorMode, emptyPixel(sprite))
        sprite = { ...sprite, tilesets: [...sprite.tilesets, tileset], nextId: Math.max(sprite.nextId, tileset.id + 1) }
        // Tileset ve karolarının kullanıcı verisi katmanlara karışmasın.
        owners = []
        return
      }
      case CHUNK.cel: {
        const item = readCel(chunk, frame)
        cels.push(item)
        owners = [(data) => (item.data = data)]
        return
      }
      case CHUNK.celExtra: {
        const item = cels.at(-1)
        const fixed = (): number => chunk.i32() / 65536
        if (item && (chunk.u32() & 1) !== 0) {
          const [x, y, w, h] = [fixed(), fixed(), fixed(), fixed()].map(Math.round)
          if (w > 0 && h > 0) item.bounds = { x, y, width: w, height: h }
        }
        return
      }
      case CHUNK.tags:
        tags.push(...readTags(chunk, frameCount, newId))
        owners = tags.map((_, index) => (data) => (tags[index] = { ...tags[index], ...data }))
        return
      case CHUNK.slice: {
        const index = slices.push(readSlice(chunk, newId())) - 1
        owners = [(data) => (slices[index] = { ...slices[index], ...data })]
        return
      }
      case CHUNK.userData: {
        const data = readUserData(chunk)
        owners.shift()?.(data)
        return
      }
    }
  }

  const readCel = (chunk: Reader, frame: number): (typeof cels)[number] => {
    const index = chunk.u16()
    const x = chunk.i16()
    const y = chunk.i16()
    const opacity = chunk.u8()
    const type = chunk.u16()
    const zIndex = chunk.i16()
    chunk.skip(5)
    const item: (typeof cels)[number] = { index, frame, data: {}, read: () => {} }
    if (type === CEL.linked) {
      const source = chunk.u16()
      item.read = (layer) => {
        const linked = getCel(sprite, layer.id, source)
        if (linked) sprite = putCel(sprite, layer.id, frame, { ...linked, zIndex })
      }
      return item
    }
    const w = chunk.u16()
    const h = chunk.u16()
    if (w === 0 || h === 0) return item
    let convert = (value: number): number => value
    if (type === CEL.tilemap) {
      if (chunk.u16() !== 32) throw new UserError('error.damaged')
      const [idMask, flipX, flipY, diagonal] = [chunk.u32(), chunk.u32(), chunk.u32(), chunk.u32()]
      chunk.skip(10)
      const flag = (value: number, mask: number, ours: number): number => ((value & mask) !== 0 ? ours : 0)
      convert = (value) => {
        const id = value & idMask & TILE_ID_MASK
        if (id === 0 || value === 0xffffffff) return 0
        return (id | flag(value, flipX, TILE_FLIP_X) | flag(value, flipY, TILE_FLIP_Y) |
          flag(value, diagonal, TILE_FLIP_DIAGONAL)) >>> 0
      }
    }
    const mode: ImageMode = type === CEL.tilemap ? 'tilemap' : colorMode
    const size = w * h * bytesPerPixel(mode)
    const data = type === CEL.raw ? chunk.take(size) : inflate(chunk.take(chunk.remaining), size)
    const image = readPixels(data, w, h, mode, convert)
    item.read = (layer) => {
      if ((layer.type === 'tilemap') !== (mode === 'tilemap')) throw new UserError('error.damaged')
      const { bounds } = item
      const placed = bounds && isReference(layer)
        ? { x: bounds.x, y: bounds.y, size: { width: bounds.width, height: bounds.height } }
        : { x, y }
      sprite = putCel(sprite, layer.id, frame, { image, ...placed, opacity, zIndex, ...item.data })
    }
    return item
  }

  reader.position = 128
  for (let frame = 0; frame < frameCount; frame++) readFrame(frame)

  sprite = { ...sprite, layers: buildTree(entries), tags, slices, ...(palette ? { palette } : {}) }
  // Katmanlar ilk karede tanımlanır ama cel'ler onlardan önce de gelebilir; bu yüzden en sonda yerleştirilir.
  for (const { index, read } of cels) {
    const layer = entries[index]?.layer
    if (layer && layer.type !== 'group') read(layer)
  }
  if (!entries.some(({ layer }) => layer.type !== 'group')) {
    sprite = { ...sprite, layers: [...sprite.layers, newImageLayer(newId(), 'Layer 1')] }
  }
  return dropOrphans(sprite)
}

function inflate(data: Uint8Array, size: number): Uint8Array {
  try {
    const bytes = unzlibSync(data, { out: new Uint8Array(size) })
    if (bytes.length === size) return bytes
  } catch (error) {
    throw new UserError('error.damaged', {}, { cause: error })
  }
  throw new UserError('error.damaged')
}

function readPixels(
  data: Uint8Array,
  width: number,
  height: number,
  mode: ImageMode,
  convert: (value: number) => number = (value) => value,
): PixelImage {
  const size = bytesPerPixel(mode)
  return PixelImage.from(width, height, mode, (x, y) => {
    const at = (y * width + x) * size
    let value = 0
    for (let i = 0; i < size; i++) value |= data[at + i] << (8 * i)
    return convert(value >>> 0)
  })
}

function readOldPalette(chunk: Reader, current: number[], is6Bit: boolean): number[] {
  const palette = [...current]
  let index = 0
  const packets = chunk.u16()
  for (let i = 0; i < packets; i++) {
    index += chunk.u8()
    const count = chunk.u8() || 256
    for (let j = 0; j < count; j++) {
      const [r, g, b] = [chunk.u8(), chunk.u8(), chunk.u8()].map((v) => (is6Bit ? Math.round((v * 255) / 63) : v))
      palette[index++] = rgba(r, g, b)
    }
  }
  return Array.from(palette, (color) => color ?? rgba(0, 0, 0))
}

function readPalette(chunk: Reader, current: number[]): number[] {
  const size = chunk.u32()
  const first = chunk.u32()
  const last = chunk.u32()
  chunk.skip(8)
  if (size > 65536) throw new UserError('error.damaged')
  const palette = Array.from({ length: size }, (_, index) => current[index] ?? rgba(0, 0, 0))
  for (let index = first; index <= last; index++) {
    const hasName = chunk.u16() & 1
    const color = rgba(chunk.u8(), chunk.u8(), chunk.u8(), chunk.u8())
    if (index < size) palette[index] = color
    if (hasName) chunk.string()
  }
  return palette
}

function readLayer(chunk: Reader, id: number, fileFlags: number): LayerEntry {
  const flags = chunk.u16()
  const type = chunk.u16()
  const level = chunk.u16()
  chunk.skip(4)
  const blend = chunk.u16()
  const opacity = chunk.u8()
  chunk.skip(3)
  const name = chunk.string()
  const has = (flag: number): boolean => (flags & flag) !== 0
  const hasOpacity = (fileFlags & (type === 1 ? 2 : 1)) !== 0
  const common = {
    visible: has(LAYER_FLAG.visible),
    locked: !has(LAYER_FLAG.editable),
    opacity: hasOpacity ? opacity : 255,
    blendMode: (type !== 1 || hasOpacity ? BLEND_MODES[blend] : undefined) ?? 'normal',
  }
  let layer: Layer
  if (type === 1) layer = { ...newGroupLayer(id, name), ...common, collapsed: has(LAYER_FLAG.collapsed) }
  else if (type === 2) layer = { ...newTilemapLayer(id, name, chunk.u32()), ...common }
  else {
    layer = {
      ...newImageLayer(id, name), ...common,
      background: has(LAYER_FLAG.background), reference: has(LAYER_FLAG.reference),
    }
  }
  return { layer, level }
}

/** Dosyada düz sıralı duran katmanlardan ağacı kurar: iç katmanlar gruplarından hemen sonra gelir. */
function buildTree(entries: LayerEntry[]): Layer[] {
  let at = 0
  const build = (level: number): Layer[] => {
    const layers: Layer[] = []
    while (at < entries.length && entries[at].level >= level) {
      const { layer } = entries[at++]
      const children = build(level + 1)
      if (layer.type === 'group') layers.push({ ...layer, children })
      else layers.push(layer, ...children)
    }
    return layers
  }
  return build(0)
}

function readTileset(chunk: Reader, mode: ColorMode, empty: number): Tileset {
  const id = chunk.u32()
  const flags = chunk.u32()
  const count = chunk.u32()
  const tileWidth = chunk.u16()
  const tileHeight = chunk.u16()
  const baseIndex = chunk.i16()
  chunk.skip(14)
  const name = chunk.string()
  if (flags & 1) chunk.skip(8)
  if (tileWidth === 0 || tileHeight === 0 || count > 0xfffff) throw new UserError('error.damaged')
  const height = Math.max(1, count) * tileHeight
  const image =
    flags & 2
      ? readPixels(inflate(chunk.take(chunk.u32()), tileWidth * height * bytesPerPixel(mode)), tileWidth, height, mode)
      : PixelImage.blank(tileWidth, height, mode, empty)
  return { id, name, tileWidth, tileHeight, image, baseIndex }
}

function readTags(chunk: Reader, frameCount: number, newId: () => number): Tag[] {
  const count = chunk.u16()
  chunk.skip(8)
  return Array.from({ length: count }, () => {
    const from = Math.min(chunk.u16(), frameCount - 1)
    const to = Math.min(Math.max(chunk.u16(), from), frameCount - 1)
    const direction = TAG_DIRECTIONS[chunk.u8()] ?? 'forward'
    const repeat = chunk.u16()
    chunk.skip(6)
    const color = rgba(chunk.u8(), chunk.u8(), chunk.u8())
    chunk.skip(1)
    const name = chunk.string()
    return { id: newId(), name, from, to, direction, repeat, ...(color !== rgba(0, 0, 0) && { color }) }
  })
}

function readSlice(chunk: Reader, id: number): Slice {
  const count = chunk.u32()
  const flags = chunk.u32()
  chunk.skip(4)
  const name = chunk.string()
  const rect = () => ({ x: chunk.i32(), y: chunk.i32(), width: chunk.u32(), height: chunk.u32() })
  const keys: SliceKey[] = []
  for (let i = 0; i < count; i++) {
    keys.push({
      frame: chunk.u32(),
      bounds: rect(),
      ...(flags & 1 ? { center: rect() } : {}),
      ...(flags & 2 ? { pivot: { x: chunk.i32(), y: chunk.i32() } } : {}),
    })
  }
  return { id, name, keys }
}

function readUserData(chunk: Reader): UserData {
  const flags = chunk.u32()
  const note = flags & 1 ? chunk.string() : ''
  const color = flags & 2 ? rgba(chunk.u8(), chunk.u8(), chunk.u8(), chunk.u8()) : undefined
  return { ...(note ? { note } : {}), ...(color !== undefined && { color }) }
}

// --- Yazma ---

export function encodeAseprite(sprite: Sprite): Uint8Array<ArrayBuffer> {
  const file = new Writer()
  const depth = Number(Object.entries(DEPTHS).find(([, mode]) => mode === sprite.colorMode)![0])
  file
    .u32(0).u16(FILE_MAGIC, sprite.frames.length, sprite.width, sprite.height, depth)
    .u32(1 | 2).u16(100).u32(0, 0)
    .u8(sprite.colorMode === 'indexed' ? sprite.transparentIndex : 0).zeros(3)
    .u16(Math.min(sprite.palette.length, 256) % 256)
    .u8(sprite.pixelRatio.width, sprite.pixelRatio.height)
    .i16(0, 0).u16(16, 16).zeros(84)

  const layers = flattenTree(sprite.layers)
  /** Görüntünün ilk yazıldığı kare; sonrakiler ona bağlanır. */
  const written = new Map<string, number>()
  sprite.frames.forEach((frame, index) => {
    const chunks = index === 0 ? headerChunks(sprite, layers) : []
    layers.forEach(({ layer }, layerIndex) => {
      if (layer.type !== 'group') chunks.push(...celChunks(sprite, layer, layerIndex, frame.id, index, written))
    })
    const size = chunks.reduce((total, chunk) => total + chunk.length, 16)
    file.u32(size).u16(FRAME_MAGIC, Math.min(chunks.length, 0xffff), frame.duration).zeros(2).u32(chunks.length)
    for (const chunk of chunks) file.raw(chunk)
  })
  file.patchU32(0, file.length)
  return file.finish()
}

function makeChunk(type: number, write: (chunk: Writer) => void): Uint8Array {
  const chunk = new Writer().u32(0).u16(type)
  write(chunk)
  chunk.patchU32(0, chunk.length)
  return chunk.finish()
}

function userDataChunk({ note, color }: UserData, isRequired = false): Uint8Array[] {
  if (!note && color === undefined && !isRequired) return []
  return [
    makeChunk(CHUNK.userData, (chunk) => {
      chunk.u32((note ? 1 : 0) | (color === undefined ? 0 : 2))
      if (note) chunk.string(note)
      if (color !== undefined) chunk.u8(red(color), green(color), blue(color), alpha(color))
    }),
  ]
}

function flattenTree(layers: readonly Layer[], level = 0): LayerEntry[] {
  return layers.flatMap((layer) => [
    { layer, level }, ...(layer.type === 'group' ? flattenTree(layer.children, level + 1) : []),
  ])
}

function headerChunks(sprite: Sprite, layers: LayerEntry[]): Uint8Array[] {
  const { palette, tags, slices, tilesets } = sprite
  const chunks = [
    makeChunk(CHUNK.colorProfile, (chunk) => chunk.u16(1, 0).u32(0).zeros(8)),
    makeChunk(CHUNK.palette, (chunk) => {
      chunk.u32(palette.length, 0, palette.length - 1).zeros(8)
      for (const color of palette) chunk.u16(0).u8(red(color), green(color), blue(color), alpha(color))
    }),
  ]
  for (const { id, name, tileWidth, tileHeight, image, baseIndex } of tilesets) {
    chunks.push(makeChunk(CHUNK.tileset, (chunk) => {
      const pixels = zlibSync(writePixels(image))
      chunk.u32(id, 2 | 4, image.height / tileHeight).u16(tileWidth, tileHeight).i16(baseIndex).zeros(14)
        .string(name).u32(pixels.length).raw(pixels)
    }))
  }
  if (tags.length > 0) {
    chunks.push(makeChunk(CHUNK.tags, (chunk) => {
      chunk.u16(tags.length).zeros(8)
      for (const { from, to, direction, repeat, color = 0, name } of tags) {
        chunk.u16(from, to).u8(TAG_DIRECTIONS.indexOf(direction)).u16(repeat).zeros(6)
          .u8(red(color), green(color), blue(color), 0).string(name)
      }
    }))
    chunks.push(...tags.flatMap((tag) => userDataChunk(tag, true)))
  }
  for (const { layer, level } of layers) {
    chunks.push(makeChunk(CHUNK.layer, (chunk) => {
      const isImage = layer.type === 'image'
      const flags =
        (layer.visible ? LAYER_FLAG.visible : 0) |
        (layer.locked ? 0 : LAYER_FLAG.editable) |
        (isImage && layer.background ? LAYER_FLAG.background | 4 : 0) |
        (isImage && layer.reference ? LAYER_FLAG.reference : 0) |
        (layer.type === 'group' && layer.collapsed ? LAYER_FLAG.collapsed : 0)
      chunk.u16(flags, { image: 0, group: 1, tilemap: 2 }[layer.type], level, 0, 0, BLEND_MODES.indexOf(layer.blendMode))
        .u8(layer.opacity).zeros(3).string(layer.name)
      if (layer.type === 'tilemap') chunk.u32(layer.tilesetId)
    }))
    chunks.push(...userDataChunk(layer))
  }
  for (const slice of slices) {
    const hasCenter = slice.keys.some((key) => key.center)
    const hasPivot = slice.keys.some((key) => key.pivot)
    chunks.push(makeChunk(CHUNK.slice, (chunk) => {
      chunk.u32(slice.keys.length, (hasCenter ? 1 : 0) | (hasPivot ? 2 : 0), 0).string(slice.name)
      for (const { frame, bounds, center, pivot } of slice.keys) {
        chunk.u32(frame).i32(bounds.x, bounds.y).u32(bounds.width, bounds.height)
        const middle = center ?? { x: 0, y: 0, width: bounds.width, height: bounds.height }
        if (hasCenter) chunk.i32(middle.x, middle.y).u32(middle.width, middle.height)
        if (hasPivot) chunk.i32(pivot?.x ?? 0, pivot?.y ?? 0)
      }
    }))
    chunks.push(...userDataChunk(slice))
  }
  return chunks
}

function celChunks(
  sprite: Sprite,
  layer: CelLayer,
  layerIndex: number,
  frameId: FrameId,
  frameIndex: number,
  written: Map<string, number>,
): Uint8Array[] {
  const cel = getCel(sprite, layer.id, frameId)
  if (!cel) return []
  const source = getImage(sprite, cel.imageId)
  // Boş kenarlar yazılmaz; karo haritası ve arka plan olduğu gibi kalır.
  const isWhole = layer.type === 'tilemap' || layer.background || isReference(layer)
  const whole = { x: 0, y: 0, width: source.width, height: source.height }
  const content = isWhole ? whole : source.contentBounds(emptyPixel(sprite))
  if (!content) return []
  const key = `${layer.id}/${cel.imageId}`
  const link = written.get(key)
  if (link === undefined) written.set(key, frameIndex)

  const chunk = makeChunk(CHUNK.cel, (writer) => {
    const type = link !== undefined ? CEL.linked : layer.type === 'tilemap' ? CEL.tilemap : CEL.compressed
    writer.u16(layerIndex).i16(cel.x + content.x, cel.y + content.y).u8(cel.opacity).u16(type).i16(cel.zIndex).zeros(5)
    if (link !== undefined) {
      writer.u16(link)
      return
    }
    writer.u16(content.width, content.height)
    if (layer.type === 'tilemap') {
      writer.u16(32).u32(TILE_ID_MASK, TILE_FLIP_X, TILE_FLIP_Y, TILE_FLIP_DIAGONAL).zeros(10)
    }
    const image = content === whole
      ? source
      : PixelImage.from(content.width, content.height, source.mode, (x, y) => source.getPixel(x + content.x, y + content.y))
    writer.raw(zlibSync(writePixels(image)))
  })
  const { size } = cel
  const extra = size
    ? [makeChunk(CHUNK.celExtra, (writer) =>
        writer.u32(1).i32(...[cel.x, cel.y, size.width, size.height].map((value) => value * 65536)).zeros(16))]
    : []
  return [chunk, ...extra, ...(link === undefined ? userDataChunk(cel) : [])]
}

function writePixels(image: PixelImage): Uint8Array {
  const { width, height, mode } = image
  const size = bytesPerPixel(mode)
  const bytes = new Uint8Array(width * height * size)
  let at = 0
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let value = image.getPixel(x, y)
      for (let i = 0; i < size; i++, value >>>= 8) bytes[at++] = value & 0xff
    }
  }
  return bytes
}
