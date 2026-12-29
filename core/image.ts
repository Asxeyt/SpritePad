import type { Rect } from './geometry'

export type ColorMode = 'rgb' | 'grayscale' | 'indexed'
/** tilemap: her "piksel" bir karo numarası ve çevirme bilgisidir; bkz. tileset.ts */
export type ImageMode = ColorMode | 'tilemap'

type TileData = Uint32Array | Uint16Array | Uint8Array

export const TILE_SIZE = 64
const TILE_SHIFT = 6
const TILE_MASK = TILE_SIZE - 1
const TILE_AREA = TILE_SIZE * TILE_SIZE

function createTile(mode: ImageMode): TileData {
  switch (mode) {
    case 'rgb':
    case 'tilemap':
      return new Uint32Array(TILE_AREA)
    case 'grayscale':
      return new Uint16Array(TILE_AREA)
    case 'indexed':
      return new Uint8Array(TILE_AREA)
  }
}

const offsetInTile = (x: number, y: number): number =>
  ((y & TILE_MASK) << TILE_SHIFT) | (x & TILE_MASK)

/**
 * Değiştirilemeyen görüntü. Pikseller 64x64 karolarda durur; düzenleme yalnızca
 * dokunulan karoları kopyalar. Geçmiş bu sayede her adımda tüm görüntüyü saklamaz.
 *
 * Piksel değeri moda göre değişir: rgb = 0xAABBGGRR, grayscale = 0xAAVV, indexed = palet sırası.
 */
export class PixelImage {
  readonly #tiles: readonly TileData[]
  readonly #columns: number

  private constructor(
    readonly width: number,
    readonly height: number,
    readonly mode: ImageMode,
    tiles: readonly TileData[],
  ) {
    this.#tiles = tiles
    this.#columns = Math.ceil(width / TILE_SIZE)
  }

  static blank(width: number, height: number, mode: ImageMode, fill = 0): PixelImage {
    if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
      throw new RangeError(`Geçersiz görüntü boyutu: ${width}x${height}`)
    }
    const tile = createTile(mode)
    if (fill !== 0) tile.fill(fill)
    const count = Math.ceil(width / TILE_SIZE) * Math.ceil(height / TILE_SIZE)
    return new PixelImage(width, height, mode, new Array<TileData>(count).fill(tile))
  }

  /** Her pikseli işlevden gelen yeni bir görüntü. */
  static from(
    width: number,
    height: number,
    mode: ImageMode,
    pixelAt: (x: number, y: number) => number,
  ): PixelImage {
    return PixelImage.blank(width, height, mode).edit((draft) => {
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) draft.setPixel(x, y, pixelAt(x, y))
      }
    })
  }

  /** Görüntünün dışında fallback döner. */
  pixelOr(x: number, y: number, fallback: number): number {
    return this.contains(x, y) ? this.#tiles[this.#tileIndex(x, y)][offsetInTile(x, y)] : fallback
  }

  /** empty olmayan pikselleri çevreleyen en küçük alan; hepsi boşsa null. */
  contentBounds(empty: number): Rect | null {
    let [left, top, right, bottom] = [this.width, this.height, -1, -1]
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        if (this.#tiles[this.#tileIndex(x, y)][offsetInTile(x, y)] === empty) continue
        if (x < left) left = x
        if (x > right) right = x
        if (y < top) top = y
        bottom = y
      }
    }
    return right < 0 ? null : { x: left, y: top, width: right - left + 1, height: bottom - top + 1 }
  }

  contains(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.width && y < this.height
  }

  getPixel(x: number, y: number): number {
    if (!this.contains(x, y)) throw new RangeError(`Görüntü dışında piksel: ${x},${y}`)
    return this.#tiles[this.#tileIndex(x, y)][offsetInTile(x, y)]
  }

  /** Taslak üzerinde çizer ve yeni görüntüyü döndürür. Hiçbir piksel değişmediyse kendisini döndürür. */
  edit(draw: (draft: ImageDraft) => void): PixelImage {
    const tiles = this.#tiles.slice()
    const copied = new Set<number>()
    let open = true

    draw({
      width: this.width,
      height: this.height,
      getPixel: (x, y) => {
        if (!this.contains(x, y)) throw new RangeError(`Görüntü dışında piksel: ${x},${y}`)
        return tiles[this.#tileIndex(x, y)][offsetInTile(x, y)]
      },
      setPixel: (x, y, value) => {
        if (!open) throw new Error('Taslak kapandıktan sonra çizilemez')
        if (!this.contains(x, y)) return
        const index = this.#tileIndex(x, y)
        const offset = offsetInTile(x, y)
        if (tiles[index][offset] === value) return
        if (!copied.has(index)) {
          tiles[index] = tiles[index].slice()
          copied.add(index)
        }
        tiles[index][offset] = value
      },
    })

    open = false
    return copied.size === 0 ? this : new PixelImage(this.width, this.height, this.mode, tiles)
  }

  /**
   * Aynı boyuttaki iki görüntünün farklı olabileceği en küçük alan (karo hassasiyetinde).
   * Karolar paylaşıldığı için pikselleri tek tek karşılaştırmaya gerek kalmaz.
   */
  changedBounds(other: PixelImage): Rect | null {
    let [left, top, right, bottom] = [Infinity, Infinity, -1, -1]
    this.#tiles.forEach((tile, index) => {
      if (tile === other.#tiles[index]) return
      const column = index % this.#columns
      const row = Math.floor(index / this.#columns)
      left = Math.min(left, column)
      right = Math.max(right, column)
      top = Math.min(top, row)
      bottom = Math.max(bottom, row)
    })
    if (right < 0) return null
    const x = left * TILE_SIZE
    const y = top * TILE_SIZE
    return {
      x,
      y,
      width: Math.min(this.width, (right + 1) * TILE_SIZE) - x,
      height: Math.min(this.height, (bottom + 1) * TILE_SIZE) - y,
    }
  }

  #tileIndex(x: number, y: number): number {
    return (y >> TILE_SHIFT) * this.#columns + (x >> TILE_SHIFT)
  }
}

export interface ImageDraft {
  readonly width: number
  readonly height: number
  getPixel(x: number, y: number): number
  /** Görüntünün dışına düşen pikseller yok sayılır. */
  setPixel(x: number, y: number, value: number): void
}
