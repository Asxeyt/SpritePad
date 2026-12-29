import type { Brush, BrushImage } from './brush'
import { rgba } from './color'
import type { OrderedDither } from './dither'
import type { RotationMethod } from './floating'
import type { GradientType } from './gradient'
import type { Ink } from './ink'
import type { SelectionMode } from './mask'
import type { TilemapMode, TilesetMode } from './tilemap'
import type { PressureMode, ShadeMode } from './tools'

/** Araç çubuğundaki sırayla. */
export const TOOLS = [
  'marquee', 'ellipseMarquee', 'lasso', 'polygonLasso', 'magicWand', 'move',
  'pencil', 'eraser', 'eyedropper', 'bucket', 'gradient', 'replaceColor',
  'line', 'rectangle', 'filledRectangle', 'ellipse', 'filledEllipse',
  'curve', 'contour', 'polygon', 'spray', 'shade', 'blur', 'smudge', 'jumble',
  'slice', 'hand',
] as const
export type Tool = (typeof TOOLS)[number]

/** Seçili araç, renkler ve araç seçenekleri. Bütün belgelerde ortaktır. */
export interface EditorState {
  readonly tool: Tool
  /** RGBA; sol tuşla çizer. */
  readonly primary: number
  /** RGBA; varsayılan olarak sağ tuşla çizer. */
  readonly secondary: number
  readonly brush: Brush
  readonly pixelPerfect: boolean
  readonly tolerance: number
  readonly contiguous: boolean
  readonly selectionMode: SelectionMode
  readonly ink: Ink
  /** Shading Ink'in dolaşacağı renkler; RGBA, koyudan açığa. */
  readonly ramp: readonly number[]
  readonly gradientType: GradientType
  readonly gradientDither: 'none' | OrderedDither
  readonly antialias: boolean
  readonly symmetryX: boolean
  readonly symmetryY: boolean
  readonly tiledX: boolean
  readonly tiledY: boolean
  /** Kalem basıncının neyi değiştirdiği; farede etkisi yoktur. */
  readonly pressure: PressureMode
  readonly customBrush: BrushImage | null
  /** Custom fırça kendi renkleriyle mi çizsin? */
  readonly brushOwnColors: boolean
  readonly sprayRadius: number
  readonly sprayAmount: number
  readonly shadeMode: ShadeMode
  /** Gölgenin maviye, ışığın sarıya kayması, yüzde */
  readonly shadeShift: number
  /** Gölgelendir, Bulanıklaştır, Bulaştır ve Karıştır'ın kuvveti, yüzde */
  readonly strength: number
  readonly rotation: RotationMethod
  readonly tilemapMode: TilemapMode
  readonly tilesetMode: TilesetMode
}

/** Seçili fırça, çizilmeye hazır hâliyle. */
export const activeBrush = ({ brush, customBrush, brushOwnColors }: EditorState): Brush =>
  brush.shape === 'custom' ? { ...brush, image: customBrush, ownColors: brushOwnColors } : brush

export const DEFAULT_COLORS = { primary: rgba(0, 0, 0), secondary: rgba(255, 255, 255) }

export const DEFAULT_EDITOR: EditorState = {
  tool: 'pencil',
  ...DEFAULT_COLORS,
  brush: { size: 1, shape: 'circle' },
  pixelPerfect: false,
  tolerance: 0,
  contiguous: true,
  selectionMode: 'replace',
  ink: 'simple',
  ramp: [],
  gradientType: 'linear',
  gradientDither: 'none',
  antialias: false,
  symmetryX: false,
  symmetryY: false,
  tiledX: false,
  tiledY: false,
  pressure: 'off',
  customBrush: null,
  brushOwnColors: true,
  sprayRadius: 8,
  sprayAmount: 4,
  shadeMode: 'darken',
  shadeShift: 20,
  strength: 50,
  rotation: 'nearest',
  tilemapMode: 'pixels',
  tilesetMode: 'auto',
}
