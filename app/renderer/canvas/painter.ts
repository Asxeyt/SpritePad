import { brushPixels, type Brush } from '../../../core/brush'
import type { Placement } from '../../../core/floating'
import type { Point, Rect } from '../../../core/geometry'
import type { Mask } from '../../../core/mask'
import type { SliceKey } from '../../../core/sprite'
import type { StretchedView } from '../../../core/view'
import type { Settings } from '../../../settings'
import type { ReferencePicture, SpriteSurface } from './surfaces'
import { handlePoints } from './transform-box'

/** Onion skin: komşu bir karenin soluk görüntüsü. */
export interface Ghost {
  readonly surface: SpriteSurface
  /** null: kendi renkleriyle */
  readonly tint: string | null
  /** 0-1 */
  readonly opacity: number
}

export interface Scene {
  readonly surface: SpriteSurface
  /** En uzaktaki kare ilk sırada. */
  readonly ghosts: readonly Ghost[]
  /** Arka plan katmanı komşu kareleri örteceği için onlar üstte çizilir. */
  readonly ghostsInFront: boolean
  readonly view: StretchedView
  readonly pixelRatio: number
  readonly settings: Settings
  /** Fırça önizlemesi: imlecin üzerinde olduğu piksel. */
  readonly cursor: { point: Point; brush: Brush; /** Karolarla çizerken bir hücrenin yeri ve boyu */ cell?: Rect } | null
  /** İlk karonun yeri ve boyu; karo katmanı seçili değilse null. */
  readonly tileGrid: Rect | null
  readonly slices: readonly (SliceKey & { readonly name: string; readonly color: string; readonly isSelected: boolean })[]
  readonly selection: Mask | null
  readonly references: readonly ReferencePicture[]
  readonly symmetryCenter: Point | null
  /** Boyutlandırma kutusu. */
  readonly box: Placement | null
}

export function paintScene(context: CanvasRenderingContext2D, scene: Scene): void {
  const { surface, view, pixelRatio, settings } = scene
  const { width: columns, height: rows } = surface.canvas
  const { width: screenWidth, height: screenHeight } = context.canvas
  // Buradan sonra her şey ekran noktası cinsindendir.
  const grid: Grid = {
    left: Math.round(view.x * pixelRatio), top: Math.round(view.y * pixelRatio),
    scaleX: view.scaleX * pixelRatio, scaleY: view.scaleY * pixelRatio,
  }
  const { scaleX, scaleY } = grid

  context.setTransform(1, 0, 0, 1, 0, 0)
  context.clearRect(0, 0, screenWidth, screenHeight)

  const { tiledX, tiledY, symmetryX, symmetryY } = settings.editor
  // Döşemede sprite'ın çevresine kopyaları dizilir; çizim kenardan kenara sürer.
  for (const row of tiledY ? [-1, 0, 1] : [0]) {
    for (const column of tiledX ? [-1, 0, 1] : [0]) {
      paintSprite({ ...grid, left: grid.left + Math.round(column * columns * scaleX), top: grid.top + Math.round(row * rows * scaleY) })
    }
  }
  context.strokeStyle = '#000'
  context.lineWidth = 1
  context.strokeRect(grid.left - 0.5, grid.top - 0.5, columns * scaleX + 1, rows * scaleY + 1)

  const center = scene.symmetryCenter ?? { x: columns / 2, y: rows / 2 }
  if (symmetryX) paintAxis(Math.round(grid.left + center.x * scaleX), null)
  if (symmetryY) paintAxis(null, Math.round(grid.top + center.y * scaleY))
  for (const slice of scene.slices) paintSlice(context, slice, grid, pixelRatio)
  if (scene.selection) paintSelection(context, scene.selection, grid, pixelRatio)
  if (scene.box) paintBox(context, scene.box, view, pixelRatio)
  if (scene.cursor) {
    const { cell } = scene.cursor
    const area: Grid = cell
      ? { left: grid.left + cell.x * scaleX, top: grid.top + cell.y * scaleY, scaleX: scaleX * cell.width, scaleY: scaleY * cell.height }
      : grid
    paintBrushOutline(context, scene.cursor, area, Math.max(1, Math.round(pixelRatio)))
  }

  /** Simetri ekseni; her zeminde görünsün diye beyaz üstüne siyah kesik çizgi. */
  function paintAxis(x: number | null, y: number | null): void {
    context.save()
    context.lineWidth = Math.max(1, Math.round(pixelRatio))
    for (const [color, dash] of [['#fff', []], ['#000', [4 * pixelRatio, 4 * pixelRatio]]] as const) {
      context.strokeStyle = color
      context.setLineDash([...dash])
      context.beginPath()
      context.moveTo(x ?? 0, y ?? 0)
      context.lineTo(x ?? screenWidth, y ?? screenHeight)
      context.stroke()
    }
    context.restore()
  }

  function paintSprite({ left, top }: Grid): void {
    // Yalnızca ekranda görünen pikseller çizilir.
    const firstColumn = Math.max(0, Math.floor(-left / scaleX))
    const firstRow = Math.max(0, Math.floor(-top / scaleY))
    const lastColumn = Math.min(columns, Math.ceil((screenWidth - left) / scaleX))
    const lastRow = Math.min(rows, Math.ceil((screenHeight - top) / scaleY))
    if (firstColumn >= lastColumn || firstRow >= lastRow) return
    const x = left + firstColumn * scaleX
    const y = top + firstRow * scaleY
    const width = (lastColumn - firstColumn) * scaleX
    const height = (lastRow - firstRow) * scaleY

    context.fillStyle = checkerPattern(context, settings, pixelRatio)
    context.translate(left, top)
    context.fillRect(x - left, y - top, width, height)
    context.setTransform(1, 0, 0, 1, 0, 0)

    const references = (isInFront: boolean): void => {
      const pictures = scene.references.filter((item) => item.isInFront === isInFront)
      if (pictures.length === 0) return
      context.save()
      context.beginPath()
      context.rect(x, y, width, height)
      context.clip()
      context.imageSmoothingEnabled = true
      context.imageSmoothingQuality = 'high'
      for (const { image, bounds, opacity } of pictures) {
        context.globalAlpha = opacity
        context.drawImage(image, left + bounds.x * scaleX, top + bounds.y * scaleY, bounds.width * scaleX, bounds.height * scaleY)
      }
      context.restore()
    }
    references(false)

    // Küçültülmüş görüntüde yumuşatma olmazsa tek piksellik çizgiler kaybolur.
    context.imageSmoothingEnabled = Math.min(scaleX, scaleY) < 1
    context.imageSmoothingQuality = 'high'
    const draw = (image: CanvasImageSource): void =>
      context.drawImage(
        image,
        firstColumn, firstRow, lastColumn - firstColumn, lastRow - firstRow,
        x, y, width, height,
      )
    if (scene.ghostsInFront) draw(surface.canvas)
    for (const ghost of scene.ghosts) {
      context.globalAlpha = ghost.opacity
      draw(ghost.tint ? tinted(ghost.surface.canvas, ghost.tint) : ghost.surface.canvas)
    }
    context.globalAlpha = 1
    if (!scene.ghostsInFront) draw(surface.canvas)
    references(true)

    const lines = (cellWidth: number, cellHeight: number, color: string, opacity: number, startX = 0, startY = 0): void => {
      // Çizgiler birbirine girecek kadar sıksa hiç çizilmez.
      if (cellWidth * scaleX < 3 || cellHeight * scaleY < 3) return
      context.fillStyle = color
      context.globalAlpha = opacity / 100
      for (let column = startX + Math.ceil((firstColumn + 1 - startX) / cellWidth) * cellWidth; column < lastColumn; column += cellWidth) {
        context.fillRect(Math.round(left + column * scaleX), y, 1, height)
      }
      for (let row = startY + Math.ceil((firstRow + 1 - startY) / cellHeight) * cellHeight; row < lastRow; row += cellHeight) {
        context.fillRect(x, Math.round(top + row * scaleY), width, 1)
      }
      context.globalAlpha = 1
    }
    if (settings.showPixelGrid && view.zoom >= settings.pixelGridMinZoom) {
      lines(1, 1, settings.pixelGridColor, settings.pixelGridOpacity)
    }
    if (settings.showGrid) {
      lines(settings.gridWidth, settings.gridHeight, settings.gridColor, settings.gridOpacity)
    }
    if (scene.tileGrid) {
      const { x: startX, y: startY, width: tileWidth, height: tileHeight } = scene.tileGrid
      lines(tileWidth, tileHeight, settings.tileGridColor, settings.tileGridOpacity, startX, startY)
    }
  }
}

/** Sprite'ın sol üst köşesi ve bir pikselinin boyu; ekran noktasıyla. */
interface Grid {
  readonly left: number
  readonly top: number
  readonly scaleX: number
  readonly scaleY: number
}

let tintCanvas: OffscreenCanvas | null = null

/** Görüntünün, biçimi korunup rengi büyük ölçüde değiştirilmiş hâli. Sonraki çağrıya kadar geçerlidir. */
function tinted(image: HTMLCanvasElement, color: string): OffscreenCanvas {
  const { width, height } = image
  if (tintCanvas?.width !== width || tintCanvas.height !== height) tintCanvas = new OffscreenCanvas(width, height)
  const context = tintCanvas.getContext('2d')!
  context.globalCompositeOperation = 'copy'
  context.globalAlpha = 1
  context.drawImage(image, 0, 0)
  context.globalCompositeOperation = 'source-atop'
  context.globalAlpha = 0.7
  context.fillStyle = color
  context.fillRect(0, 0, width, height)
  return tintCanvas
}

/** Seçimin sınır çizgileri; her maske için bir kez hesaplanır. */
const edgesOf = new WeakMap<Mask, readonly (readonly [x0: number, y0: number, x1: number, y1: number])[]>()

function maskEdges(mask: Mask) {
  const cached = edgesOf.get(mask)
  if (cached) return cached
  const { x: left, y: top, width, height } = mask.bounds
  const edges: [number, number, number, number][] = []
  // Aynı doğrultudaki komşu kenarlar tek çizgide birleşir.
  const scan = (lines: number, length: number, isEdge: (line: number, at: number) => boolean, add: (line: number, from: number, to: number) => void): void => {
    for (let line = 0; line <= lines; line++) {
      let start = -1
      for (let at = 0; at <= length; at++) {
        const edge = at < length && isEdge(line, at)
        if (edge && start < 0) start = at
        if (!edge && start >= 0) {
          add(line, start, at)
          start = -1
        }
      }
    }
  }
  scan(height, width, (y, x) => mask.has(left + x, top + y) !== mask.has(left + x, top + y - 1),
    (y, from, to) => edges.push([left + from, top + y, left + to, top + y]))
  scan(width, height, (x, y) => mask.has(left + x, top + y) !== mask.has(left + x - 1, top + y),
    (x, from, to) => edges.push([left + x, top + from, left + x, top + to]))
  edgesOf.set(mask, edges)
  return edges
}

/** Yürüyen çizgiler: siyah zemin üzerinde kayan beyaz kesikler; her renkte görünür. */
function paintSelection(
  context: CanvasRenderingContext2D, mask: Mask, { left, top, scaleX, scaleY }: Grid, pixelRatio: number,
): void {
  const path = new Path2D()
  for (const [x0, y0, x1, y1] of maskEdges(mask)) {
    path.moveTo(left + Math.round(x0 * scaleX) + 0.5, top + Math.round(y0 * scaleY) + 0.5)
    path.lineTo(left + Math.round(x1 * scaleX) + 0.5, top + Math.round(y1 * scaleY) + 0.5)
  }
  context.save()
  context.lineWidth = Math.max(1, Math.round(pixelRatio))
  context.strokeStyle = '#000'
  context.stroke(path)
  context.strokeStyle = '#fff'
  const dash = 4 * pixelRatio
  context.setLineDash([dash, dash])
  context.lineDashOffset = -Math.floor(performance.now() / 120) * pixelRatio
  context.stroke(path)
  context.restore()
}

/** Slice'ın çerçevesi, adı, 9 parça çizgileri ve dayanak noktası. */
function paintSlice(
  context: CanvasRenderingContext2D, { bounds, center, pivot, name, color, isSelected }: Scene['slices'][number],
  { left, top, scaleX, scaleY }: Grid, pixelRatio: number,
): void {
  const line = Math.max(1, Math.round(pixelRatio)) * (isSelected ? 2 : 1)
  const x = left + Math.round(bounds.x * scaleX)
  const y = top + Math.round(bounds.y * scaleY)
  const width = Math.round(bounds.width * scaleX)
  const height = Math.round(bounds.height * scaleY)
  context.save()
  context.strokeStyle = color
  context.fillStyle = color
  context.globalAlpha = isSelected ? 0.18 : 0.08
  context.fillRect(x, y, width, height)
  context.globalAlpha = 1
  context.lineWidth = line
  context.strokeRect(x + line / 2, y + line / 2, width - line, height - line)
  if (center) {
    context.setLineDash([4 * pixelRatio, 3 * pixelRatio])
    context.beginPath()
    for (const column of [center.x, center.x + center.width]) {
      context.moveTo(x + Math.round(column * scaleX), y)
      context.lineTo(x + Math.round(column * scaleX), y + height)
    }
    for (const row of [center.y, center.y + center.height]) {
      context.moveTo(x, y + Math.round(row * scaleY))
      context.lineTo(x + width, y + Math.round(row * scaleY))
    }
    context.stroke()
    context.setLineDash([])
  }
  if (pivot) {
    const [px, py] = [x + Math.round(pivot.x * scaleX), y + Math.round(pivot.y * scaleY)]
    for (const [style, size] of [['#fff', 5], [color, 3.5]] as const) {
      context.fillStyle = style
      context.beginPath()
      context.arc(px, py, size * pixelRatio, 0, Math.PI * 2)
      context.fill()
    }
  }
  // Ad, kutuya sığıyorsa sol üst köşede yazar.
  const size = 11 * pixelRatio
  context.font = `600 ${size}px system-ui, sans-serif`
  const textWidth = context.measureText(name).width + 8 * pixelRatio
  if (textWidth <= width && height >= size * 1.5) {
    context.fillStyle = color
    context.fillRect(x, y, textWidth, size * 1.5)
    context.fillStyle = '#000'
    context.textBaseline = 'middle'
    context.fillText(name, x + 4 * pixelRatio, y + size * 0.8)
  }
  context.restore()
}

function paintBox(context: CanvasRenderingContext2D, box: Placement, view: StretchedView, pixelRatio: number): void {
  const size = 4 * pixelRatio
  for (const { point } of handlePoints(box, view)) {
    const x = Math.round(point.x * pixelRatio)
    const y = Math.round(point.y * pixelRatio)
    context.fillStyle = '#000'
    context.fillRect(x - size - pixelRatio, y - size - pixelRatio, (size + pixelRatio) * 2, (size + pixelRatio) * 2)
    context.fillStyle = '#fff'
    context.fillRect(x - size, y - size, size * 2, size * 2)
  }
}

let cachedPattern: { key: string; pattern: CanvasPattern } | null = null

function checkerPattern(
  context: CanvasRenderingContext2D,
  { checkerSize, checkerLight, checkerDark }: Settings,
  pixelRatio: number,
): CanvasPattern {
  const size = Math.max(1, Math.round(checkerSize * pixelRatio))
  const key = `${size}${checkerLight}${checkerDark}`
  if (cachedPattern?.key === key) return cachedPattern.pattern
  const tile = new OffscreenCanvas(size * 2, size * 2)
  const paint = tile.getContext('2d')!
  paint.fillStyle = checkerLight
  paint.fillRect(0, 0, size * 2, size * 2)
  paint.fillStyle = checkerDark
  paint.fillRect(size, 0, size, size)
  paint.fillRect(0, size, size, size)
  const pattern = context.createPattern(tile, 'repeat')!
  cachedPattern = { key, pattern }
  return pattern
}

/** Fırçanın kapladığı alanın dış sınırı: içte siyah, dışta beyaz çizgi. Böylece her zeminde görünür. */
function paintBrushOutline(
  context: CanvasRenderingContext2D,
  { point, brush }: { point: Point; brush: Brush },
  { left, top, scaleX, scaleY }: Grid,
  line: number,
): void {
  const pixels = brushPixels(brush)
  const covered = new Set(pixels.map(({ x, y }) => `${x},${y}`))
  const edgeX = (x: number): number => left + Math.round((point.x + x) * scaleX)
  const edgeY = (y: number): number => top + Math.round((point.y + y) * scaleY)

  const paint = (color: string, outset: number): void => {
    context.fillStyle = color
    for (const { x, y } of pixels) {
      const x0 = edgeX(x) - outset
      const y0 = edgeY(y) - outset
      const x1 = edgeX(x + 1) + outset
      const y1 = edgeY(y + 1) + outset
      if (!covered.has(`${x},${y - 1}`)) context.fillRect(x0, y0, x1 - x0, line)
      if (!covered.has(`${x},${y + 1}`)) context.fillRect(x0, y1 - line, x1 - x0, line)
      if (!covered.has(`${x - 1},${y}`)) context.fillRect(x0, y0, line, y1 - y0)
      if (!covered.has(`${x + 1},${y}`)) context.fillRect(x1 - line, y0, line, y1 - y0)
    }
  }
  paint('#fff', line)
  paint('#000', 0)
}
