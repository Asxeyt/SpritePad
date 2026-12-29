import type { BrushImage } from './brush'
import { Floating, type FloatingPiece, type Placement, type RotationMethod } from './floating'
import { union, type Point, type Rect } from './geometry'
import { PixelImage } from './image'
import { Mask } from './mask'
import { celBounds, celPixelReader } from './render'
import type { QuarterTurns } from './resample'
import { rotateCell } from './sprite-ops'
import {
  celLayers, emptyPixel, findLayer, getCel, getImage, getTileset, newImageLayer, putCel, replaceLayer, spriteBounds, updateCel,
  type CelLayer, type FrameId, type LayerId, type Sprite, type TilemapLayer,
} from './sprite'
import { appendTiles, tileContents, tileCount, tileId, tilePixel, tileSource, TILE_FLIP_X, TILE_FLIP_Y, type Tileset } from './tileset'
import type { DrawOptions, DrawTarget, Gesture, Modifiers } from './tools'

/** Karo katmanında araçlar neyle çalışır: karoların pikselleriyle mi, karoların kendisiyle mi? */
export const TILEMAP_MODES = ['pixels', 'tiles'] as const
export type TilemapMode = (typeof TILEMAP_MODES)[number]

/**
 * Piksel çizilince karolara ne olur?
 * auto: gerekirse yeni karo açılır, aynı olanlar birleşir. manual: var olan karo değişir, haritadaki
 * bütün eşleri de. stack: var olan karolara dokunulmaz, her değişiklik yeni karodur.
 */
export const TILESET_MODES = ['auto', 'manual', 'stack'] as const
export type TilesetMode = (typeof TILESET_MODES)[number]

/**
 * Karo katmanını, araçların bildiği sıradan bir görüntü katmanı gibi gösterir. Böylece kalemden
 * kopyalamaya kadar her araç karolarda da çalışır; apply, sonucu karolara geri çevirir.
 */
export interface Lens {
  readonly mode: TilemapMode
  readonly target: DrawTarget
  /** Hücrelerin sprite üzerindeki yeri: (x, y) ilk hücrenin sol üstü, width ve height bir hücrenin boyu. */
  readonly grid: Rect
  toPoint(point: Point): Point
  apply(after: Sprite): Sprite
}

let cached: { key: readonly unknown[]; lens: Lens } | null = null

/** Etkin katman karo haritası değilse null. */
export function lensFor(target: DrawTarget, mode: TilemapMode, tilesetMode: TilesetMode): Lens | null {
  const layer = findLayer(target.sprite.layers, target.layerId)
  if (layer?.type !== 'tilemap') return null
  const key = [target.sprite, target.layerId, target.frameId, mode, tilesetMode]
  if (cached?.key.every((value, index) => value === key[index])) return cached.lens
  const lens = mode === 'tiles' ? tileLens(target, layer) : pixelLens(target, layer, tilesetMode)
  cached = { key, lens }
  return lens
}

/** Sprite'ı ve cel'i örten hücre haritası; hücreler cel'in ızgarasına oturur. */
export function coveringCells({ sprite, layerId, frameId }: DrawTarget, layer: TilemapLayer) {
  const { tileWidth, tileHeight } = getTileset(sprite, layer.tilesetId)
  const cel = getCel(sprite, layerId, frameId)
  const area = cel ? union(spriteBounds(sprite), celBounds(sprite, layer, cel)) : spriteBounds(sprite)
  const at = { x: cel?.x ?? 0, y: cel?.y ?? 0 }
  const x = at.x - Math.ceil((at.x - area.x) / tileWidth) * tileWidth
  const y = at.y - Math.ceil((at.y - area.y) / tileHeight) * tileHeight
  const columns = Math.ceil((area.x + area.width - x) / tileWidth)
  const rows = Math.ceil((area.y + area.height - y) / tileHeight)
  const image = cel && getImage(sprite, cel.imageId)
  const [dx, dy] = [(at.x - x) / tileWidth, (at.y - y) / tileHeight]
  const isCovered = image && dx === 0 && dy === 0 && image.width === columns && image.height === rows
  const cells = isCovered
    ? image
    : PixelImage.from(columns, rows, 'tilemap', (column, row) => image?.pixelOr(column - dx, row - dy, 0) ?? 0)
  return { grid: { x, y, width: tileWidth, height: tileHeight }, cells }
}

/** Yeni hücre haritasını katmana yazar; bağlı cel'ler bağlı kalır. */
function putCells(sprite: Sprite, { layerId, frameId }: DrawTarget, grid: Point, cells: PixelImage): Sprite {
  const cel = getCel(sprite, layerId, frameId)
  if (!cel) return putCel(sprite, layerId, frameId, { image: cells, x: grid.x, y: grid.y })
  const images = new Map(sprite.images).set(cel.imageId, cells)
  return updateCel({ ...sprite, images }, layerId, frameId, { x: grid.x, y: grid.y })
}

/** Katmanın yerine, yalnızca bu karede image içeriği olan bir görüntü katmanı koyar. */
function asImageLayer(sprite: Sprite, { layerId, frameId }: DrawTarget, image: PixelImage, at: Point): Sprite {
  const cels = new Map([...sprite.cels].filter(([key]) => !key.startsWith(`${layerId}/`)))
  const layers = replaceLayer(sprite.layers, layerId, ({ name }) => [newImageLayer(layerId, name)])
  return putCel({ ...sprite, layers, cels }, layerId, frameId, { image, x: at.x, y: at.y })
}

// --- Karolar ---

/** Hücre değeri araçlara opak bir renk gibi görünür; çevirme bilgisi renkte korunur. */
export const cellToColor = (cell: number): number =>
  tileId(cell) === 0 ? 0 : ((tileId(cell) & 0xffffff) | ((0x10 | (cell >>> 29)) << 24)) >>> 0
export const colorToCell = (color: number): number =>
  color === 0 ? 0 : ((color & 0xffffff) | (((color >>> 24) & 7) << 29)) >>> 0

function tileLens(target: DrawTarget, layer: TilemapLayer): Lens {
  const { sprite, layerId, frameId } = target
  const { grid, cells } = coveringCells(target, layer)
  const toPoint = ({ x, y }: Point): Point => ({ x: Math.floor((x - grid.x) / grid.width), y: Math.floor((y - grid.y) / grid.height) })
  const image = PixelImage.from(cells.width, cells.height, 'rgb', (x, y) => cellToColor(cells.getPixel(x, y)))
  const centerOf = (column: number, row: number): [number, number] => [
    Math.min(sprite.width - 1, grid.x + (column + 0.5) * grid.width), Math.min(sprite.height - 1, grid.y + (row + 0.5) * grid.height),
  ]
  const selection = sprite.selection && Mask.from({ x: 0, y: 0, width: cells.width, height: cells.height }, (column, row) => {
    const [x, y] = centerOf(column, row)
    return sprite.selection!.has(Math.max(0, Math.floor(x)), Math.max(0, Math.floor(y)))
  })
  const view = asImageLayer(
    { ...sprite, width: cells.width, height: cells.height, colorMode: 'rgb', layers: [layer], selection, tilesets: [], slices: [] },
    target, image, { x: 0, y: 0 },
  )
  return {
    mode: 'tiles',
    target: { sprite: view, layerId, frameId },
    grid,
    toPoint,
    apply(after) {
      let result = sprite
      const cel = getCel(after, layerId, frameId)
      const changed = cel && getImage(after, cel.imageId)
      if (changed && changed !== image) {
        result = putCells(sprite, target, grid, PixelImage.from(cells.width, cells.height, 'tilemap', (x, y) => colorToCell(changed.getPixel(x, y))))
      }
      if (after.selection === selection) return result
      const mask = after.selection
      return {
        ...result,
        selection: mask && Mask.from(spriteBounds(sprite), (x, y) => {
          const cell = toPoint({ x, y })
          return mask.has(cell.x, cell.y)
        }),
      }
    },
  }
}

/** Araç seçenekleri karolara uyarlanmış hâliyle. tile: çizilecek hücre. */
export function tileOptions(options: DrawOptions, { grid, target }: Lens, sprite: Sprite, tile: number, brush: BrushImage | null): DrawOptions {
  const center = options.symmetryCenter ?? { x: sprite.width / 2, y: sprite.height / 2 }
  const half = (value: number): number => Math.round(value * 2) / 2
  return {
    ...options,
    color: cellToColor(tile), raw: true, ink: 'simple', antialias: false, pressure: 'off', tolerance: 0,
    brush: options.brush.shape === 'custom'
      ? { ...options.brush, size: 1, image: brush, ownColors: true }
      : options.brush,
    symmetryCenter: options.symmetryX || options.symmetryY
      ? { x: half((center.x - grid.x) / grid.width), y: half((center.y - grid.y) / grid.height) }
      : { x: target.sprite.width / 2, y: target.sprite.height / 2 },
  }
}

// --- Pikseller ---

function pixelLens(target: DrawTarget, layer: TilemapLayer, mode: TilesetMode): Lens {
  const { sprite, layerId, frameId } = target
  const tileset = getTileset(sprite, layer.tilesetId)
  const { grid, cells } = coveringCells(target, layer)
  const { width: tw, height: th } = grid
  const empty = emptyPixel(sprite)
  const image = PixelImage.from(cells.width * tw, cells.height * th, sprite.colorMode, (x, y) =>
    tilePixel(tileset, cells.getPixel(Math.floor(x / tw), Math.floor(y / th)), x % tw, y % th, empty))
  return {
    mode: 'pixels',
    target: { sprite: asImageLayer(sprite, target, image, grid), layerId, frameId },
    grid,
    toPoint: (point) => point,
    apply(after) {
      const result = after.selection === sprite.selection ? sprite : { ...sprite, selection: after.selection }
      const cel = getCel(after, layerId, frameId)
      const drawn = cel && getImage(after, cel.imageId)
      const area = drawn?.changedBounds(image)
      if (!drawn || !area) return result
      const changed: Point[] = []
      for (let y = Math.floor(area.y / th); y * th < area.y + area.height; y++) {
        for (let x = Math.floor(area.x / tw); x * tw < area.x + area.width; x++) {
          if (someInTile(tw, th, (px, py) => drawn.getPixel(x * tw + px, y * th + py) !== image.getPixel(x * tw + px, y * th + py))) {
            changed.push({ x, y })
          }
        }
      }
      if (changed.length === 0) return result
      const next = mode === 'manual'
        ? { cells, tileset: paintTiles(tileset, cells, changed, image, drawn) }
        : arrangeTiles(sprite, tileset, cells, changed, drawn, empty, mode)
      const tilesets = sprite.tilesets.map((item) => (item === tileset ? next.tileset : item))
      const painted = next.tileset === tileset ? result : { ...result, tilesets }
      return next.cells === cells ? painted : putCells(painted, target, grid, next.cells)
    },
  }
}

function someInTile(width: number, height: number, test: (x: number, y: number) => boolean): boolean {
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) if (test(x, y)) return true
  }
  return false
}

/** Değişen pikselleri, hücrelerdeki karoların kendisine yazar. Boş hücrelere çizilmez. */
function paintTiles(tileset: Tileset, cells: PixelImage, changed: readonly Point[], before: PixelImage, after: PixelImage): Tileset {
  const { tileWidth, tileHeight } = tileset
  const image = tileset.image.edit((draft) => {
    for (const { x, y } of changed) {
      const cell = cells.getPixel(x, y)
      if (tileId(cell) === 0) continue
      someInTile(tileWidth, tileHeight, (px, py) => {
        const at = [x * tileWidth + px, y * tileHeight + py] as const
        const pixel = after.getPixel(...at)
        if (pixel === before.getPixel(...at)) return false
        const source = tileSource(tileset, cell, px, py)
        if (source) draft.setPixel(source.x, tileId(cell) * tileHeight + source.y, pixel)
        return false
      })
    }
  })
  return image === tileset.image ? tileset : { ...tileset, image }
}

/** Karonun haritalarda kaç hücrede kullanıldığı. Bağlı cel'ler bir kez sayılır. */
export function tileUsage(sprite: Sprite, tilesetId: number): Map<number, number> {
  const usage = new Map<number, number>()
  for (const image of tilemapImages(sprite, tilesetId)) {
    for (let y = 0; y < image.height; y++) {
      for (let x = 0; x < image.width; x++) {
        const id = tileId(image.getPixel(x, y))
        if (id !== 0) usage.set(id, (usage.get(id) ?? 0) + 1)
      }
    }
  }
  return usage
}

function tilemapImages(sprite: Sprite, tilesetId: number): Set<PixelImage> {
  const ids = new Set<number>()
  for (const layer of celLayers(sprite.layers)) {
    if (layer.type !== 'tilemap' || layer.tilesetId !== tilesetId) continue
    for (const { id } of sprite.frames) {
      const cel = getCel(sprite, layer.id, id)
      if (cel) ids.add(cel.imageId)
    }
  }
  return new Set([...ids].map((id) => getImage(sprite, id)))
}

/** Değişen hücrelere uygun karoyu bulur, yoksa açar. */
function arrangeTiles(
  sprite: Sprite, tileset: Tileset, cells: PixelImage, changed: readonly Point[], drawn: PixelImage, empty: number, mode: 'auto' | 'stack',
) {
  const { tileWidth, tileHeight } = tileset
  const known = new Map(tileContents(tileset))
  const usage = mode === 'auto' ? tileUsage(sprite, tileset.id) : new Map<number, number>()
  const count = tileCount(tileset)
  const added: PixelImage[] = []
  const replaced = new Map<number, PixelImage>()
  const next = cells.edit((draft) => {
    for (const { x, y } of changed) {
      const old = tileId(draft.getPixel(x, y))
      const content = PixelImage.from(tileWidth, tileHeight, drawn.mode, (px, py) => drawn.getPixel(x * tileWidth + px, y * tileHeight + py))
      const key = contentKey(content)
      let id = content.contentBounds(empty) === null ? 0 : known.get(key)
      if (id === undefined && old !== 0 && usage.get(old) === 1) {
        // Başka yerde kullanılmayan karo yerinde değişir; tileset gereksiz büyümez.
        id = old
        for (const [text, index] of known) if (index === old) known.delete(text)
        replaced.set(id, content)
      } else if (id === undefined) {
        id = count + added.length
        added.push(content)
      }
      if (id !== 0) known.set(key, id)
      usage.set(old, (usage.get(old) ?? 0) - 1)
      usage.set(id, (usage.get(id) ?? 0) + 1)
      draft.setPixel(x, y, id)
    }
  })
  let image = replaced.size === 0 ? tileset.image : tileset.image.edit((draft) => {
    for (const [id, content] of replaced) {
      someInTile(tileWidth, tileHeight, (x, y) => {
        draft.setPixel(x, id * tileHeight + y, content.getPixel(x, y))
        return false
      })
    }
  })
  if (added.length > 0) image = appendTiles({ ...tileset, image }, added).image
  return { cells: next, tileset: image === tileset.image ? tileset : { ...tileset, image } }
}

/** İçeriği aynı olan karoları bulmak için. */
export function contentKey(image: PixelImage): string {
  const pixels: number[] = []
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) pixels.push(image.getPixel(x, y))
  }
  return pixels.join()
}

// --- Hareketler ---

/** Aracı merceğin gösterdiği sprite üzerinde çalıştırır, sonucu asıl sprite'a çevirir. */
export function gestureThrough(lens: Lens, start: Point, begin: (target: DrawTarget, start: Point) => Gesture): Gesture {
  return new LensGesture(lens, start, begin(lens.target, lens.toPoint(start)))
}

class LensGesture implements Gesture {
  readonly release?: () => boolean
  readonly press?: (point: Point) => boolean
  readonly tick?: () => void
  #last: Point
  #result: { inner: Sprite; sprite: Sprite } | null = null

  constructor(readonly lens: Lens, start: Point, readonly inner: Gesture) {
    this.#last = start
    if (inner.release) this.release = () => inner.release!()
    if (inner.press) this.press = (point) => inner.press!(lens.toPoint(point))
    if (inner.tick) this.tick = () => inner.tick!()
  }

  get sprite(): Sprite {
    const inner = this.inner.sprite
    if (this.#result?.inner !== inner) this.#result = { inner, sprite: this.lens.apply(inner) }
    return this.#result.sprite
  }

  move(point: Point, modifiers: Modifiers): void {
    this.#last = point
    this.inner.move(this.lens.toPoint(point), modifiers)
  }

  shift(dx: number, dy: number): void {
    const next = { x: this.#last.x + dx, y: this.#last.y + dy }
    const [from, to] = [this.lens.toPoint(this.#last), this.lens.toPoint(next)]
    this.#last = next
    if (from.x !== to.x || from.y !== to.y) this.inner.shift(to.x - from.x, to.y - from.y)
  }
}

/** Karo katmanında yüzen parça. Karolarla çalışırken ızgaraya oturur ve çeyrek turlarla döner. */
export class LensFloating implements FloatingPiece {
  #inner: Floating
  #placement: Placement
  #sprite: Sprite | null = null

  constructor(readonly lens: Lens, readonly piece: Floating) {
    this.#inner = piece
    const { x, y, width, height, angle } = piece.placement
    const { grid } = lens
    this.#placement = lens.mode === 'pixels'
      ? piece.placement
      : { x: grid.x + x * grid.width, y: grid.y + y * grid.height, width: width * grid.width, height: height * grid.height, angle }
  }

  get label() {
    return this.piece.label
  }

  get isMoved(): boolean {
    return this.#inner.isMoved || this.piece.pixels !== this.#inner.pixels
  }

  get base(): Sprite {
    return this.lens.apply(this.piece.base)
  }

  get sprite(): Sprite {
    return (this.#sprite ??= this.lens.apply(this.#inner.sprite))
  }

  get method(): RotationMethod {
    return this.piece.method
  }

  set method(method: RotationMethod) {
    if (this.lens.mode === 'tiles') return
    this.piece.method = method
    this.#sprite = null
  }

  get placement(): Placement {
    return this.#placement
  }

  set placement(placement: Placement) {
    if (this.lens.mode === 'tiles') {
      const { grid } = this.lens
      const { pixels } = this.piece
      // Karolar yeniden boyutlandırılamaz.
      if (Math.abs(placement.width) !== pixels.width * grid.width || Math.abs(placement.height) !== pixels.height * grid.height) return
      const step = grid.width === grid.height ? 90 : 180
      const angle = (((Math.round(placement.angle / step) * step) % 360) + 360) % 360
      const at = { x: Math.round((placement.x - grid.x) / grid.width), y: Math.round((placement.y - grid.y) / grid.height) }
      const [flipX, flipY] = [placement.width < 0, placement.height < 0]
      this.#inner = this.#turned(flipX, flipY, (angle / 90) as 0 | QuarterTurns)
      this.#inner.placement = { ...at, width: placement.width / grid.width, height: placement.height / grid.height, angle }
      this.#placement = { ...placement, x: grid.x + at.x * grid.width, y: grid.y + at.y * grid.height, angle }
    } else {
      this.#inner.placement = placement
      this.#placement = placement
    }
    this.#sprite = null
  }

  /** Parça dönünce veya aynalanınca hücrelerdeki karolar da döner. */
  #turned(flipX: boolean, flipY: boolean, turns: 0 | QuarterTurns): Floating {
    const { original, base, layerId, frameId, pixels, mask, label, placement } = this.piece
    if (!flipX && !flipY && turns === 0) return new Floating(original, base, layerId, frameId, pixels, mask, placement, label)
    const turned = PixelImage.from(pixels.width, pixels.height, 'rgb', (x, y) =>
      cellToColor(turnCell(colorToCell(pixels.getPixel(x, y)), flipX, flipY, turns)))
    return new Floating(original, base, layerId, frameId, turned, mask, placement, label)
  }
}

/** Hücredeki karoyu önce aynalar, sonra saat yönünde döndürür. */
export function turnCell(cell: number, flipX: boolean, flipY: boolean, turns: 0 | QuarterTurns = 0): number {
  if (tileId(cell) === 0) return 0
  const flipped = (cell ^ (flipX ? TILE_FLIP_X : 0) ^ (flipY ? TILE_FLIP_Y : 0)) >>> 0
  return turns === 0 ? flipped : rotateCell(flipped, turns)
}

// --- Katman dönüşümleri ve tileset düzenleme ---

/** Bir tileset'i kullanan bütün hücreleri değiştirir. */
export function mapTiles(sprite: Sprite, tilesetId: number, change: (id: number) => number): Sprite {
  const images = new Map(sprite.images)
  const targets = tilemapImages(sprite, tilesetId)
  for (const [id, image] of images) {
    if (!targets.has(image)) continue
    images.set(id, image.edit((draft) => {
      for (let y = 0; y < image.height; y++) {
        for (let x = 0; x < image.width; x++) {
          const cell = image.getPixel(x, y)
          if (tileId(cell) === 0) continue
          const next = change(tileId(cell))
          draft.setPixel(x, y, next === 0 ? 0 : ((cell & 0xe0000000) | next) >>> 0)
        }
      }
    }))
  }
  return { ...sprite, images }
}

export const updateTileset = (sprite: Sprite, id: number, patch: Partial<Omit<Tileset, 'id'>>): Sprite => ({
  ...sprite, tilesets: sprite.tilesets.map((item) => (item.id === id ? { ...item, ...patch } : item)),
})

/** Karoları order'daki sıraya dizer; listede olmayanlar silinir, haritada yerleri boşalır. 0 numara hep başta kalır. */
export function reorderTiles(sprite: Sprite, tilesetId: number, order: readonly number[]): Sprite {
  const tileset = getTileset(sprite, tilesetId)
  const { tileWidth, tileHeight, image } = tileset
  const ids = [0, ...order.filter((id) => id !== 0)]
  const next = PixelImage.from(tileWidth, tileHeight * ids.length, image.mode, (x, y) =>
    image.getPixel(x, ids[Math.floor(y / tileHeight)] * tileHeight + (y % tileHeight)))
  const places = new Map(ids.map((id, index) => [id, index]))
  return updateTileset(mapTiles(sprite, tilesetId, (id) => places.get(id) ?? 0), tilesetId, { image: next })
}

export interface TileSlicing {
  readonly tileWidth: number
  readonly tileHeight: number
  /** Aynalanmış veya dönmüş hâlleri de aynı karo sayılsın mı? */
  readonly matchFlipped: boolean
}

/** Görüntüyü karolara böler; her karoyu bir kez saklar. */
export function collectTiles(tileset: Tileset, matchFlipped: boolean, empty: number) {
  const known = new Map(tileContents(tileset))
  const added: PixelImage[] = []
  const { tileWidth, tileHeight } = tileset
  const size = tileCount(tileset)
  const turns = tileWidth === tileHeight ? ([0, 1] as const) : ([0] as const)
  return {
    /** Bu içeriği gösteren hücre. */
    cellFor(content: PixelImage): number {
      if (content.contentBounds(empty) === null) return 0
      const key = contentKey(content)
      const existing = known.get(key)
      if (existing !== undefined) return existing
      const id = size + added.length
      added.push(content)
      known.set(key, id)
      if (matchFlipped) {
        const alone: Tileset = { ...tileset, image: PixelImage.from(tileWidth, tileHeight * 2, content.mode, (x, y) => (y < tileHeight ? empty : content.getPixel(x, y - tileHeight))) }
        for (const turn of turns) {
          for (const [flipX, flipY] of [[false, false], [true, false], [false, true], [true, true]]) {
            const cell = turnCell(1, flipX, flipY, turn)
            const text = contentKey(PixelImage.from(tileWidth, tileHeight, content.mode, (x, y) => tilePixel(alone, cell, x, y, empty)))
            if (!known.has(text)) known.set(text, (id | (cell & 0xe0000000)) >>> 0)
          }
        }
      }
      return id
    },
    finish: (): Tileset => (added.length === 0 ? tileset : appendTiles(tileset, added)),
  }
}

/** Görüntü katmanını karo haritasına çevirir. */
export function toTilemap(sprite: Sprite, layerId: LayerId, blank: Tileset, matchFlipped: boolean): Sprite {
  const layer = findLayer(sprite.layers, layerId)
  if (layer?.type !== 'image') return sprite
  const { tileWidth: tw, tileHeight: th } = blank
  const empty = emptyPixel(sprite)
  const collector = collectTiles(blank, matchFlipped, empty)
  const cels = new Map(sprite.cels)
  const images = new Map(sprite.images)
  const done = new Map<number, Rect>()
  for (const { id: frameId } of sprite.frames) {
    const cel = getCel(sprite, layerId, frameId)
    if (!cel) continue
    if (!done.has(cel.imageId)) {
      const bounds = celBounds(sprite, layer, cel)
      const read = celPixelReader(sprite, layer, cel)
      const x = Math.floor(bounds.x / tw)
      const y = Math.floor(bounds.y / th)
      const columns = Math.ceil((bounds.x + bounds.width) / tw) - x
      const rows = Math.ceil((bounds.y + bounds.height) / th) - y
      images.set(cel.imageId, PixelImage.from(columns, rows, 'tilemap', (column, row) =>
        collector.cellFor(PixelImage.from(tw, th, sprite.colorMode, (px, py) => {
          const at = { x: (x + column) * tw + px - bounds.x, y: (y + row) * th + py - bounds.y }
          return at.x >= 0 && at.y >= 0 && at.x < bounds.width && at.y < bounds.height ? read(at.x, at.y) : empty
        }))))
      done.set(cel.imageId, { x: x * tw, y: y * th, width: 0, height: 0 })
    }
    const { x, y } = done.get(cel.imageId)!
    cels.set(`${layerId}/${frameId}`, { ...cel, x, y })
  }
  const { background: _background, reference: _reference, ...rest } = layer
  return {
    ...sprite, cels, images, tilesets: [...sprite.tilesets, collector.finish()], nextId: Math.max(sprite.nextId, blank.id + 1),
    layers: replaceLayer(sprite.layers, layerId, () => [{ ...rest, type: 'tilemap', tilesetId: blank.id }]),
  }
}

/** Karo haritasını düz bir görüntü katmanına çevirir. */
export function fromTilemap(sprite: Sprite, layerId: LayerId): Sprite {
  const layer = findLayer(sprite.layers, layerId)
  if (layer?.type !== 'tilemap') return sprite
  const images = new Map(sprite.images)
  const seen = new Set<number>()
  const visit = (target: CelLayer, frameId: FrameId): void => {
    const cel = getCel(sprite, layerId, frameId)
    if (!cel || seen.has(cel.imageId)) return
    seen.add(cel.imageId)
    const { width, height } = celBounds(sprite, target, cel)
    images.set(cel.imageId, PixelImage.from(width, height, sprite.colorMode, celPixelReader(sprite, target, cel)))
  }
  for (const { id } of sprite.frames) visit(layer, id)
  const { tilesetId, ...rest } = layer
  const next: Sprite = {
    ...sprite, images,
    layers: replaceLayer(sprite.layers, layerId, () => [{ ...rest, type: 'image', background: false, reference: false }]),
  }
  return dropTileset(next, tilesetId)
}

/** Hiçbir katman kullanmıyorsa tileset'i atar. */
export function dropTileset(sprite: Sprite, id: number): Sprite {
  const isUsed = celLayers(sprite.layers).some((layer) => layer.type === 'tilemap' && layer.tilesetId === id)
  return isUsed ? sprite : { ...sprite, tilesets: sprite.tilesets.filter((item) => item.id !== id) }
}
