import { PixelImage, type ColorMode } from './image'

/** Karo hücresi: alt 29 bit karo numarası, üst 3 bit çevirme. 0 numaralı karo her zaman boştur. */
export const TILE_ID_MASK = 0x1fffffff
export const TILE_FLIP_X = 0x80000000
export const TILE_FLIP_Y = 0x40000000
/** Önce x ve y yer değiştirir, sonra yatay ve dikey çevirme uygulanır. */
export const TILE_FLIP_DIAGONAL = 0x20000000

export const tileId = (cell: number): number => cell & TILE_ID_MASK
export const tileFlags = (cell: number): number => (cell & ~TILE_ID_MASK) >>> 0

export interface Tileset {
  readonly id: number
  readonly name: string
  readonly tileWidth: number
  readonly tileHeight: number
  /** Karolar alt alta dizilidir. */
  readonly image: PixelImage
  readonly baseIndex: number
}

export const tileCount = ({ image, tileHeight }: Tileset): number => image.height / tileHeight

export function createTileset(
  id: number,
  name: string,
  tileWidth: number,
  tileHeight: number,
  mode: ColorMode,
  empty: number,
): Tileset {
  return { id, name, tileWidth, tileHeight, image: PixelImage.blank(tileWidth, tileHeight, mode, empty), baseIndex: 1 }
}

/** Hücredeki karonun (x, y) pikseli; çevirmeler uygulanmış hâliyle. */
export function tilePixel(tileset: Tileset, cell: number, x: number, y: number, empty: number): number {
  const id = tileId(cell)
  if (id === 0 || id >= tileCount(tileset)) return empty
  const source = tileSource(tileset, cell, x, y)
  return source ? tileset.image.getPixel(source.x, id * tileset.tileHeight + source.y) : empty
}

/** Hücrenin (x, y) noktasında karonun hangi pikseli görünür? Kare olmayan karo dönünce bazı yerler boş kalır. */
export function tileSource(
  { tileWidth, tileHeight }: Pick<Tileset, 'tileWidth' | 'tileHeight'>, cell: number, x: number, y: number,
): { x: number; y: number } | null {
  let sourceX = (cell & TILE_FLIP_X) !== 0 ? tileWidth - 1 - x : x
  let sourceY = (cell & TILE_FLIP_Y) !== 0 ? tileHeight - 1 - y : y
  if ((cell & TILE_FLIP_DIAGONAL) !== 0) [sourceX, sourceY] = [sourceY, sourceX]
  return sourceX >= tileWidth || sourceY >= tileHeight ? null : { x: sourceX, y: sourceY }
}

/** Karoları tileset'in sonuna ekler. */
export function appendTiles(tileset: Tileset, tiles: readonly PixelImage[]): Tileset {
  const { image, tileWidth, tileHeight } = tileset
  const count = tileCount(tileset)
  return {
    ...tileset,
    image: PixelImage.from(tileWidth, image.height + tiles.length * tileHeight, image.mode, (x, y) =>
      y < image.height ? image.getPixel(x, y) : tiles[Math.floor(y / tileHeight) - count].getPixel(x, y % tileHeight)),
  }
}

const contents = new WeakMap<PixelImage, ReadonlyMap<string, number>>()

/** Karoların içerikten numaraya sözlüğü. Aynı içerik birden çok karodaysa ilki geçerlidir. */
export function tileContents(tileset: Tileset): ReadonlyMap<string, number> {
  const { image, tileWidth, tileHeight } = tileset
  let known = contents.get(image) as Map<string, number> | undefined
  if (known) return known
  known = new Map()
  for (let id = 1; id < tileCount(tileset); id++) {
    const pixels: number[] = []
    for (let y = 0; y < tileHeight; y++) {
      for (let x = 0; x < tileWidth; x++) pixels.push(image.getPixel(x, id * tileHeight + y))
    }
    const key = pixels.join()
    if (!known.has(key)) known.set(key, id)
  }
  contents.set(image, known)
  return known
}
