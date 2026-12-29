import { brushPixels, type Brush } from './brush'
import { alpha, blendNormal } from './color'
import { eraserPaint, inkPaint, scaleAlpha, type Paint } from './ink'
import type { Point } from './geometry'
import type { ImageDraft } from './image'
import { painter, pixelEncoder, pixelToRgba } from './pixel-color'
import { emptyPixel, getCel, getImage, type Sprite } from './sprite'
import type { DrawOptions, DrawTarget } from './tools'

/** Çizilen her noktanın nerelere yansıyacağı. */
export interface PlaceOptions {
  /** Sağ ve sol birbirinin aynası olur. */
  readonly symmetryX?: boolean
  /** Üst ve alt birbirinin aynası olur. */
  readonly symmetryY?: boolean
  /** Eksenlerin kesiştiği nokta; verilmezse sprite'ın ortası. */
  readonly symmetryCenter?: Point | null
  /** Bir kenardan taşan çizim karşı kenardan sürer. */
  readonly tiledX?: boolean
  readonly tiledY?: boolean
}

const wrap = (value: number, size: number): number => ((value % size) + size) % size

/** Noktanın kendisi ve simetrideki eşleri. */
export function mirrors({ width, height }: Pick<Sprite, 'width' | 'height'>, options: PlaceOptions): ((point: Point) => Point)[] {
  const center = options.symmetryCenter ?? { x: width / 2, y: height / 2 }
  const flipX = (x: number): number => center.x * 2 - 1 - x
  const flipY = (y: number): number => center.y * 2 - 1 - y
  return [
    (point) => point,
    ...(options.symmetryX ? [({ x, y }: Point) => ({ x: flipX(x), y })] : []),
    ...(options.symmetryY ? [({ x, y }: Point) => ({ x, y: flipY(y) })] : []),
    ...(options.symmetryX && options.symmetryY ? [({ x, y }: Point) => ({ x: flipX(x), y: flipY(y) })] : []),
  ]
}

/** Döşeme açıksa noktayı sprite'ın içine sarar; dışarıda kalıyorsa null. */
export function wrapPoint({ width, height }: Pick<Sprite, 'width' | 'height'>, { tiledX, tiledY }: PlaceOptions, { x, y }: Point): Point | null {
  const px = tiledX ? wrap(x, width) : x
  const py = tiledY ? wrap(y, height) : y
  return px >= 0 && py >= 0 && px < width && py < height ? { x: px, y: py } : null
}

export type Visit = (point: Point, draw: (x: number, y: number) => void) => void

/** Noktanın boyanabilecek bütün yerlerini dolaşır; seçimin dışını atlar. */
export function createPlacer(sprite: Sprite, options: PlaceOptions): Visit {
  const all = mirrors(sprite, options)
  return (point, draw) => {
    for (const mirror of all) {
      const at = wrapPoint(sprite, options, mirror(point))
      if (at && (!sprite.selection || sprite.selection.has(at.x, at.y))) draw(at.x, at.y)
    }
  }
}

/** Katmanın hareket başlamadan önceki pikselleri; sprite koordinatlarıyla. */
export function celReader({ sprite, layerId, frameId }: DrawTarget): (x: number, y: number) => number {
  const cel = getCel(sprite, layerId, frameId)
  const empty = emptyPixel(sprite)
  if (!cel) return () => empty
  const image = getImage(sprite, cel.imageId)
  return (x, y) => image.pixelOr(x - cel.x, y - cel.y, empty)
}

/** Boyanan pikseller ve hangi kuvvette (1-255) boyandıkları. */
export type Painted = Map<number, number>
/** Fırçayı noktaya basar. pressure 0-1 arasıdır. */
export type Stamp = (draft: ImageDraft, painted: Painted, x: number, y: number, pressure?: number) => void

/** Kuvveti verilen boyayı üretir ve saklar. */
function paintLevels(target: DrawTarget, options: DrawOptions): (level: number) => Paint {
  const levels = new Map<number, Paint>()
  return (level) => {
    let paint = levels.get(level)
    if (!paint) levels.set(level, (paint = inkPaint(target.sprite, options, scaleAlpha(options.color, level / 255))))
    return paint
  }
}

/** Her piksele hareket boyunca en fazla bir kez boya sürer; daha kuvvetli basılırsa yeniden boyar. */
export function createStamp(target: DrawTarget, options: DrawOptions, kind: 'ink' | 'erase' | Paint = 'ink', brush: Brush = options.brush): Stamp {
  const { sprite } = target
  const place = createPlacer(sprite, options)
  const original = celReader(target)
  const levels = kind === 'ink' ? paintLevels(target, options) : null
  const fixed = kind === 'erase' ? eraserPaint(target, options.eraseColor) : typeof kind === 'function' ? kind : null
  const own = new Map<number, Paint>()
  const ownPaint = (color: number): Paint => {
    let paint = own.get(color)
    if (!paint) own.set(color, (paint = options.raw ? () => color : painter(color, sprite)))
    return paint
  }
  const pressure = options.pressure ?? 'off'
  const bySize = pressure === 'size' || pressure === 'both'
  const byOpacity = levels !== null && (pressure === 'opacity' || pressure === 'both')

  return (draft, painted, x, y, force = 1) => {
    const size = bySize ? Math.max(1, Math.round(brush.size * force)) : brush.size
    const level = byOpacity ? Math.max(1, Math.round(force * 255)) : 255
    for (const pixel of brushPixels(size === brush.size ? brush : { ...brush, size })) {
      const { color } = pixel
      place({ x: x + pixel.x, y: y + pixel.y }, (px, py) => {
        const index = py * sprite.width + px
        const before = painted.get(index) ?? 0
        // Renkli fırçada sonraki damga öncekinin üstüne gelir.
        const hasOwnColor = color !== undefined && kind === 'ink'
        if (before >= level && !hasOwnColor) return
        painted.set(index, level)
        const paint = hasOwnColor ? ownPaint(color) : (fixed ?? levels!(level))
        draft.setPixel(px, py, paint(before > 0 && !hasOwnColor ? original(px, py) : draft.getPixel(px, py)))
      })
    }
  }
}

/** Kenarları yumuşak çizgi ve şekiller için: her pikselin ne kadar kapandığını (0-1) alır. */
export function createSoftPaint(target: DrawTarget, options: DrawOptions) {
  const { sprite } = target
  const place = createPlacer(sprite, options)
  const levels = paintLevels(target, options)
  const toRgba = pixelToRgba(sprite)
  const encode = pixelEncoder(sprite)
  const isBlended = sprite.colorMode === 'indexed' && (options.ink ?? 'simple') === 'simple'

  return (draft: ImageDraft, coverage: ReadonlyMap<string, number>): void => {
    const strongest = new Map<number, number>()
    for (const [key, amount] of coverage) {
      const [x, y] = key.split(',').map(Number)
      place({ x, y }, (px, py) => {
        const index = py * sprite.width + px
        strongest.set(index, Math.max(strongest.get(index) ?? 0, amount))
      })
    }
    for (const [index, amount] of strongest) {
      const level = Math.round(amount * 255)
      if (level === 0) continue
      const x = index % sprite.width
      const y = Math.floor(index / sprite.width)
      const current = draft.getPixel(x, y)
      const under = toRgba(current)
      if (sprite.colorMode !== 'indexed') draft.setPixel(x, y, levels(level)(current))
      // Paletli modda ara renk, alttaki renkle karışımın paletteki en yakınıdır.
      else if (isBlended && alpha(under) > 0) draft.setPixel(x, y, encode(blendNormal(under, options.color, level)))
      else if (level >= 128) draft.setPixel(x, y, levels(255)(current))
    }
  }
}
