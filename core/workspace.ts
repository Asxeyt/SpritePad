import type { MessageKey } from '../i18n'
import type { BrushImage } from './brush'
import type { FloatingPiece } from './floating'
import type { Point } from './geometry'
import { DEFAULT_HISTORY_LIMIT, History } from './history'
import { celLayers, findLayer, getTileset, isReference, layerPath, type FrameId, type Layer, type LayerId, type Slice, type Sprite } from './sprite'
import { tileCount, tileId } from './tileset'
import type { DrawTarget } from './tools'

export interface FileInfo {
  readonly path: string
  readonly name: string
}

/** Zaman çizelgesindeki yer: etkin katman ve kare, bir de seçili kare aralığı. */
interface Position {
  readonly layerId: LayerId
  readonly frame: number
  /** Aralık seçiliyse diğer ucu; değilse frame ile aynı. */
  readonly anchor: number
}

/** Seçim çizimin parçası sayılmaz; yalnızca seçim değiştiyse kaydetmeye gerek yoktur. */
const isSameContent = (a: Sprite, b: Sprite): boolean =>
  a === b ||
  (Object.keys(a) as (keyof Sprite)[]).every((key) => key === 'selection' || key === 'nextId' || a[key] === b[key])

/** Açık bir dosya: sprite'ın şu anki hâli, geçmişi ve çizim yapılan yer. */
export class SpriteDocument {
  readonly history: History<Sprite>
  onChange: (() => void) | null = null
  /** Henüz dosyası olmayan belgenin bilinen adı. */
  suggestedName: string | null = null
  #file: FileInfo | null
  #saved: Sprite | null
  #position: Position
  /** Geri alınca, o adımda çalışılan katman ve kareye dönülür. */
  readonly #positions = new Map<number, Position>()
  #floating: FloatingPiece | null = null
  #preview: Sprite | null = null
  #symmetryCenter: Point | null = null
  #sliceId: number | null = null
  #tile = 1
  #tileBrush: BrushImage | null = null
  #paletteSelection: { index: number; anchor: number } | null = null
  /** Son adıma katılabilecek değişikliklerin adı. */
  #mergeKey: string | null = null
  #mergedAt = 0
  #group: { readonly label: string; readonly startId: number; stepId: number | null } | null = null

  constructor(
    readonly id: number,
    sprite: Sprite,
    label: string,
    file: FileInfo | null,
    historyLimit: number,
  ) {
    this.history = new History(sprite, label, historyLimit)
    this.#file = file
    this.#saved = sprite
    this.#position = { layerId: celLayers(sprite.layers).at(-1)!.id, frame: 0, anchor: 0 }
    this.#positions.set(this.history.current.id, this.#position)
  }

  get file(): FileInfo | null {
    return this.#file
  }

  get isModified(): boolean {
    return this.#floating !== null || this.#saved === null || !isSameContent(this.sprite, this.#saved)
  }

  /** Kaydetme sürerken çizime devam edilebilir; saved, dosyaya yazılan hâldir. */
  markSaved(file: FileInfo, saved: Sprite): void {
    this.#file = file
    this.#saved = saved
    this.#mergeKey = null
    this.onChange?.()
  }

  /** Dosyanın adı diskte değişti; içeriği aynı. */
  markRenamed(file: FileInfo): void {
    this.#file = file
    this.onChange?.()
  }

  /** Kurtarılan çizim gibi, hiçbir dosyada bulunmayan içerik. name, önerilecek addır. */
  markUnsaved(name: string): void {
    this.#saved = null
    this.suggestedName = name
    this.onChange?.()
  }

  // --- Etkin katman ve kare ---

  get layerId(): LayerId {
    return this.#position.layerId
  }

  get layer(): Layer {
    return findLayer(this.sprite.layers, this.layerId)!
  }

  get frameIndex(): number {
    return this.#position.frame
  }

  get frameId(): FrameId {
    return this.sprite.frames[this.frameIndex].id
  }

  /** Seçili kareler; iki uç dahil. */
  get frameRange(): { from: number; to: number } {
    const { frame, anchor } = this.#position
    return { from: Math.min(frame, anchor), to: Math.max(frame, anchor) }
  }

  /** Araçların çizeceği yer. */
  get target(): DrawTarget {
    return { sprite: this.sprite, layerId: this.layerId, frameId: this.frameId }
  }

  /** extend: önceki kareyle arasındaki aralık da seçilir. */
  activate({ layerId = this.layerId, frame = this.frameIndex, extend = false }): void {
    const position = { layerId, frame, anchor: extend ? this.#position.anchor : frame }
    if (layerId !== this.layerId || frame !== this.frameIndex) this.commitFloating()
    this.#setPosition(position)
    this.onChange?.()
  }

  selectFrames(from: number, to: number): void {
    this.commitFloating()
    this.#setPosition({ ...this.#position, frame: from, anchor: to })
    this.onChange?.()
  }

  #setPosition({ layerId, frame, anchor }: Position): void {
    const last = this.sprite.frames.length - 1
    this.#position = {
      layerId: findLayer(this.sprite.layers, layerId) ? layerId : celLayers(this.sprite.layers).at(-1)!.id,
      frame: Math.min(frame, last),
      anchor: Math.min(anchor, last),
    }
    this.#positions.set(this.history.current.id, this.#position)
  }

  /** Etkin katmana neden çizilemediği; çizilebiliyorsa null. */
  get drawingObstacle(): MessageKey | null {
    const path = layerPath(this.sprite.layers, this.layerId)
    const layer = path[path.length - 1]
    if (path.some(({ locked }) => locked)) return 'notice.locked'
    if (path.some(({ visible }) => !visible)) return 'notice.hidden'
    if (layer.type === 'group') return 'notice.group'
    return isReference(layer) ? 'notice.reference' : null
  }

  /** Taşı aracı grupları da taşır, ama arka planı taşıyamaz. */
  get movingObstacle(): MessageKey | null {
    const { layer, drawingObstacle } = this
    if (layer.type === 'image' && layer.background) return 'notice.background'
    return drawingObstacle && ['notice.group', 'notice.reference'].includes(drawingObstacle) ? null : drawingObstacle
  }

  // --- Simetri ---

  /** Simetri eksenlerinin kesiştiği nokta; null ise sprite'ın ortası. */
  get symmetryCenter(): Point | null {
    return this.#symmetryCenter
  }

  set symmetryCenter(center: Point | null) {
    this.#symmetryCenter = center
    this.onChange?.()
  }

  // --- Seçili karo ---

  /** Karolarla çizerken kullanılacak hücre; çevirme bilgisiyle birlikte. Karo yoksa 0. */
  get tile(): number {
    const { layer, sprite } = this
    if (layer.type !== 'tilemap') return 0
    return tileId(this.#tile) < tileCount(getTileset(sprite, layer.tilesetId)) ? this.#tile : 0
  }

  set tile(cell: number) {
    this.#tile = cell
    this.onChange?.()
  }

  /** Haritadan alınan çok karolu fırça. */
  get tileBrush(): BrushImage | null {
    return this.#tileBrush
  }

  set tileBrush(brush: BrushImage | null) {
    this.#tileBrush = brush
    this.onChange?.()
  }

  // --- Seçili slice ---

  get slice(): Slice | null {
    return this.sprite.slices.find(({ id }) => id === this.#sliceId) ?? null
  }

  set sliceId(id: number | null) {
    if (id === this.#sliceId) return
    this.#sliceId = id
    this.onChange?.()
  }

  // --- Paletteki seçim ---

  /** Paletteki seçili sıralar; iki uç dahil. */
  get paletteRange(): { from: number; to: number } | null {
    const selected = this.#paletteSelection
    const last = this.sprite.palette.length - 1
    if (!selected || Math.min(selected.index, selected.anchor) > last) return null
    return { from: Math.min(selected.index, selected.anchor), to: Math.min(last, Math.max(selected.index, selected.anchor)) }
  }

  /** extend: önceki renkle arasındakiler de seçilir. */
  selectColors(index: number, extend = false): void {
    this.#paletteSelection = { index, anchor: extend ? (this.#paletteSelection?.anchor ?? index) : index }
    this.onChange?.()
  }

  // --- İçerik ---

  get sprite(): Sprite {
    return this.history.current.state
  }

  /** Ekranda gösterilecek hâl: önizleme veya yüzen parça varsa onlarla birlikte. */
  get visibleSprite(): Sprite {
    return this.#preview ?? this.#floating?.sprite ?? this.sprite
  }

  /** Bir pencerede ayar denenirken gösterilen geçici sonuç. */
  set preview(sprite: Sprite | null) {
    this.#preview = sprite
    this.onChange?.()
  }

  get floating(): FloatingPiece | null {
    return this.#floating
  }

  float(floating: FloatingPiece): void {
    this.commitFloating()
    this.#floating = floating
    this.onChange?.()
  }

  floatingChanged(): void {
    this.onChange?.()
  }

  commitFloating(): void {
    const floating = this.#floating
    if (!floating) return
    this.#floating = null
    if (floating.isMoved) this.#push(floating.label, floating.sprite)
    this.onChange?.()
  }

  cancelFloating(): boolean {
    if (!this.#floating) return false
    this.#floating = null
    this.onChange?.()
    return true
  }

  /**
   * Değişikliği geçmişe tek adım olarak ekler. Hiçbir şey değişmediyse adım eklenmez.
   * go, değişiklikten sonra geçilecek katman ve karedir. Art arda aynı merge ile gelen
   * değişiklikler, araları bir saniyeyi geçmiyorsa tek adımda toplanır.
   */
  apply(
    label: string,
    change: (sprite: Sprite) => Sprite,
    { merge = null, ...go }: { layerId?: LayerId; frame?: number; merge?: string | null } = {},
  ): boolean {
    this.commitFloating()
    const next = change(this.sprite)
    if (next === this.sprite) return false
    if (merge !== null && merge === this.#mergeKey && Date.now() - this.#mergedAt < 1000 && !this.history.canRedo) this.history.amend(next)
    else this.#push(label, next, go)
    this.#mergeKey = merge
    this.#mergedAt = Date.now()
    this.onChange?.()
    return true
  }

  #push(label: string, state: Sprite, { layerId = this.layerId, frame }: { layerId?: LayerId; frame?: number } = {}): void {
    this.#mergeKey = null
    const group = this.#group
    if (group && group.stepId === this.history.current.id) this.history.amend(state)
    else this.history.push(group?.label ?? label, state)
    if (group) group.stepId = this.history.current.id
    this.#setPosition({ layerId, frame: frame ?? this.#position.frame, anchor: frame ?? this.#position.anchor })
  }

  /** Bundan sonraki bütün değişiklikler, grup bitene kadar geçmişte tek adım olur. */
  beginGroup(label: string): void {
    this.commitFloating()
    this.#group = { label, startId: this.history.current.id, stepId: null }
  }

  /** keep false ise gruptaki değişiklikler geri alınır ve geçmişten silinir. */
  endGroup(keep: boolean): void {
    if (keep) this.commitFloating()
    else this.cancelFloating()
    const group = this.#group
    this.#group = null
    if (!group || keep || group.stepId === null) return
    this.goTo(group.startId)
    this.history.drop(group.stepId)
  }

  get canUndo(): boolean {
    return this.#floating !== null || this.history.canUndo
  }

  /** Henüz yerine bırakılmamış parça varsa yalnızca ondan vazgeçer. */
  undo(): boolean {
    return this.cancelFloating() || this.#jump(() => this.history.undo())
  }

  redo(): boolean {
    this.commitFloating()
    return this.#jump(() => this.history.redo())
  }

  goTo(historyId: number): boolean {
    this.commitFloating()
    return this.#jump(() => this.history.goTo(historyId))
  }

  #jump(move: () => boolean): boolean {
    if (!move()) return false
    this.#mergeKey = null
    this.#setPosition(this.#positions.get(this.history.current.id) ?? this.#position)
    this.onChange?.()
    return true
  }
}

const MAX_CLOSED = 10

/** Açık dosyaların tümü. Arayüzü tanımaz; Lua ve komut satırı da bunu kullanacak. */
export class Workspace {
  #documents: readonly SpriteDocument[] = []
  #active: SpriteDocument | null = null
  #closed: readonly SpriteDocument[] = []
  #nextId = 1
  #version = 0
  #historyLimit = DEFAULT_HISTORY_LIMIT
  readonly #listeners = new Set<() => void>()
  #groupLabel: string | null = null

  get documents(): readonly SpriteDocument[] {
    return this.#documents
  }

  get active(): SpriteDocument | null {
    return this.#active
  }

  /** Yeniden açılabilecek dosyalar; en son kapanan sonda. */
  get closed(): readonly SpriteDocument[] {
    return this.#closed
  }

  /** Her değişiklikte artar. */
  get version(): number {
    return this.#version
  }

  set historyLimit(limit: number) {
    this.#historyLimit = limit
    for (const document of this.#documents) document.history.limit = limit
  }

  /** work süresince her belgedeki değişiklikler tek adımda toplanır; hata çıkarsa hepsi geri alınır. */
  async group(label: string, work: () => Promise<void>): Promise<void> {
    this.#groupLabel = label
    for (const document of this.#documents) document.beginGroup(label)
    let isDone = false
    try {
      await work()
      isDone = true
    } finally {
      this.#groupLabel = null
      for (const document of this.#documents) document.endGroup(isDone)
    }
  }

  open(sprite: Sprite, label: string, file: FileInfo | null = null): SpriteDocument {
    const document = new SpriteDocument(this.#nextId++, sprite, label, file, this.#historyLimit)
    this.#add(document)
    return document
  }

  #add(document: SpriteDocument): void {
    document.onChange = () => this.#notify()
    if (this.#groupLabel !== null) document.beginGroup(this.#groupLabel)
    this.#documents = [...this.#documents, document]
    this.#active = document
    this.#notify()
  }

  /** Son kapanan dosyayı geçmişiyle birlikte geri getirir. */
  reopen(): boolean {
    const document = this.#closed.at(-1)
    if (!document) return false
    this.#closed = this.#closed.slice(0, -1)
    this.#add(document)
    return true
  }

  activate(id: number): void {
    const document = this.#documents.find((item) => item.id === id)
    if (!document || document === this.#active) return
    this.#active?.commitFloating()
    this.#active = document
    this.#notify()
  }

  /** Sekmeyi, taşınmadan önceki sıraya göre target'ın önüne alır. */
  move(id: number, target: number): void {
    const from = this.#documents.findIndex((item) => item.id === id)
    if (from < 0 || target === from || target === from + 1 || target < 0 || target > this.#documents.length) return
    this.#documents = this.#documents.toSpliced(from, 1).toSpliced(target > from ? target - 1 : target, 0, this.#documents[from])
    this.#notify()
  }

  /** Etkin dosya kapanırsa yanındaki dosya etkinleşir. */
  close(id: number): void {
    const index = this.#documents.findIndex((item) => item.id === id)
    if (index < 0) return
    const closed = this.#documents[index]
    closed.commitFloating()
    closed.onChange = null
    this.#closed = [...this.#closed, closed].slice(-MAX_CLOSED)
    this.#documents = this.#documents.filter((item) => item !== closed)
    if (this.#active === closed) {
      this.#active = this.#documents[Math.min(index, this.#documents.length - 1)] ?? null
    }
    this.#notify()
  }

  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener)
    return () => this.#listeners.delete(listener)
  }

  #notify(): void {
    this.#version++
    for (const listener of this.#listeners) listener()
  }
}
