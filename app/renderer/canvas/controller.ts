import { floatPiece, floatSelection } from '../../../commands/edit'
import { activeLens } from '../../../commands/lens'
import { activeBrush, type Tool } from '../../../core/editor'
import { dragPlacement, floatCopy, type FloatingPiece, type Handle, type Placement } from '../../../core/floating'
import type { Brush } from '../../../core/brush'
import type { Point } from '../../../core/geometry'
import type { SelectionMode } from '../../../core/mask'
import { MoveGesture, moveLayerContent } from '../../../core/move'
import { colorAt } from '../../../core/render'
import { beginSelection, SELECTION_TOOLS, type SelectionTool } from '../../../core/selection-tools'
import type { Sprite } from '../../../core/sprite'
import {
  beginGesture, usesBrush, usesInk, type DrawingTool, type DrawOptions, type Gesture, type Modifiers,
} from '../../../core/tools'
import { stretchView, toSpritePoint, toSpritePosition, type StretchedView } from '../../../core/view'
import { colorToCell, gestureThrough, tileOptions, type Lens } from '../../../core/tilemap'
import { tileId } from '../../../core/tileset'
import type { SpriteDocument } from '../../../core/workspace'
import { shortcutsOf, type Settings } from '../../../settings'
import { isModifierKey, type CanvasKey } from '../../../settings/canvas-keys'
import { isHeld, keyName } from '../held-keys'
import { isTextField, shortcutOf } from '../keyboard'
import {
  interaction, isModalOpen, pointer, runCommand, runner, setView, setViewport, showNotice, updateEditor, useSettings, useUi, useViews,
  viewKey, workspace, zoomStep,
} from '../store'
import { activatePane, useEditors } from '../editors'
import { frameShown, isPlaying, stopPlayback, usePlayer } from '../player'
import { paintScene, type Ghost, type Scene } from './painter'
import { liveSprites, referencesOf, surfacesOf } from './surfaces'
import { nextSliceName, sliceColor } from '../../../commands/slices'
import { toHex } from '../../../core/hsv'
import { sliceAt, SliceGesture, sliceUnder } from '../../../core/slices'
import { handleAt, handleCursor } from './transform-box'
import { WheelReader } from './wheel'

const BUTTON = { left: 0, middle: 1, right: 2, penEraser: 5 }

type Action =
  | {
      type: 'draw'
      tool: DrawingTool | SelectionTool | 'move' | 'slice'
      gesture: Gesture
      last: Point
      usesSecondary?: boolean
      /** Çok tıklamalı araç, sonraki tıklamayı bekliyor. */
      isWaiting?: boolean
      /** Shift seçime eklemek için basıldıysa, bırakılana kadar şekli kareye zorlamaz. */
      ignoresShift?: boolean
    }
  | { type: 'float'; floating: FloatingPiece; handle: Handle; start: Placement; from: Point; last: Point; clears: boolean }
  | { type: 'pan'; last: Point }
  | { type: 'pick'; slot: 'primary' | 'secondary' }

/** Tuş basılıyken yandaki tuvale geçince orada süren araçlar */
const CROSSING_TOOLS: readonly string[] = ['pencil', 'eraser', 'replaceColor', 'spray', 'shade', 'blur', 'smudge', 'jumble']

type ClientPoint = Pick<MouseEvent, 'clientX' | 'clientY'>

const isInside = (element: Element, { clientX, clientY }: ClientPoint): boolean => {
  const { left, top, right, bottom } = element.getBoundingClientRect()
  return clientX >= left && clientX < right && clientY >= top && clientY < bottom
}

const isSelectionTool = (tool: Tool): tool is SelectionTool => SELECTION_TOOLS.some((item) => item === tool)
const samePoint = (a: Point | null, b: Point | null): boolean => a?.x === b?.x && a?.y === b?.y

/** Tuvalin fare, kalem ve klavye davranışı ile çizimi. React'in dışında çalışır. */
export class CanvasController {
  static readonly #all = new Map<Element | null, CanvasController>()

  readonly #canvas: HTMLCanvasElement
  readonly #context: CanvasRenderingContext2D
  readonly #document: SpriteDocument
  readonly #paneId: number
  readonly #viewKey: string
  readonly #wheel = new WheelReader()
  readonly #cleanup = new AbortController()
  readonly #unsubscribe: (() => void)[]
  readonly #resize = new ResizeObserver(() => this.#measure())

  #action: Action | null = null
  /** Hareketi başlatan aygıt. Kalemle çizerken kıpırdayan fare çizgiye karışmaz. */
  #activePointer: number | null = null
  /** Çizerken imlecin son yeri */
  #client: ClientPoint = { clientX: 0, clientY: 0 }
  /** İmlecin altındaki sprite pikseli; imleç tuvalde değilse null. */
  #hover: Point | null = null
  /** Shift ile düz çizginin başlayacağı nokta. */
  #lastPoint: Point | null = null
  #linePreview: Sprite | null = null
  #isPanning = false
  #redraw = 0
  /** Seçim çizgisinin yürümesi için. */
  #antsTimer = 0
  /** Basılı tuttukça çalışan araçlar (sprey) için. */
  #ticking = 0

  constructor(canvas: HTMLCanvasElement, document: SpriteDocument, paneId: number) {
    this.#canvas = canvas
    this.#context = canvas.getContext('2d')!
    this.#document = document
    this.#paneId = paneId
    this.#viewKey = viewKey(paneId, document.id)
    CanvasController.#all.set(canvas, this)

    const { signal } = this.#cleanup
    const on = <Type extends keyof HTMLElementEventMap>(
      type: Type,
      listener: (event: HTMLElementEventMap[Type]) => void,
    ): void => canvas.addEventListener(type, listener, { signal, passive: false })
    on('pointerdown', (event) => this.#press(event))
    on('pointermove', (event) => this.#move(event))
    on('pointerup', (event) => this.#release(event))
    // Tablet sürücüsü hareketi yarıda kesebilir; o ana kadar çizilen korunur.
    on('pointercancel', (event) => this.#release(event))
    on('pointerleave', () => this.#leave())
    on('wheel', (event) => this.#scroll(event))
    on('dblclick', () => {
      if (this.#sliceBox && !this.#action) runCommand('slice.properties')
    })
    on('contextmenu', (event) => event.preventDefault())
    window.addEventListener('keydown', (event) => this.#keyDown(event), { signal, capture: true })
    window.addEventListener('keyup', (event) => this.#keyUp(event), { signal, capture: true })
    window.addEventListener('blur', () => this.#releaseKeys(), { signal })

    this.#unsubscribe = [
      workspace.subscribe(() => this.#invalidate()),
      useSettings.subscribe(() => this.#invalidate()),
      useViews.subscribe(() => this.#invalidate()),
      usePlayer.subscribe(() => this.#invalidate()),
      // Kendi çizimini zaten gösteriyor.
      liveSprites.subscribe(() => { if (!this.#ownSprite) this.#invalidate() }),
    ]
    this.#resize.observe(canvas)
    this.#measure()
  }

  dispose(): void {
    CanvasController.#all.delete(this.#canvas)
    this.#finish()
    this.#leave()
    this.#cleanup.abort()
    this.#resize.disconnect()
    for (const unsubscribe of this.#unsubscribe) unsubscribe()
    cancelAnimationFrame(this.#redraw)
    window.clearTimeout(this.#antsTimer)
    liveSprites.set(this.#document, this, null)
  }

  // --- Çizdirme ---

  #measure(): void {
    const { clientWidth: width, clientHeight: height } = this.#canvas
    if (width === 0 || height === 0) return
    const pixelRatio = window.devicePixelRatio
    this.#canvas.width = Math.round(width * pixelRatio)
    this.#canvas.height = Math.round(height * pixelRatio)
    setViewport(this.#paneId, { width, height, pixelRatio })
    // Boyut değişince tuval silinir; boş kare görünmesin diye beklemeden çizilir.
    this.#paint()
  }

  #invalidate(): void {
    this.#redraw ||= requestAnimationFrame(() => this.#paint())
  }

  #paint(): void {
    cancelAnimationFrame(this.#redraw)
    this.#redraw = 0
    const view = this.#view
    if (!view) return
    const settings = useSettings.getState()
    const { tool } = settings.editor
    liveSprites.set(this.#document, this, this.#ownSprite)
    const sprite = this.#visibleSprite
    const surfaces = surfacesOf(this.#document)
    const frame = sprite.frames[frameShown(this.#document)] ?? sprite.frames[0]

    const showsCursor =
      settings.brushPreview && this.#hover && tool !== 'hand' && tool !== 'move' && tool !== 'slice' && !this.#isPanning && this.#action?.type !== 'pan'
    paintScene(this.#context, {
      surface: surfaces.get(sprite, frame.id),
      ghosts: isPlaying() ? [] : this.#ghosts(sprite, settings),
      ghostsInFront: sprite.layers.some((layer) => layer.type === 'image' && layer.background && layer.visible),
      view,
      pixelRatio: useViews.getState().viewports[this.#paneId].pixelRatio,
      settings,
      cursor: showsCursor
        ? this.#cursorArea(this.#hover!, settings)
        : null,
      tileGrid: settings.showTileGrid ? (this.#lens?.grid ?? null) : null,
      selection: sprite.selection,
      references: referencesOf(sprite, frame.id),
      symmetryCenter: this.#document.symmetryCenter,
      slices: this.#sliceBoxes(sprite, settings),
      box: this.#box ?? this.#sliceBox,
    })
    this.#scheduleAnts(sprite.selection !== null)

    const pans = tool === 'hand' || this.#isPanning || this.#action?.type === 'pan'
    this.#canvas.style.cursor =
      this.#action?.type === 'pan' ? 'grabbing' : pans ? 'grab' : tool === 'move' ? this.#moveCursor(view) : tool === 'slice' ? this.#sliceCursor(view) : 'crosshair'
  }

  /** Etkin katman karo haritasıysa araçların göreceği mercek. */
  get #lens(): Lens | null {
    return activeLens(runner.context, this.#document)
  }

  /** İmlecin altında fırçanın kaplayacağı yer; karolarla çalışırken hücre olarak. */
  #cursorArea(point: Point, { editor }: Settings): NonNullable<Scene['cursor']> {
    const lens = this.#lens
    const brush: Brush = !usesBrush(editor.tool) ? { size: 1, shape: 'square' }
      : lens?.mode === 'tiles' ? this.#withTileBrush(activeBrush(editor)) : activeBrush(editor)
    return lens?.mode === 'tiles' ? { point: lens.toPoint(point), brush, cell: lens.grid } : { point, brush }
  }

  #withTileBrush(brush: Brush): Brush {
    return brush.shape === 'custom' ? { ...brush, size: 1, image: this.#document.tileBrush } : brush
  }

  #ghosts(sprite: Sprite, settings: Settings): Ghost[] {
    if (!settings.showOnionSkin) return []
    const { onionBefore, onionAfter, onionTint, onionOpacity, onionBeforeColor, onionAfterColor } = settings
    const { frameIndex } = this.#document
    const ghosts: Ghost[] = []
    const add = (distance: number, count: number, color: string): void => {
      const frame = sprite.frames[frameIndex + distance]
      if (!frame) return
      const fade = 1 - (Math.abs(distance) - 1) / count
      ghosts.push({
        surface: surfacesOf(this.#document).get(sprite, frame.id), tint: onionTint ? color : null, opacity: (onionOpacity / 100) * fade,
      })
    }
    for (let i = onionAfter; i > 0; i--) add(i, onionAfter, onionAfterColor)
    for (let i = onionBefore; i > 0; i--) add(-i, onionBefore, onionBeforeColor)
    return ghosts
  }

  #scheduleAnts(isSelected: boolean): void {
    window.clearTimeout(this.#antsTimer)
    if (!isSelected || document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    this.#antsTimer = window.setTimeout(() => this.#invalidate(), 120)
  }

  /** Taşı aracında, seçimin veya yüzen parçanın çevresindeki kutu. Karolar boyutlandırılamadığı için onlarda kutu yoktur. */
  get #box(): Placement | null {
    if (this.#lens?.mode === 'tiles') return null
    if (useSettings.getState().editor.tool !== 'move' || (this.#action && this.#action.type !== 'float')) return null
    const { floating, sprite, layer } = this.#document
    if (floating) return floating.placement
    return sprite.selection && layer.type !== 'group' ? { ...sprite.selection.bounds, angle: 0 } : null
  }

  #moveCursor(view: StretchedView): string {
    const box = this.#box
    const handle = this.#action?.type === 'float' ? this.#action.handle : box && pointer.position && handleAt(box, view, pointer.position)
    return handle ? handleCursor(handle, box?.angle ?? 0) : box && this.#document.floating ? 'default' : 'move'
  }

  /** Bu bölmede süren çizimin o anki hâli. */
  get #ownSprite(): Sprite | null {
    return this.#action?.type === 'draw' ? this.#action.gesture.sprite : this.#linePreview
  }

  get #visibleSprite(): Sprite {
    return this.#ownSprite ?? liveSprites.get(this.#document) ?? this.#document.visibleSprite
  }

  get #isActive(): boolean {
    return useEditors.getState().activeId === this.#paneId
  }

  get #view(): StretchedView | undefined {
    const view = useViews.getState().views[this.#viewKey]
    return view && stretchView(view, this.#document.sprite.pixelRatio)
  }

  // --- Fare ve kalem ---

  #press(event: PointerEvent): void {
    const pending = this.#action
    if (pending?.type === 'draw' && pending.isWaiting) {
      event.preventDefault()
      const point = this.#spritePoint(event)
      if (!point) return
      pending.isWaiting = false
      this.#activePointer = event.pointerId
      pending.last = point
      if (pending.gesture.press!(point)) this.#finish()
      this.#invalidate()
      return
    }
    if (pending) return
    event.preventDefault()
    if (!this.#isActive) {
      // Başka bölmede tıklama bekleyen çizim varsa önce o biter.
      interaction.finishPending?.()
      if (interaction.isDrawing) return
      activatePane(this.#paneId)
    }
    // Görüntü değişeceği için ilk tıklama yalnızca oynatmayı durdurur.
    if (stopPlayback()) return
    this.#canvas.focus({ preventScroll: true })
    this.#canvas.setPointerCapture(event.pointerId)
    this.#activePointer = event.pointerId
    this.#track(event)
    const point = this.#hover
    if (!point) return

    const { rightButton, middleButton, editor } = useSettings.getState()
    // Mac'te Ctrl+tık, sağ tık demektir.
    const isRight =
      event.button === BUTTON.right ||
      (event.button === BUTTON.left && event.ctrlKey && useUi.getState().isMac)
    const isMiddle = event.button === BUTTON.middle
    const extra = isMiddle ? middleButton : isRight ? rightButton : null
    const usesSecondary = isMiddle || isRight
    if (this.#isPanning || isHeld('pan', event) || editor.tool === 'hand' || extra === 'pan') {
      this.#action = { type: 'pan', last: { x: event.clientX, y: event.clientY } }
    } else if (editor.tool === 'slice') {
      this.#startSlicing(point, usesSecondary)
    } else if (editor.tool === 'eyedropper' || (isHeld('pick', event) && editor.tool !== 'move' && !isSelectionTool(editor.tool))) {
      this.#action = { type: 'pick', slot: usesSecondary ? 'secondary' : 'primary' }
      this.#pick(point)
    } else if (extra === 'eyedropper') {
      this.#action = { type: 'pick', slot: 'primary' }
      this.#pick(point)
    } else if (event.button === BUTTON.left || usesSecondary || event.button === BUTTON.penEraser) {
      const erases = event.button === BUTTON.penEraser || extra === 'eraser'
      if (erases || (editor.tool !== 'move' && !isSelectionTool(editor.tool))) {
        this.#startDrawing(erases ? 'eraser' : (editor.tool as DrawingTool), point, isRight, event)
      } else if (editor.tool === 'move') {
        this.#startMoving(point, event)
      } else {
        this.#startSelecting(editor.tool, point, isRight, event)
      }
    }
    this.#invalidate()
  }

  #startSlicing(point: Point, isRight: boolean): void {
    const document = this.#document
    document.commitFloating()
    const { sprite, frameIndex, slice } = document
    const box = this.#sliceBox
    const grabbed = box ? handleAt(box, this.#view!, pointer.position!) : null
    const handle = grabbed === 'rotate' ? null : grabbed
    const under = handle && slice ? slice : sliceUnder(sprite, frameIndex, point)
    document.sliceId = under?.id ?? null
    if (isRight) {
      if (under) runCommand('slice.properties')
      return
    }
    const target = under
      ? { id: under.id, bounds: sliceAt(under, frameIndex)!.bounds, handle: handle ?? 'move' as const }
      : { name: nextSliceName(runner.context, sprite) }
    this.#action = { type: 'draw', tool: 'slice', gesture: new SliceGesture(sprite, frameIndex, point, target), last: point }
    interaction.isDrawing = true
  }

  #sliceCursor(view: StretchedView): string {
    const box = this.#sliceBox
    const handle = box && pointer.position && handleAt(box, view, pointer.position)
    if (handle && handle !== 'rotate') return handleCursor(handle, 0)
    return this.#hover && sliceUnder(this.#visibleSprite, this.#document.frameIndex, this.#hover) ? 'pointer' : 'crosshair'
  }

  /** Slice aracında, seçili slice'ın tutamaklı kutusu. */
  get #sliceBox(): Placement | null {
    const { slice, frameIndex } = this.#document
    if (useSettings.getState().editor.tool !== 'slice' || !slice) return null
    const current = this.#visibleSprite.slices.find(({ id }) => id === slice.id)
    const bounds = current && sliceAt(current, frameIndex)?.bounds
    return bounds ? { ...bounds, angle: 0 } : null
  }

  #sliceBoxes(sprite: Sprite, { editor, showSlices }: Settings): NonNullable<Scene['slices']> {
    if (editor.tool !== 'slice' && !showSlices) return []
    const { slice: selected, frameIndex } = this.#document
    return sprite.slices.flatMap((slice) => {
      const key = sliceAt(slice, frameIndex)
      return key ? [{ ...key, name: slice.name, color: toHex(sliceColor(slice)), isSelected: slice.id === selected?.id }] : []
    })
  }

  #startSelecting(tool: SelectionTool, point: Point, isRight: boolean, event: PointerEvent): void {
    const { selectionMode, tolerance, contiguous } = useSettings.getState().editor
    const mode: SelectionMode = isHeld('addSelection', event) ? 'add' : isHeld('subtractSelection', event) || isRight ? 'subtract' : selectionMode
    const { floating, sprite, layer } = this.#document
    const selection = floating?.sprite.selection ?? sprite.selection
    // Seçimin içinden sürüklemek seçili pikselleri taşır.
    if (mode === 'replace' && tool !== 'magicWand' && layer.type !== 'group' && selection?.has(point.x, point.y)) {
      this.#startMoving(point, event, true)
      return
    }
    this.#document.commitFloating()
    const lens = this.#lens
    // Karolarla çalışırken seçim ızgaraya oturur; değnek aynı karoları bulur.
    const gesture = lens?.mode === 'tiles'
      ? gestureThrough(lens, point, (target, start) => beginSelection(tool, target, mode, { tolerance: 0, contiguous }, start))
      : beginSelection(tool, this.#document.target, mode, { tolerance, contiguous }, point)
    this.#action = { type: 'draw', tool, gesture, last: point, ignoresShift: isHeld('constrain', event) && isHeld('addSelection', event) }
    interaction.isDrawing = true
  }

  /** clears: sürüklemeden bırakılırsa seçim kalkar. */
  #startMoving(point: Point, event: PointerEvent, clears = false): void {
    const document = this.#document
    const obstacle = document.sprite.selection || document.floating ? document.drawingObstacle : document.movingObstacle
    if (obstacle) return showNotice(obstacle)
    const box = clears ? null : this.#box
    const isInsidePiece = this.#lens?.mode === 'tiles' && document.floating?.sprite.selection?.has(point.x, point.y)
    const handle = box ? handleAt(box, this.#view!, pointer.position!) : isInsidePiece ? 'move' : null
    // Yüzen parçanın dışına tıklamak onu yerine bırakır.
    if (document.floating && !handle && !clears) return document.commitFloating()

    if (!document.floating && !document.sprite.selection) {
      this.#action = { type: 'draw', tool: 'move', gesture: new MoveGesture(document.target, point), last: point }
      interaction.isDrawing = true
      return
    }
    if (isHeld('copyMove', event) && (handle ?? 'move') === 'move') {
      document.commitFloating()
      const lens = this.#lens
      const { sprite, layerId, frameId } = lens?.target ?? document.target
      const copy = floatCopy(sprite, layerId, frameId)
      if (copy) floatPiece(runner.context, document, copy, lens)
    }
    const floating = floatSelection(runner.context, document)
    if (!floating) return
    const from = this.#spritePosition(event)!
    this.#action = {
      type: 'float', floating, handle: handle ?? 'move', start: floating.placement, from, last: from, clears,
    }
    interaction.isDrawing = true
  }

  #startDrawing(tool: DrawingTool, point: Point, usesSecondary: boolean, event: PointerEvent): void {
    const obstacle = this.#document.drawingObstacle
    if (obstacle) return showNotice(obstacle)
    const { ink, ramp, brush: { shape: brushShape } } = useSettings.getState().editor
    const lens = this.#lens
    if (lens?.mode === 'tiles') {
      if (['gradient', 'shade', 'blur', 'smudge'].includes(tool)) return showNotice('notice.pixelTool')
      const needsTile = !usesSecondary && tool !== 'eraser' && tool !== 'jumble' && brushShape !== 'custom'
      if (needsTile && tileId(this.#document.tile) === 0) return showNotice('notice.noTile')
    } else if (usesInk(tool) && ink === 'shading' && ramp.length < 2) return showNotice('notice.emptyRamp')
    this.#document.commitFloating()
    const isFreehand = tool === 'pencil' || tool === 'eraser' || tool === 'shade'
    const lineFrom = event.type === 'pointerdown' && isHeld('constrain', event) && isFreehand ? (this.#lastPoint ?? undefined) : undefined
    this.#linePreview = null
    const gesture = this.#beginDrawing(tool, { ...this.#drawOptions(usesSecondary), startPressure: pressureOf(event) }, point, lineFrom)
    this.#action = { type: 'draw', tool, gesture, last: point, usesSecondary }
    this.#client = event
    interaction.isDrawing = true
    if (gesture.tick) {
      this.#ticking = window.setInterval(() => {
        gesture.tick!()
        this.#invalidate()
      }, 40)
    }
  }

  /** Karo katmanında hareketi merceğin üzerinden başlatır. Karolarla çalışırken arka renk yerine boş karo sürülür. */
  #beginDrawing(tool: DrawingTool, options: DrawOptions, point: Point, lineFrom?: Point): Gesture {
    const { target, tile, tileBrush } = this.#document
    const lens = this.#lens
    if (!lens) return beginGesture(tool, target, options, point, lineFrom)
    const adapted = lens.mode === 'pixels' ? options : tileOptions(options, lens, target.sprite, options.shade === -1 ? 0 : tile, tileBrush)
    return gestureThrough(lens, point, (inner, start) => beginGesture(tool, inner, adapted, start, lineFrom && lens.toPoint(lineFrom)))
  }

  #drawOptions(usesSecondary: boolean): DrawOptions {
    const { editor } = useSettings.getState()
    const { primary, secondary, ...options } = editor
    const [color, otherColor] = usesSecondary ? [secondary, primary] : [primary, secondary]
    return {
      ...options, brush: activeBrush(editor), symmetryCenter: this.#document.symmetryCenter,
      color, otherColor, eraseColor: secondary, shade: usesSecondary ? -1 : 1,
      // Sağ tuş tersini yapar.
      shadeMode: (editor.shadeMode === 'darken') === usesSecondary ? 'lighten' : 'darken',
    }
  }

  #release(event: PointerEvent): void {
    const action = this.#action
    if (!action || event.pointerId !== this.#activePointer) return
    if (action.type === 'draw' && action.isWaiting) return
    if (action.type === 'draw' && action.gesture.release?.()) {
      action.isWaiting = true
      interaction.finishPending = () => this.#finish()
      return
    }
    this.#finish()
  }

  #move(event: PointerEvent): void {
    const action = this.#action
    const isWaiting = action?.type === 'draw' && action.isWaiting
    if (action && !isWaiting && event.pointerId !== this.#activePointer) return
    if (action?.type === 'pan') {
      const view = this.#view!
      setView(this.#viewKey, {
        ...view,
        x: view.x + event.clientX - action.last.x,
        y: view.y + event.clientY - action.last.y,
      })
      action.last = { x: event.clientX, y: event.clientY }
      return
    }
    if (action?.type === 'draw') {
      // Hızlı harekette tarayıcı ara noktaları birleştirir; eğriler köşeli olmasın diye hepsi kullanılır.
      const events = event.getCoalescedEvents()
      for (const item of events.length > 0 ? events : [event]) {
        const next = this.#neighbourAt(item, action)
        if (next) return this.#handOver(next, action, item, event)
        this.#client = item
        const point = this.#spritePoint(item)
        if (point) this.#extend(action, point, item)
      }
    }
    const before = this.#hover
    this.#track(event)
    if (action?.type === 'float') {
      action.last = this.#spritePosition(event)!
      this.#dragFloating(action, event)
      return
    }
    // Tutamağın üzerindeyken imleç değişir; bir piksel içindeki harekette de.
    if (!action && (this.#box ?? this.#sliceBox)) this.#invalidate()
    if (samePoint(before, this.#hover)) return
    if (action?.type === 'pick' && this.#hover) this.#pick(this.#hover)
    this.#updateLinePreview(isHeld('constrain', event))
    this.#invalidate()
  }

  /** Çizgi başka bir tuvalin üstüne geçtiyse o. */
  #neighbourAt(at: ClientPoint, { tool }: Action & { type: 'draw' }): CanvasController | null {
    if (!CROSSING_TOOLS.includes(tool) || this.#isPanning || CanvasController.#all.size < 2 || isInside(this.#canvas, at)) return null
    if (!useSettings.getState().strokeCrossesEditors) return null
    const next = CanvasController.#all.get(document.elementFromPoint(at.clientX, at.clientY))
    return next && next !== this ? next : null
  }

  /** Çizgi burada tuvalin kenarında biter, yandakinin kenarından sürer. */
  #handOver(next: CanvasController, action: Action & { type: 'draw' }, at: ClientPoint, event: PointerEvent): void {
    const { clientX: x, clientY: y } = this.#client
    const [dx, dy] = [at.clientX - x, at.clientY - y]
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy)))
    const path = Array.from({ length: steps + 1 }, (_, i): ClientPoint => ({ clientX: x + (dx * i) / steps, clientY: y + (dy * i) / steps }))
    const exit = path.findLast((point) => isInside(this.#canvas, point))
    const end = exit && this.#spritePoint(exit)
    if (end) this.#extend(action, end, event)
    this.#finish()

    activatePane(next.#paneId)
    next.#canvas.focus({ preventScroll: true })
    next.#canvas.setPointerCapture(event.pointerId)
    next.#activePointer = event.pointerId
    next.#track(event)
    this.#leave()
    const entry = next.#spritePoint(path.find((point) => isInside(next.#canvas, point)) ?? at)
    if (!entry) return
    next.#startDrawing(action.tool as DrawingTool, entry, action.usesSecondary ?? false, event)
    if (next.#action?.type === 'draw' && next.#hover) next.#extend(next.#action, next.#hover, event)
    next.#client = event
    next.#invalidate()
  }

  #dragFloating(action: Action & { type: 'float' }, event: MouseEvent | KeyboardEvent): void {
    action.floating.placement = dragPlacement(action.start, action.handle, action.from, action.last, modifiersOf(event))
    this.#document.floatingChanged()
  }

  #extend(action: Action & { type: 'draw' }, point: Point, event: MouseEvent | KeyboardEvent): void {
    if (!isHeld('constrain', event)) action.ignoresShift = false
    if (this.#isPanning) action.gesture.shift(point.x - action.last.x, point.y - action.last.y)
    else action.gesture.move(point, action.ignoresShift ? { ...modifiersOf(event), constrain: false } : modifiersOf(event))
    action.last = point
  }

  #finish(): void {
    window.clearInterval(this.#ticking)
    const action = this.#action
    if (!action) return
    this.#action = null
    interaction.isDrawing = false
    interaction.finishPending = null
    if (action.type === 'float' && !action.floating.isMoved) {
      // Yerinden oynamadıysa parça hiç kaldırılmamış sayılır.
      this.#document.cancelFloating()
      if (action.clears) runCommand('select.none')
    }
    if (action.type === 'draw') {
      const { sprite } = action.gesture
      const isManual = this.#lens?.mode === 'pixels' && useSettings.getState().editor.tilesetMode === 'manual'
      if (isManual && usesInk(action.tool) && sprite === this.#document.sprite) showNotice('notice.emptyCell')
      this.#document.apply(`tool.${action.tool}`, () => sprite)
      if (action.gesture instanceof SliceGesture) this.#document.sliceId = action.gesture.id
      if (action.tool === 'pencil' || action.tool === 'eraser') this.#lastPoint = action.last
    }
    this.#invalidate()
  }

  #cancel(): void {
    window.clearInterval(this.#ticking)
    const action = this.#action
    this.#action = null
    interaction.isDrawing = false
    interaction.finishPending = null
    if (action?.type === 'float') {
      action.floating.placement = action.start
      if (action.floating.isMoved) this.#document.floatingChanged()
      else this.#document.cancelFloating()
    }
    this.#invalidate()
  }

  #pick(point: Point): void {
    const { visibleSprite, frameId } = this.#document
    if (this.#action?.type !== 'pick' || !this.#contains(point)) return
    const lens = this.#lens
    if (lens?.mode === 'tiles') {
      const cell = colorToCell(colorAt(lens.target.sprite, frameId, lens.toPoint(point)))
      if (cell !== 0) this.#document.tile = cell
      return
    }
    const color = colorAt(visibleSprite, frameId, point)
    // Boş yerden saydam renk almak, kalemin çizmemesine yol açardı.
    if (color !== 0) updateEditor({ [this.#action.slot]: color })
  }

  /** Shift basılıyken, tıklanınca çizilecek düz çizgiyi önceden gösterir. */
  #updateLinePreview(isShiftHeld: boolean): void {
    const { tool } = useSettings.getState().editor
    const isFreehand = tool === 'pencil' || tool === 'eraser' || tool === 'shade'
    const previous = this.#linePreview
    this.#linePreview =
      isShiftHeld && isFreehand && !this.#action && !this.#document.floating && !this.#document.drawingObstacle && this.#hover && this.#lastPoint
        ? this.#beginDrawing(tool, this.#drawOptions(false), this.#hover, this.#lastPoint).sprite
        : null
    if (previous !== this.#linePreview) this.#invalidate()
  }

  #track(event: PointerEvent): void {
    pointer.position = this.#canvasPoint(event)
    pointer.paneId = this.#paneId
    this.#hover = this.#spritePoint(event)
    const cursor = this.#hover && this.#contains(this.#hover) ? this.#hover : null
    if (!samePoint(cursor, useUi.getState().cursor)) useUi.setState({ cursor })
  }

  #leave(): void {
    // Sürüklerken imleç tuvalin dışına çıkabilir; çizim sürer.
    if (this.#action) return
    this.#hover = null
    this.#linePreview = null
    if (pointer.paneId === this.#paneId) {
      pointer.position = null
      useUi.setState({ cursor: null })
    }
    this.#invalidate()
  }

  #canvasPoint(event: ClientPoint): Point {
    const { left, top } = this.#canvas.getBoundingClientRect()
    return { x: event.clientX - left, y: event.clientY - top }
  }

  #spritePoint(event: ClientPoint): Point | null {
    const view = this.#view
    return view ? toSpritePoint(view, this.#canvasPoint(event)) : null
  }

  #spritePosition(event: MouseEvent): Point | null {
    const view = this.#view
    return view ? toSpritePosition(view, this.#canvasPoint(event)) : null
  }

  #contains({ x, y }: Point): boolean {
    const { width, height } = this.#document.sprite
    return x >= 0 && y >= 0 && x < width && y < height
  }

  #scroll(event: WheelEvent): void {
    event.preventDefault()
    if (this.#action) return
    const { wheel } = useSettings.getState()
    const isTrackpad = this.#wheel.isTrackpad(event)
    // Dokunmatik yüzeyde iki parmakla yakınlaştırma, Ctrl basılı tekerlek olarak gelir.
    const isPinch = event.ctrlKey || isHeld('zoomWheel', event)
    if (isPinch || wheel === 'zoom' || (wheel === 'auto' && !isTrackpad)) {
      const direction = this.#wheel.zoomDirection(event, isTrackpad)
      if (direction) zoomStep(direction, { paneId: this.#paneId, documentId: this.#document.id, anchor: this.#canvasPoint(event) })
      return
    }
    const view = this.#view
    if (!view) return
    const [dx, dy] =
      isHeld('sidewaysWheel', event) && event.deltaX === 0 ? [event.deltaY, 0] : [event.deltaX, event.deltaY]
    setView(this.#viewKey, { ...view, x: view.x - Math.round(dx), y: view.y - Math.round(dy) })
  }

  // --- Basılı tutulan tuşlar ---

  #keyDown(event: KeyboardEvent): void {
    if (isTextField(event.target) || isModalOpen(useUi.getState())) return
    const { canvasKeys, editor, shortcuts } = useSettings.getState()
    const name = keyName(event)
    if (name === null) return
    const nudge = NUDGES.find(([id]) => canvasKeys[id] === name)
    if (name === canvasKeys.pan && (this.#hover || this.#action)) {
      // Odaktaki düğmeye basılmış veya kısayol çalışmış sayılmasın.
      if (!isModifierKey(name)) event.preventDefault()
      if (this.#isPanning) return
      this.#isPanning = true
      this.#invalidate()
    } else if (!this.#isActive) {
      // Diğer tuşlar yalnızca etkin bölmede çalışır; yoksa aynı iş iki kez yapılır.
      this.#modifiersChanged(event, name)
    } else if (name === canvasKeys.cancel) {
      if (name !== 'Escape' && (this.#action || this.#document.floating || this.#document.sprite.selection)) event.preventDefault()
      if (this.#action && this.#action.type !== 'pan') this.#cancel()
      else if (stopPlayback()) return
      else if (!this.#document.cancelFloating() && this.#document.sprite.selection) runCommand('select.none')
    } else if (name === canvasKeys.confirm && (event.target === this.#canvas || event.target === window.document.body) && this.#confirm()) {
      event.preventDefault()
    } else if (this.#sliceBox && !this.#action && shortcutsOf('edit.delete', shortcuts).includes(shortcutOf(event) ?? '')) {
      event.preventDefault()
      event.stopPropagation()
      runCommand('slice.delete')
    } else if (nudge && editor.tool === 'move' && !hasCommandKey(event)) {
      event.preventDefault()
      if (!this.#action) this.#nudge(nudge[1], isHeld('nudgeFast', event) ? 10 : 1)
    } else {
      this.#modifiersChanged(event, name)
    }
  }

  /** Bekleyen iş varsa tamamlar; yoksa tuş, kısayolu olduğu komuta gider. */
  #confirm(): boolean {
    if (this.#action?.type === 'draw' && this.#action.isWaiting) this.#finish()
    else if (!this.#action && this.#document.floating) this.#document.commitFloating()
    else return false
    return true
  }

  #keyUp(event: KeyboardEvent): void {
    const name = keyName(event)
    if (name === null) return
    if (this.#isPanning && name === useSettings.getState().canvasKeys.pan) {
      event.preventDefault()
      this.#isPanning = false
      this.#invalidate()
    } else {
      this.#modifiersChanged(event, name)
    }
  }

  /** Taşı aracında yön tuşları: bir piksel, hızlandıran tuşla on piksel. */
  #nudge([dx, dy]: readonly [number, number], step: number): void {
    const document = this.#document
    const hasPiece = document.floating !== null || document.sprite.selection !== null
    const obstacle = hasPiece ? document.drawingObstacle : document.movingObstacle
    if (obstacle) return showNotice(obstacle)
    if (!hasPiece) {
      document.apply('tool.move', () => moveLayerContent(document.target, dx * step, dy * step))
      return
    }
    const floating = floatSelection(runner.context, document)
    if (!floating) return
    const { placement } = floating
    floating.placement = { ...placement, x: placement.x + dx * step, y: placement.y + dy * step }
    document.floatingChanged()
  }

  /** Shift gibi bir tuşa basmak, fare kıpırdamadan da şekli günceller. */
  #modifiersChanged(event: KeyboardEvent, name: string): void {
    const { canvasKeys } = useSettings.getState()
    if (!HOLDS.some((id) => canvasKeys[id] === name)) return
    // Harf gibi bir tuşsa, tuvalin üstündeyken kısayolunun önüne geçer.
    if (!isModifierKey(name) && (this.#hover || this.#action)) event.preventDefault()
    if (this.#action?.type === 'draw') {
      if (!this.#isPanning) this.#extend(this.#action, this.#action.last, event)
      this.#invalidate()
    } else if (this.#action?.type === 'float') {
      this.#dragFloating(this.#action, event)
    } else {
      this.#updateLinePreview(isHeld('constrain', event))
    }
  }

  #releaseKeys(): void {
    this.#isPanning = false
    this.#linePreview = null
    this.#invalidate()
  }
}

const NUDGES: readonly (readonly [CanvasKey, readonly [number, number]])[] = [
  ['nudgeLeft', [-1, 0]], ['nudgeRight', [1, 0]], ['nudgeUp', [0, -1]], ['nudgeDown', [0, 1]],
]
/** Fareyle birlikte basılı tutulanlar */
const HOLDS: readonly CanvasKey[] = ['pick', 'constrain', 'fromCenter', 'addSelection', 'subtractSelection', 'copyMove', 'zoomWheel', 'sidewaysWheel']
const hasCommandKey = (event: KeyboardEvent): boolean => event.metaKey || event.ctrlKey || event.altKey

const modifiersOf = (event: MouseEvent | KeyboardEvent): Modifiers => ({
  constrain: isHeld('constrain', event),
  fromCenter: isHeld('fromCenter', event),
  pressure: event instanceof PointerEvent ? pressureOf(event) : lastPressure,
})

/** Shift gibi bir tuşa basmak, süren çizginin kalınlığını değiştirmesin. */
let lastPressure = 1

/** Farede her zaman 1. Kalemin en hafif basışı da iz bıraksın diye alt sınırı ayarlanabilir. */
function pressureOf({ pointerType, pressure }: PointerEvent): number {
  const floor = useSettings.getState().pressureFloor / 100
  lastPressure = pointerType === 'pen' ? floor + (1 - floor) * pressure : 1
  return lastPressure
}
