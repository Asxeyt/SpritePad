import type { PaneSide, SplitDirection } from '../core/panes'
import type { BlendMode } from '../core/blend'
import type { Dither } from '../core/dither'
import type { EditorState, Tool } from '../core/editor'
import type { FrameClip } from '../core/frames'
import type { Rect } from '../core/geometry'
import type { ColorMode, PixelImage } from '../core/image'
import type { OutlineOptions } from '../core/outline'
import type { Mask } from '../core/mask'
import type { PaletteSort } from '../core/palette-ops'
import type { ScaleMethod } from '../core/sprite-ops'
import type { LayerId, NewSpriteOptions, TagDirection } from '../core/sprite'
import type { FileInfo, SpriteDocument, Workspace } from '../core/workspace'
import type { Language, MessageKey, Translate } from '../i18n'
import type { FileFormat } from '../io/formats'
import type { SheetGrid } from '../io/sheet'
import type { Harmony } from '../core/harmony'
import type { Settings } from '../settings'
import type { DockSide, PanelId } from '../settings/dock'
import type { Theme } from '../settings/themes'
import type { Form, FormValues } from './forms'
import type { SheetExport } from './sheet'

export interface StateAccess<T> {
  get(): T
  set(patch: Partial<T>): void
}

/** Dosya okuma ve yazma. Arayüzde pencere açar, komut satırında doğrudan diske gider. */
export interface FileAccess {
  /** Kullanıcı vazgeçerse boş liste döner. extensions verilmezse açılabilen bütün çizim dosyaları seçilebilir. */
  open(extensions?: readonly string[]): Promise<{ file: FileInfo; bytes: Uint8Array }[]>
  /** Yalnızca komut satırında: sormadan, adı verilen dosyayı açar. */
  openPath?(path: string): Promise<{ file: FileInfo; bytes: Uint8Array }>
  chooseSavePath(suggestedName: string, formats: readonly Pick<FileFormat, 'name' | 'extensions'>[]): Promise<FileInfo | null>
  write(file: FileInfo, bytes: Uint8Array): Promise<void>
  /** file ile aynı klasörde bu adlardan hangileri zaten var? */
  existing(file: FileInfo, names: readonly string[]): Promise<string[]>
  /** Seçilen dosyanın yanına, onunla birlikte üretilen başka bir dosya yazar. */
  writeBeside(file: FileInfo, name: string, bytes: Uint8Array): Promise<void>
  /** Dosyanın adını aynı klasörde değiştirir. Komut satırında yoktur. */
  rename?(file: FileInfo, name: string): Promise<FileInfo>
}

/** Kopyalanan parça. Renk modundan bağımsız olsun diye RGBA tutulur. */
export interface ClipboardPiece {
  readonly pixels: PixelImage
  readonly mask: Mask
  /** Kopyalandığı yer; aynı boyutta bir sprite'a oraya yapıştırılır. */
  readonly at: { readonly x: number; readonly y: number } | null
}

/** Kopyalanan karolar; aynı tileset'e yapıştırılınca karo olarak kalırlar. */
export interface TileClip {
  readonly tileset: PixelImage
  readonly cells: PixelImage
  readonly mask: Mask
  readonly at: { readonly x: number; readonly y: number }
  /** Karolarla birlikte panoya yazılan görüntü; panodakinin hâlâ bu olup olmadığını anlamak için. */
  readonly piece: ClipboardPiece
}

export interface ClipboardAccess {
  read(): Promise<ClipboardPiece | null>
  write(piece: ClipboardPiece): Promise<void>
  /** Kopyalanan kareler; yalnızca program içinde yapıştırılır. */
  frames: FrameClip | null
  tiles: TileClip | null
}

export interface ScriptInfo {
  /** Kullanıcının betiği 'user:ad.lua', eklentinin betiği 'ext:eklenti/ad.lua' */
  readonly id: string
  readonly title: string
  /** Eklentinin önerdiği kısayol. */
  readonly shortcut?: string
}

export interface ScriptAccess {
  /** Çalıştırılabilecek betikler. */
  list(): readonly ScriptInfo[]
  /** Betiği verilen çalışma alanında çalıştırır; hata çıkarsa yaptıkları geri alınmış olur. */
  run(id: string, context: CommandContext): Promise<void>
  /** Bilgisayardan seçilen bir .lua dosyasını çalıştırır. */
  runFile(): Promise<void>
  save(name: string, code: string): Promise<void>
  reload(): Promise<void>
  openFolder(): void
  installExtension(): Promise<void>
  /** Yapılan komutların kaydı; kapalıysa null. */
  recording(): readonly RecordedStep[] | null
  setRecording(isOn: boolean): void
}

export interface RecordedStep {
  readonly id: CommandId
  readonly args: unknown
}

/** Komutların arayüzden isteyebilecekleri. Komut satırında yalnızca varsayılan yanıtları verir. */
export interface EditorAccess {
  count(): number
  split(direction: SplitDirection): void
  /** Etkin dosyayı side tarafında, öncekini diğer tarafta gösterir. */
  place(side: PaneSide): void
  /** Bütün açık dosyaları yan yana dizer. */
  tile(): void
  /** Yalnızca etkin bölme kalır. */
  single(): void
  close(): void
  next(): void
}

export interface CommandUi {
  askNewSprite(): Promise<NewDocumentOptions | null>
  /** Kullanıcı vazgeçerse null döner. */
  askForm(form: Form): Promise<FormValues | null>
  /** Basılan düğmenin sırasını döndürür; sonuncusu vazgeçmektir. */
  askChoice(message: MessageKey, detail: MessageKey, buttons: readonly MessageKey[]): Promise<number>
  askSaveBeforeClose(document: SpriteDocument): Promise<'save' | 'discard' | 'cancel'>
  /** Kısa süre görünen bilgi; örneğin katman kilitli olduğu için bir şey yapılamadığında. */
  showNotice(message: MessageKey): void
  showError(error: unknown, fileName?: string): void
  /** Betiklerin kendi yazılarıyla sorduğu veya söylediği şeyler. */
  alert(text: string): Promise<void>
  confirm(text: string): Promise<boolean>
  openSettings(): void
  openConsole(): void
  openReference(): void
  /** Tuvalin yanında açılan başka düzenleyiciler; ekransız çalışırken null. */
  readonly editors: EditorAccess | null
  zoomStep(direction: 1 | -1): void
  zoomTo(zoom: number): void
  zoomToFit(): void
  togglePlayback(): void
}

export interface CommandContext {
  readonly workspace: Workspace
  readonly t: Translate
  readonly settings: StateAccess<Settings>
  readonly editor: StateAccess<EditorState>
  readonly clipboard: ClipboardAccess
  readonly files: FileAccess | null
  readonly ui: CommandUi | null
  readonly scripts: ScriptAccess | null
  /** Komutun sonunda hangi değerlerle çalıştığı; iş akışı kaydı bunu kullanır. */
  readonly onAnswer?: (values: object) => void
}

export const ZOOM_PRESETS = [1, 2, 4, 8, 16, 32] as const
type ZoomPreset = (typeof ZOOM_PRESETS)[number]

type SimpleCommand =
  | 'file.open' | 'file.save' | 'file.saveAs' | 'file.reopenClosed' | 'file.duplicate' | 'file.closeOthers'
  | 'file.moveLeft' | 'file.moveRight' | 'file.next' | 'file.previous'
  | 'edit.undo' | 'edit.redo' | 'edit.cut' | 'edit.copy' | 'edit.paste' | 'edit.delete' | 'edit.fill'
  | 'edit.flipHorizontal' | 'edit.flipVertical' | 'edit.rotateRight' | 'edit.rotateLeft' | 'edit.rotate180'
  | 'select.all' | 'select.none' | 'select.invert'
  | 'sprite.crop' | 'sprite.trim' | 'sprite.center' | 'sprite.rotateRight' | 'sprite.rotateLeft' | 'sprite.rotate180'
  | 'sprite.flipHorizontal' | 'sprite.flipVertical'
  | 'layer.new' | 'layer.newGroup' | 'layer.duplicate' | 'layer.mergeDown' | 'layer.flatten' | 'layer.group'
  | 'layer.ungroup' | 'layer.toBackground' | 'layer.fromBackground' | 'layer.moveUp' | 'layer.moveDown'
  | 'layer.selectAbove' | 'layer.selectBelow'
  | 'frame.newEmpty' | 'frame.duplicate' | 'frame.duplicateLinked' | 'frame.delete' | 'frame.reverse'
  | 'frame.moveLeft' | 'frame.moveRight' | 'frame.copy' | 'frame.paste'
  | 'frame.first' | 'frame.previous' | 'frame.next' | 'frame.last'
  | 'cel.clear' | 'cel.link' | 'cel.unlink'
  | 'animation.play' | 'animation.toggleLoop'
  | 'palette.add' | 'palette.remove' | 'palette.ramp' | 'palette.load' | 'palette.save'
  | 'brush.increase' | 'brush.decrease' | 'brush.togglePixelPerfect' | 'brush.fromSelection'
  | 'symmetry.toggleX' | 'symmetry.toggleY' | 'layer.newReference'
  | 'tilemap.toggleMode' | 'tilemap.toImage'
  | 'tile.next' | 'tile.previous' | 'tile.flipX' | 'tile.flipY' | 'tile.rotate' | 'tile.add' | 'tile.duplicate' | 'tile.remove'
  | 'tileset.removeUnused' | 'tileset.import'
  | 'color.swap' | 'color.reset' | 'color.next' | 'color.previous'
  | 'view.zoomIn' | 'view.zoomOut' | 'view.fit' | `view.zoom.${ZoomPreset}`
  | 'edit.older' | 'edit.newer' | 'view.splitRight' | 'view.splitDown' | 'view.closeEditor' | 'view.tileDocuments' | 'view.singleEditor' | 'view.nextEditor' | 'view.togglePanels'
  | 'view.toggleToolbar' | 'view.toggleToolOptions' | 'view.toggleColorPanel' | 'view.toggleHistory' | 'view.toggleStatusBar' | 'app.quickReference'
  | 'view.toggleGrid' | 'view.togglePixelGrid' | 'view.toggleTimeline' | 'view.toggleOnionSkin' | 'view.togglePreview'
  | 'view.toggleTiledX' | 'view.toggleTiledY' | 'view.toggleTileGrid' | 'view.toggleSlices'
  | 'app.settings' | 'app.nextTheme' | 'app.nextWorkspace'
  | 'script.runFile' | 'script.console' | 'script.record' | 'script.reload' | 'script.openFolder' | 'extension.install'
  | 'slice.delete' | 'slice.deleteAll'
  | `tool.${Tool}`

export interface NewDocumentOptions extends NewSpriteOptions {
  /** RGBA; verilirse ilk katman bu renkte bir arka plan olur. */
  background?: number
}

export interface LayerProperties {
  name: string
  opacity: number
  blendMode: BlendMode
}

export interface CelProperties {
  opacity: number
  zIndex: number
}

export const EXPORT_KINDS = ['png', 'sequence', 'gif', 'jpg', 'bmp', 'tga', 'pcx', 'flc'] as const
export type ExportKind = (typeof EXPORT_KINDS)[number]

export interface ExportOptions {
  kind: ExportKind
  /** 'all', 'selected' veya 'tag:kimlik' */
  frames: string
  /** Tam katı büyütme */
  scale: number
  loops: boolean
  /** JPG kalitesi, 1-100 */
  quality?: number
  /** Saydamlık tanımayan biçimlerde boş yerlerin rengi; RGBA */
  background?: number
}

export interface BatchOptions extends Omit<ExportOptions, 'frames' | 'kind'> {
  kind: ExportKind | 'aseprite'
  /** Kaydetmeden önce her dosyada çalıştırılacak betik; yoksa boş. */
  script: string
}

/** from ve to 1'den başlar, iki uç dahildir. */
export interface TagProperties {
  name: string
  from: number
  to: number
  direction: TagDirection
  repeat: number
  color: number
}

/** left, top, right ve bottom: 9 parçalı ölçeklemede kenarların kalınlığı. fromFrame: önceki kareler değişmez. */
export interface SliceProperties extends Rect {
  name: string
  hasCenter: boolean
  left: number
  top: number
  right: number
  bottom: number
  hasPivot: boolean
  pivotX: number
  pivotY: number
  color: number
  note: string
  fromFrame: boolean
}

/** Değer verilmezse etkin katman. */
type OnLayer = { layerId: LayerId } | undefined

/** Komut adları ve aldıkları değerler. Menü, kısayol, Lua ve CLI aynı adları kullanır. */
export type CommandArgs = { [Id in SimpleCommand]: undefined } & {
  'file.new': NewDocumentOptions | undefined
  /** Değer verilmezse etkin belge kapanır. */
  'file.close': { documentId: number } | undefined
  'file.rename': { name: string } | undefined
  'file.export': ExportOptions | undefined
  'file.batch': BatchOptions | undefined
  'script.run': { id: string }
  'sheet.export': SheetExport | undefined
  'sheet.import': undefined
  'sheet.split': SheetGrid | undefined
  /** Değer verilmezse seçimin, o da yoksa bütün tuvalin yerinde açılır. */
  'slice.new': { name?: string; bounds: Rect } | undefined
  'slice.grid': { width: number; height: number; skipEmpty: boolean } | undefined
  'slice.properties': SliceProperties | undefined
  /** frames: 'current', 'all', 'selected' veya 'tag:kimlik' */
  'slice.export': { onlySelected: boolean; frames: string; trim: boolean; scale: number } | undefined
  'edit.stroke': { width: number } | undefined
  'select.grow': { size: number } | undefined
  'select.shrink': { size: number } | undefined
  'select.border': { size: number } | undefined
  'sprite.canvasSize': Rect | undefined
  'sprite.size': { width: number; height: number; method: ScaleMethod } | undefined
  'layer.delete': OnLayer
  'layer.toggleVisible': OnLayer
  'layer.toggleLock': OnLayer
  'layer.properties': LayerProperties | undefined
  /** tileset: 'new' veya var olan tileset'in kimliği */
  'tilemap.new': { name: string; tileset: string; width: number; height: number } | undefined
  'tilemap.fromLayer': { width: number; height: number; matchFlipped: boolean } | undefined
  /** cell: karo numarası ve çevirme bilgisi */
  'tile.select': { cell: number }
  /** Karoyu target sırasındaki karonun önüne taşır. */
  'tile.move': { from: number; target: number }
  'tileset.properties': { name: string; baseIndex: number } | undefined
  'tileset.export': { columns: number } | undefined
  'brush.save': { name: string } | undefined
  /** Yarım piksel cinsinden: 2 katı alınmış konum */
  'symmetry.center': { x: number; y: number } | undefined
  'sprite.pixelRatio': { ratio: '1:1' | '2:1' | '1:2' } | undefined
  'edit.outline': OutlineOptions & { scope: 'cel' | 'layer' } | undefined
  'layer.reference': { x: number; y: number; scale: number; opacity: number } | undefined
  'sprite.colorMode': { mode: ColorMode; palette: 'best' | 'current'; size: number; dither: Dither } | undefined
  /** scope: bütün sprite veya yalnızca etkin cel */
  'sprite.harmony': { harmony: Harmony; base: number; strength: number; scope: 'all' | 'cel' } | undefined
  'palette.addColors': { colors: readonly number[] }
  'sprite.replaceColor': { from: number; to: number; tolerance: number; scope: 'all' | 'cel' } | undefined
  'palette.set': { index: number; color: number }
  /** Rengi target sırasındaki rengin önüne taşır. */
  'palette.move': { from: number; target: number }
  'palette.sort': { by: PaletteSort } | undefined
  'palette.preset': { id: string } | undefined
  'palette.savePreset': { name: string } | undefined
  'palette.fromSprite': { size: number } | undefined
  /** Paletteki seçili renkleri her karede bir sıra kaydırır. */
  'palette.cycle': { direction: 'forward' | 'reverse'; duration: number } | undefined
  'frame.duration': { duration: number } | undefined
  /** Seçili kareleri target sırasındaki karenin önüne taşır. */
  'frame.move': { target: number }
  'cel.move': { layerId: LayerId; frame: number; copy?: boolean }
  'cel.properties': CelProperties | undefined
  'tag.new': TagProperties | undefined
  /** id verilmezse etkin karenin etiketi. */
  'tag.edit': { id?: number; values?: TagProperties } | undefined
  'tag.delete': { id?: number } | undefined
  'app.setLanguage': { language: Language }
  'app.setTheme': { theme: Theme }
  /** Hazır bir çalışma alanının adı veya 'user:ad' */
  'app.setWorkspace': { id: string }
  'app.saveWorkspace': { name: string } | undefined
  /** Paneli bir kenara taşır veya with panelinin yanına sekme yapar. */
  'view.placeBeside': { side: PaneSide }
  'view.closePanel': { panel: Exclude<PanelId, 'tileset'> }
  'view.dockPanel': { panel: PanelId; side?: DockSide; with?: PanelId }
  /** Geçmişteki adımın numarası */
  'edit.goTo': { step: number }
}

export type CommandId = keyof CommandArgs

export interface Command<Args> {
  readonly label: MessageKey
  readonly labelParams?: Record<string, string | number>
  readonly shortcuts?: readonly string[]
  isEnabled?(context: CommandContext): boolean
  run(context: CommandContext, args: Args): void | Promise<void>
}

export type CommandTable = { readonly [Id in CommandId]: Command<CommandArgs[Id]> }
/** Tablonun, adları Prefix ile başlayan bölümü. */
export type CommandGroup<Prefix extends string> = Pick<CommandTable, Extract<CommandId, `${Prefix}.${string}`>>

type RunParams<Id extends CommandId> = undefined extends CommandArgs[Id]
  ? [args?: CommandArgs[Id]]
  : [args: CommandArgs[Id]]

export class CommandRunner {
  /** Biten her komuttan sonra çağrılır. */
  onRun: ((id: CommandId, args: unknown) => void) | null = null

  constructor(
    readonly commands: CommandTable,
    readonly context: CommandContext,
  ) {}

  isEnabled(id: CommandId): boolean {
    return this.commands[id].isEnabled?.(this.context) ?? true
  }

  /** Komut o an kullanılamıyorsa çalıştırmaz ve false döndürür. */
  async run<Id extends CommandId>(id: Id, ...params: RunParams<Id>): Promise<boolean> {
    if (!this.isEnabled(id)) return false
    const command = this.commands[id] as Command<CommandArgs[Id]>
    let args: unknown = params[0]
    await command.run({ ...this.context, onAnswer: (values) => (args = values) }, params[0] as CommandArgs[Id])
    this.onRun?.(id, args)
    return true
  }
}

export const hasDocument = ({ workspace }: CommandContext): boolean => workspace.active !== null
export const hasSelection = ({ workspace }: CommandContext): boolean =>
  workspace.active !== null && workspace.active.visibleSprite.selection !== null

/** Etkin katmana çizilebiliyorsa belgeyi verir; çizilemiyorsa nedenini gösterip null döner. */
export function drawableDocument({ workspace, ui }: CommandContext): SpriteDocument | null {
  const document = workspace.active
  const obstacle = document?.drawingObstacle ?? null
  if (obstacle) ui?.showNotice(obstacle)
  return obstacle ? null : document
}
