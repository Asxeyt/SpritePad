import { commands } from '../commands'
import type { CommandId } from '../commands/registry'
import { isShortcut } from '../commands/shortcuts'
import { BRUSH_SHAPES, MAX_BRUSH_SIZE, type BrushImage } from '../core/brush'
import { DEFAULT_EDITOR, TOOLS, type EditorState } from '../core/editor'
import { ORDERED_DITHERS } from '../core/dither'
import { ROTATION_METHODS } from '../core/floating'
import { GRADIENT_TYPES } from '../core/gradient'
import { DEFAULT_HISTORY_LIMIT } from '../core/history'
import { parseHex } from '../core/hsv'
import { INKS } from '../core/ink'
import { SELECTION_MODES } from '../core/mask'
import { TILEMAP_MODES, TILESET_MODES } from '../core/tilemap'
import { PRESSURE_MODES, SHADE_MODES } from '../core/tools'
import { isLanguage, type Language } from '../i18n'
import { DEFAULT_JPG_QUALITY } from '../io/formats'
import { DATA_FORMATS, DEFAULT_SHEET, SHEET_LAYOUTS, SHEET_SPLITS, type SheetSettings } from '../io/sheet'
import { HARMONY_IDS, type Harmony } from '../core/harmony'
import { DEFAULT_CANVAS_KEYS, parseCanvasKeys, type CanvasKeys } from './canvas-keys'
import { DEFAULT_DOCK, dockAt, findPanel, parseDock, resizeLine, type Dock, type DockSide } from './dock'
import { DEFAULT_LAYOUT, LAYOUT_KEYS, type Layout, type UserWorkspace } from './layout'
import { THEME_IDS, type Theme } from './themes'

export const WHEEL_ACTIONS = ['auto', 'zoom', 'pan'] as const
export type WheelAction = (typeof WHEEL_ACTIONS)[number]

export const RIGHT_BUTTON_ACTIONS = ['secondary', 'eraser', 'eyedropper', 'pan'] as const
export type RightButtonAction = (typeof RIGHT_BUTTON_ACTIONS)[number]

export type ShortcutOverrides = { readonly [Id in CommandId]?: readonly string[] }

export interface UserPalette {
  readonly name: string
  /** RGBA */
  readonly colors: readonly number[]
}

export interface UserBrush extends BrushImage {
  readonly name: string
}

export interface Settings extends Layout {
  /** null: kullanıcı seçmedi, sistem dili kullanılır. */
  readonly language: Language | null
  readonly theme: Theme
  readonly historyLimit: number
  /** Çökmeye karşı yedek alma aralığı, saniye. */
  readonly recoveryInterval: number
  /** Yazı ve düğmelerin boyu, yüzde */
  readonly uiScale: number
  /** Yalnızca tuval kalsın diye bütün paneller geçici olarak gizli mi? */
  readonly hidePanels: boolean
  readonly workspaces: readonly UserWorkspace[]
  /** Kapatılmış olsa da önizleme her açılışta geri gelsin mi? */
  readonly previewAtStart: boolean

  readonly showPixelGrid: boolean
  /** Bu yakınlığın altında piksel ızgarası çizilmez. */
  readonly pixelGridMinZoom: number
  readonly pixelGridColor: string
  readonly pixelGridOpacity: number
  readonly showGrid: boolean
  readonly gridWidth: number
  readonly gridHeight: number
  readonly gridColor: string
  readonly gridOpacity: number
  readonly checkerSize: number
  readonly checkerLight: string
  readonly checkerDark: string

  readonly showOnionSkin: boolean
  /** Önceki ve sonraki kaç kare görünsün? */
  readonly onionBefore: number
  readonly onionAfter: number
  readonly onionOpacity: number
  /** Kareler renklendirilsin mi? */
  readonly onionTint: boolean
  readonly onionBeforeColor: string
  readonly onionAfterColor: string

  readonly loopPlayback: boolean
  /** Oynatma durunca başladığı kareye döner. */
  readonly rewindOnStop: boolean
  /** Yüzde */
  readonly playbackSpeed: number

  readonly showTileGrid: boolean
  readonly tileGridColor: string
  /** Yüzde */
  readonly tileGridOpacity: number
  /** Yeni karo haritalarında önerilen boyut, piksel */
  readonly defaultTileWidth: number
  readonly defaultTileHeight: number
  /** Tileset panelindeki karoların boyu, piksel */
  readonly tileThumbSize: number
  readonly userBrushes: readonly UserBrush[]
  /** Kalemin en hafif basışında boyut ve opaklığın yüzde kaçı kalır? */
  readonly pressureFloor: number
  /** Yeni sprite'ların paleti: hazır paletin kimliği veya 'user:ad' */
  readonly defaultPalette: string
  /** Paletteki bir renk karesinin boyu, piksel */
  readonly swatchSize: number
  /** Renk panelindeki koyu ve açık tonlar */
  readonly showShades: boolean
  readonly shadeCount: number
  /** Koyuların maviye, açıkların sarıya kayması, yüzde */
  readonly shadeHueShift: number
  readonly showHarmony: boolean
  readonly harmonyScheme: Harmony
  readonly userPalettes: readonly UserPalette[]

  /** Slice aracı seçili değilken de slice'lar görünsün mü? */
  readonly showSlices: boolean
  readonly jpgQuality: number
  /** Saydamlık tanımayan biçimlerde boş yerlerin rengi */
  readonly exportBackground: string
  readonly sheet: SheetSettings

  /** Betiğin en uzun çalışma süresi, saniye */
  readonly scriptTimeout: number
  /** Betik kimliği → kısayol; boş yazı, eklentinin önerdiği kısayolu kaldırır. */
  readonly scriptShortcuts: Readonly<Record<string, string>>
  readonly disabledExtensions: readonly string[]

  readonly wheel: WheelAction
  readonly rightButton: RightButtonAction
  readonly middleButton: RightButtonAction
  readonly brushPreview: boolean
  /** Tuş basılıyken yandaki tuvale geçen çizgi orada sürsün mü? */
  readonly strokeCrossesEditors: boolean

  /** Yalnızca kullanıcının değiştirdiği komutlar; diğerleri varsayılanı kullanır. */
  readonly shortcuts: ShortcutOverrides
  /** Basılı tutulan ve tuvale özel tuşlar */
  readonly canvasKeys: CanvasKeys
  /** Son kullanılan araç ve renkler; program yeniden açılınca geri gelir. */
  readonly editor: EditorState
}

export const DEFAULT_SETTINGS: Settings = {
  language: null,
  theme: 'dark',
  historyLimit: DEFAULT_HISTORY_LIMIT,
  recoveryInterval: 60,
  uiScale: 100,
  hidePanels: false,
  workspaces: [],
  previewAtStart: true,
  ...DEFAULT_LAYOUT,

  showPixelGrid: false,
  pixelGridMinZoom: 8,
  pixelGridColor: '#c8c8c8',
  pixelGridOpacity: 60,
  showGrid: false,
  gridWidth: 16,
  gridHeight: 16,
  gridColor: '#0064ff',
  gridOpacity: 75,
  checkerSize: 16,
  checkerLight: '#c0c0c0',
  checkerDark: '#808080',

  showOnionSkin: false,
  onionBefore: 1,
  onionAfter: 1,
  onionOpacity: 45,
  onionTint: true,
  onionBeforeColor: '#ff3b3b',
  onionAfterColor: '#2f7bff',

  loopPlayback: true,
  rewindOnStop: true,
  playbackSpeed: 100,

  showTileGrid: true,
  tileGridColor: '#ffb020',
  tileGridOpacity: 60,
  defaultTileWidth: 16,
  defaultTileHeight: 16,
  tileThumbSize: 40,
  userBrushes: [],
  pressureFloor: 10,
  defaultPalette: 'spritepad16',
  swatchSize: 24,
  showShades: false,
  shadeCount: 10,
  shadeHueShift: 0,
  showHarmony: false,
  harmonyScheme: 'complementary',
  userPalettes: [],

  showSlices: false,
  jpgQuality: DEFAULT_JPG_QUALITY,
  exportBackground: '#ffffff',
  sheet: DEFAULT_SHEET,

  scriptTimeout: 10,
  scriptShortcuts: {},
  disabledExtensions: [],

  wheel: 'auto',
  rightButton: 'secondary',
  middleButton: 'pan',
  brushPreview: true,
  strokeCrossesEditors: true,

  shortcuts: {},
  canvasKeys: DEFAULT_CANVAS_KEYS,
  editor: DEFAULT_EDITOR,
}

/** Sayısal ayarların kabul edilen aralığı. Ayarlar ekranı da bunu kullanır. */
export const RANGES = {
  historyLimit: [10, 10_000],
  recoveryInterval: [10, 3600],
  uiScale: [70, 200],
  toolbarColumns: [1, 8],
  pixelGridMinZoom: [2, 64],
  pixelGridOpacity: [5, 100],
  gridWidth: [1, 1024],
  gridHeight: [1, 1024],
  gridOpacity: [5, 100],
  checkerSize: [2, 128],
  onionBefore: [0, 10],
  onionAfter: [0, 10],
  onionOpacity: [5, 100],
  previewSize: [96, 640],
  previewRight: [0, 10_000],
  previewBottom: [0, 10_000],
  playbackSpeed: [10, 800],
  swatchSize: [12, 48],
  shadeCount: [1, 30],
  shadeHueShift: [0, 100],
  pressureFloor: [0, 100],
  defaultTileWidth: [1, 256],
  defaultTileHeight: [1, 256],
  tileThumbSize: [16, 128],
  tileGridOpacity: [5, 100],
  jpgQuality: [1, 100],
  scriptTimeout: [1, 3600],
} as const satisfies { [Key in keyof Settings]?: readonly [number, number] }

type Parse<T> = (value: unknown) => T | undefined

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const boolean: Parse<boolean> = (value) => (typeof value === 'boolean' ? value : undefined)
const integer = ([min, max]: readonly [number, number]): Parse<number> => (value) =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max ? value : undefined
const oneOf = <T extends string>(options: readonly T[]): Parse<T> => (value) =>
  options.find((option) => option === value)
const color: Parse<string> = (value) =>
  typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) && parseHex(value) !== null ? value : undefined

const shortcuts: Parse<ShortcutOverrides> = (value) => {
  if (!isObject(value)) return undefined
  return Object.fromEntries(
    Object.entries(value).filter(
      ([id, list]) => Object.hasOwn(commands, id) && Array.isArray(list) && list.every(isShortcut),
    ),
  )
}

const rgbaNumber = integer([0, 0xffffffff])

const colorList: Parse<readonly number[]> = (value) =>
  Array.isArray(value) && value.length <= 256 && value.every((item) => rgbaNumber(item) !== undefined) ? value : undefined

const userPalettes: Parse<readonly UserPalette[]> = (value) =>
  Array.isArray(value)
    ? value.flatMap((item) => {
        const colors = isObject(item) ? colorList(item.colors) : undefined
        return isObject(item) && typeof item.name === 'string' && colors?.length ? [{ name: item.name, colors }] : []
      })
    : undefined

const sheetSettings: Parse<SheetSettings> = (value) => {
  if (!isObject(value)) return undefined
  const read = <Key extends keyof SheetSettings>(key: Key, parse: Parse<SheetSettings[Key]>): SheetSettings[Key] =>
    parse(value[key]) ?? DEFAULT_SHEET[key]
  return {
    layout: read('layout', oneOf(SHEET_LAYOUTS)), perLine: read('perLine', integer([1, 999])), split: read('split', oneOf(SHEET_SPLITS)),
    trim: read('trim', boolean), merge: read('merge', boolean), skipEmpty: read('skipEmpty', boolean),
    powerOfTwo: read('powerOfTwo', boolean), border: read('border', integer([0, 256])), gap: read('gap', integer([0, 256])),
    extrude: read('extrude', boolean), scale: read('scale', integer([1, 32])), data: read('data', oneOf(DATA_FORMATS)),
    pattern: read('pattern', (text) => (typeof text === 'string' && text ? text : undefined)),
  }
}

const brushImage: Parse<BrushImage> = (value) => {
  if (!isObject(value) || !Array.isArray(value.pixels)) return undefined
  const [width, height] = [value.width, value.height].map(integer([1, MAX_BRUSH_SIZE]))
  const isValid = width && height && value.pixels.length === width * height && value.pixels.every((item) => rgbaNumber(item) !== undefined)
  return isValid ? { width, height, pixels: value.pixels } : undefined
}

/** Araç seçeneklerinin sayısal aralıkları. */
export const EDITOR_RANGES = { sprayRadius: [1, 128], sprayAmount: [1, 50], strength: [1, 100], shadeShift: [0, 100] } as const

const editor: Parse<EditorState> = (value) => {
  if (!isObject(value)) return undefined
  const brush = isObject(value.brush) ? value.brush : {}
  return {
    tool: oneOf(TOOLS)(value.tool) ?? DEFAULT_EDITOR.tool,
    primary: rgbaNumber(value.primary) ?? DEFAULT_EDITOR.primary,
    secondary: rgbaNumber(value.secondary) ?? DEFAULT_EDITOR.secondary,
    brush: {
      size: integer([1, MAX_BRUSH_SIZE])(brush.size) ?? DEFAULT_EDITOR.brush.size,
      shape: oneOf(BRUSH_SHAPES)(brush.shape) ?? DEFAULT_EDITOR.brush.shape,
    },
    pixelPerfect: boolean(value.pixelPerfect) ?? DEFAULT_EDITOR.pixelPerfect,
    tolerance: integer([0, 255])(value.tolerance) ?? DEFAULT_EDITOR.tolerance,
    contiguous: boolean(value.contiguous) ?? DEFAULT_EDITOR.contiguous,
    selectionMode: oneOf(SELECTION_MODES)(value.selectionMode) ?? DEFAULT_EDITOR.selectionMode,
    ink: oneOf(INKS)(value.ink) ?? DEFAULT_EDITOR.ink,
    ramp: colorList(value.ramp) ?? DEFAULT_EDITOR.ramp,
    gradientType: oneOf(GRADIENT_TYPES)(value.gradientType) ?? DEFAULT_EDITOR.gradientType,
    gradientDither: oneOf(['none', ...ORDERED_DITHERS])(value.gradientDither) ?? DEFAULT_EDITOR.gradientDither,
    antialias: boolean(value.antialias) ?? DEFAULT_EDITOR.antialias,
    symmetryX: boolean(value.symmetryX) ?? DEFAULT_EDITOR.symmetryX,
    symmetryY: boolean(value.symmetryY) ?? DEFAULT_EDITOR.symmetryY,
    tiledX: boolean(value.tiledX) ?? DEFAULT_EDITOR.tiledX,
    tiledY: boolean(value.tiledY) ?? DEFAULT_EDITOR.tiledY,
    pressure: oneOf(PRESSURE_MODES)(value.pressure) ?? DEFAULT_EDITOR.pressure,
    customBrush: brushImage(value.customBrush) ?? DEFAULT_EDITOR.customBrush,
    brushOwnColors: boolean(value.brushOwnColors) ?? DEFAULT_EDITOR.brushOwnColors,
    sprayRadius: integer(EDITOR_RANGES.sprayRadius)(value.sprayRadius) ?? DEFAULT_EDITOR.sprayRadius,
    sprayAmount: integer(EDITOR_RANGES.sprayAmount)(value.sprayAmount) ?? DEFAULT_EDITOR.sprayAmount,
    shadeMode: oneOf(SHADE_MODES)(value.shadeMode) ?? DEFAULT_EDITOR.shadeMode,
    shadeShift: integer(EDITOR_RANGES.shadeShift)(value.shadeShift) ?? DEFAULT_EDITOR.shadeShift,
    strength: integer(EDITOR_RANGES.strength)(value.strength) ?? DEFAULT_EDITOR.strength,
    rotation: oneOf(ROTATION_METHODS)(value.rotation) ?? DEFAULT_EDITOR.rotation,
    tilemapMode: oneOf(TILEMAP_MODES)(value.tilemapMode) ?? DEFAULT_EDITOR.tilemapMode,
    tilesetMode: oneOf(TILESET_MODES)(value.tilesetMode) ?? DEFAULT_EDITOR.tilesetMode,
  }
}

const layoutParsers: { [Key in keyof Layout]: Parse<Layout[Key]> } = {
  dock: parseDock,
  toolbarColumns: integer(RANGES.toolbarColumns),
  showToolbar: boolean,
  showToolOptions: boolean,
  showColorPanel: boolean,
  showHistory: boolean,
  showTimeline: boolean,
  showStatusBar: boolean,
  showPreview: boolean,
  previewSize: integer(RANGES.previewSize),
  previewRight: integer(RANGES.previewRight),
  previewBottom: integer(RANGES.previewBottom),
}

/** 0.9 ve öncesinde panellerin yalnızca kenarı ve boyu saklanıyordu. */
function oldDock(value: Record<string, unknown>): Dock {
  let dock = DEFAULT_DOCK
  const resize = (panel: 'color' | 'timeline', size: unknown, extra = 0): void => {
    const { side, line } = findPanel(dock, panel)!
    if (typeof size === 'number' && Number.isInteger(size)) dock = resizeLine(dock, side, line, size + extra)
  }
  const place = (panels: readonly ('tools' | 'color' | 'history' | 'tileset' | 'timeline')[], side: DockSide): void => {
    for (const panel of panels) dock = dockAt(dock, panel, side)
  }
  if (value.panelSide === 'left') place(['color', 'history', 'tileset'], 'left')
  if (value.toolbarSide === 'right') place(['tools'], 'right')
  if (value.toolbarSide === 'right' && value.panelSide !== 'left') place(['color', 'history', 'tileset'], 'right')
  if (value.timelineSide === 'top') place(['timeline'], 'top')
  resize('color', value.panelWidth)
  // Panellerin artık bir başlığı da var.
  resize('timeline', value.timelineHeight, 26)
  return dock
}

const readLayout = (value: Record<string, unknown>): Layout => ({
  ...Object.fromEntries(LAYOUT_KEYS.map((key) => [key, layoutParsers[key](value[key]) ?? DEFAULT_LAYOUT[key]])) as unknown as Layout,
  ...(value.dock === undefined && { dock: oldDock(value) }),
})

const parsers: { [Key in keyof Settings]: Parse<Settings[Key]> } = {
  language: (value) => (isLanguage(value) ? value : undefined),
  theme: oneOf(THEME_IDS),
  historyLimit: integer(RANGES.historyLimit),
  recoveryInterval: integer(RANGES.recoveryInterval),
  uiScale: integer(RANGES.uiScale),
  // Program panelleri gizli açılırsa kullanıcı onları nasıl geri getireceğini bilemeyebilir.
  hidePanels: () => false,
  workspaces: (value) => Array.isArray(value) ? value.flatMap((item) =>
    isObject(item) && typeof item.name === 'string' && item.name && isObject(item.layout) ? [{ name: item.name, layout: readLayout(item.layout) }] : []) : undefined,
  previewAtStart: boolean,
  ...layoutParsers,
  showPixelGrid: boolean,
  pixelGridMinZoom: integer(RANGES.pixelGridMinZoom),
  pixelGridColor: color,
  pixelGridOpacity: integer(RANGES.pixelGridOpacity),
  showGrid: boolean,
  gridWidth: integer(RANGES.gridWidth),
  gridHeight: integer(RANGES.gridHeight),
  gridColor: color,
  gridOpacity: integer(RANGES.gridOpacity),
  checkerSize: integer(RANGES.checkerSize),
  checkerLight: color,
  checkerDark: color,
  showOnionSkin: boolean,
  onionBefore: integer(RANGES.onionBefore),
  onionAfter: integer(RANGES.onionAfter),
  onionOpacity: integer(RANGES.onionOpacity),
  onionTint: boolean,
  onionBeforeColor: color,
  onionAfterColor: color,
  loopPlayback: boolean,
  rewindOnStop: boolean,
  playbackSpeed: integer(RANGES.playbackSpeed),
  showTileGrid: boolean,
  tileGridColor: color,
  tileGridOpacity: integer(RANGES.tileGridOpacity),
  defaultTileWidth: integer(RANGES.defaultTileWidth),
  defaultTileHeight: integer(RANGES.defaultTileHeight),
  tileThumbSize: integer(RANGES.tileThumbSize),
  userBrushes: (value) => Array.isArray(value) ? value.flatMap((item) => {
    const image = brushImage(item)
    return image && typeof item.name === 'string' ? [{ name: item.name, ...image }] : []
  }) : undefined,
  pressureFloor: integer(RANGES.pressureFloor),
  defaultPalette: (value) => (typeof value === 'string' ? value : undefined),
  swatchSize: integer(RANGES.swatchSize),
  showShades: boolean,
  shadeCount: integer(RANGES.shadeCount),
  shadeHueShift: integer(RANGES.shadeHueShift),
  showHarmony: boolean,
  harmonyScheme: oneOf(HARMONY_IDS),
  userPalettes,
  showSlices: boolean,
  jpgQuality: integer(RANGES.jpgQuality),
  exportBackground: color,
  sheet: sheetSettings,
  scriptTimeout: integer(RANGES.scriptTimeout),
  scriptShortcuts: (value) =>
    isObject(value) ? Object.fromEntries(Object.entries(value).filter((item): item is [string, string] => item[1] === '' || isShortcut(item[1]))) : undefined,
  disabledExtensions: (value) => (Array.isArray(value) ? value.filter((id) => typeof id === 'string') : undefined),
  wheel: oneOf(WHEEL_ACTIONS),
  rightButton: oneOf(RIGHT_BUTTON_ACTIONS),
  middleButton: oneOf(RIGHT_BUTTON_ACTIONS),
  brushPreview: boolean,
  strokeCrossesEditors: boolean,
  shortcuts,
  canvasKeys: parseCanvasKeys,
  editor,
}

/** Dosyadan gelen ayarları denetler; bozuk veya tanınmayan her alan varsayılanına döner. */
export function parseSettings(value: unknown): Settings {
  const input = isObject(value) ? value : {}
  const parsed = Object.entries(parsers).map(([key, parse]) => [
    key,
    parse(input[key]) ?? DEFAULT_SETTINGS[key as keyof Settings],
  ])
  const settings = Object.fromEntries(parsed) as Settings
  return { ...settings, ...readLayout(input), ...(settings.previewAtStart && { showPreview: true }) }
}

// --- Kısayollar ---

export function shortcutsOf(id: CommandId, overrides: ShortcutOverrides): readonly string[] {
  return overrides[id] ?? commands[id].shortcuts ?? []
}

const COMMAND_IDS = Object.keys(commands) as CommandId[]

export function commandsFor(shortcut: string, overrides: ShortcutOverrides): CommandId[] {
  return COMMAND_IDS.filter((id) => shortcutsOf(id, overrides).includes(shortcut))
}

/** Aynı kısayolu paylaşan araçlar tuşa her basışta sırayla seçilir; başka komutlar paylaşamaz. */
const canShare = (a: CommandId, b: CommandId): boolean => a.startsWith('tool.') && b.startsWith('tool.')

function withShortcuts(
  overrides: ShortcutOverrides,
  id: CommandId,
  list: readonly string[],
): ShortcutOverrides {
  const { [id]: _previous, ...rest } = overrides
  const defaults = commands[id].shortcuts ?? []
  const isDefault = list.length === defaults.length && list.every((item, i) => item === defaults[i])
  return isDefault ? rest : { ...rest, [id]: list }
}

/** Kısayolu komuta ekler; başka bir komut kullanıyorsa ondan alır. */
export function addShortcut(
  overrides: ShortcutOverrides,
  id: CommandId,
  shortcut: string,
): { overrides: ShortcutOverrides; takenFrom: CommandId[] } {
  const takenFrom = commandsFor(shortcut, overrides).filter((other) => other !== id && !canShare(other, id))
  let next = overrides
  for (const other of takenFrom) next = removeShortcut(next, other, shortcut)
  const current = shortcutsOf(id, next).filter((item) => item !== shortcut)
  return { overrides: withShortcuts(next, id, [...current, shortcut]), takenFrom }
}

export function removeShortcut(
  overrides: ShortcutOverrides,
  id: CommandId,
  shortcut: string,
): ShortcutOverrides {
  return withShortcuts(overrides, id, shortcutsOf(id, overrides).filter((item) => item !== shortcut))
}

/** Komutun varsayılan kısayollarını geri getirir; o arada başkasına verilmişlerse geri alır. */
export function resetShortcuts(overrides: ShortcutOverrides, id: CommandId): ShortcutOverrides {
  let { [id]: _previous, ...next } = overrides as Record<CommandId, readonly string[]>
  for (const shortcut of commands[id].shortcuts ?? []) {
    for (const other of commandsFor(shortcut, next)) {
      if (other !== id && !canShare(other, id)) next = removeShortcut(next, other, shortcut) as typeof next
    }
  }
  return next
}
