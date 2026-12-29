import { beforeEach, describe, expect, it } from 'vitest'
import { rgba } from '../../src/core/color'
import { PixelImage } from '../../src/core/image'
import { Mask } from '../../src/core/mask'
import { colorAt } from '../../src/core/render'
import { beginSelection } from '../../src/core/selection-tools'
import { createSprite, getCel, getImage, type Sprite } from '../../src/core/sprite'
import {
  cellToColor, colorToCell, gestureThrough, LensFloating, lensFor, mapTiles, tileOptions, turnCell, type TilemapMode, type TilesetMode,
} from '../../src/core/tilemap'
import { tileCount, tileId, tilePixel, TILE_FLIP_DIAGONAL, TILE_FLIP_X } from '../../src/core/tileset'
import { beginGesture, NO_MODIFIERS, type DrawingTool, type DrawOptions } from '../../src/core/tools'
import { decodeAseprite, encodeAseprite } from '../../src/io/aseprite'
import { activeLens } from '../../src/commands/lens'
import { floatSelection } from '../../src/commands/edit'
import { activeTileset, tilesetSheet } from '../../src/commands/tilemap'
import { fakeUi, testContext } from './helpers'

const RED = rgba(255, 0, 0)
const BLUE = rgba(0, 0, 255)
const options: DrawOptions = {
  color: RED, eraseColor: 0, brush: { size: 1, shape: 'square' }, pixelPerfect: false, tolerance: 0, contiguous: true,
}

let app: ReturnType<typeof testContext>
const doc = () => app.workspace.active!
const tileset = () => activeTileset(doc())!
const cells = (): number[][] => {
  const { sprite, layerId, frameId } = doc()
  const cel = getCel(sprite, layerId, frameId)
  if (!cel) return []
  const image = getImage(sprite, cel.imageId)
  return Array.from({ length: image.height }, (_, y) => Array.from({ length: image.width }, (_, x) => image.getPixel(x, y)))
}
const at = (x: number, y: number, sprite: Sprite = doc().sprite) => colorAt(sprite, doc().frameId, { x, y })

/** 8×8 sprite, 4×4 karolar: haritada 2×2 hücre. */
beforeEach(async () => {
  app = testContext({ ui: fakeUi() })
  app.workspace.open(createSprite({ width: 8, height: 8, colorMode: 'rgb' }, 'K'), 'command.file.new')
  await app.runner.run('tilemap.new', { name: 'Harita', tileset: 'new', width: 4, height: 4 })
})

function draw(tool: DrawingTool, points: [number, number][], mode: TilemapMode = 'pixels', tilesetMode: TilesetMode = 'auto', changes: Partial<DrawOptions> = {}): void {
  const { target, tile, tileBrush } = doc()
  const lens = lensFor(target, mode, tilesetMode)!
  const base = { ...options, ...changes }
  const adapted = mode === 'tiles' ? tileOptions(base, lens, target.sprite, tile, tileBrush) : base
  const [first, ...rest] = points.map(([x, y]) => ({ x, y }))
  const gesture = gestureThrough(lens, first, (inner, start) => beginGesture(tool, inner, adapted, start))
  for (const point of rest) gesture.move(point, NO_MODIFIERS)
  gesture.release?.()
  doc().apply('tool.pencil', () => gesture.sprite)
}

describe('piksel çizerken karolar', () => {
  it('kendiliğinden oluşur, aynı olanlar birleşir', () => {
    draw('pencil', [[0, 0]])
    expect(cells()).toEqual([[1, 0], [0, 0]])
    draw('pencil', [[4, 4]])
    expect(cells()).toEqual([[1, 0], [0, 1]])
    expect(tileCount(tileset())).toBe(2)
    expect([at(0, 0), at(4, 4), at(1, 0)]).toEqual([RED, RED, 0])
  })

  it('başka yerde kullanılmayan karo yerinde değişir, kullanılan değişmez', () => {
    draw('pencil', [[0, 0]])
    draw('pencil', [[1, 0]])
    expect(tileCount(tileset())).toBe(2)
    draw('pencil', [[4, 0], [5, 0]])
    expect(cells()[0]).toEqual([1, 1])
    draw('pencil', [[4, 1]])
    expect(cells()[0]).toEqual([1, 2])
    expect([at(0, 1), at(4, 1)]).toEqual([0, RED])
  })

  it('tamamen silinen hücre boşalır', () => {
    draw('pencil', [[0, 0]])
    draw('eraser', [[0, 0]])
    expect(cells()[0][0]).toBe(0)
  })

  it('manual: karo her yerde değişir, çevrilmiş olanlarda da doğru yere çizilir', () => {
    draw('pencil', [[0, 0], [1, 0]])
    doc().tile = (1 | TILE_FLIP_X) >>> 0
    draw('pencil', [[4, 0]], 'tiles')
    expect(cells()[0]).toEqual([1, (1 | TILE_FLIP_X) >>> 0])
    draw('pencil', [[7, 1]], 'pixels', 'manual', { color: BLUE })
    expect([at(7, 1), at(0, 1)]).toEqual([BLUE, BLUE])
    expect(tileCount(tileset())).toBe(2)
    // Boş hücreye çizilmez.
    const before = doc().sprite
    draw('pencil', [[0, 6]], 'pixels', 'manual')
    expect(at(0, 6)).toBe(0)
    expect(doc().sprite.images).toBe(before.images)
  })

  it('stack: var olan karoya dokunmaz', () => {
    draw('pencil', [[0, 0]])
    draw('pencil', [[1, 1]], 'pixels', 'stack')
    expect(cells()[0][0]).toBe(2)
    expect(tileCount(tileset())).toBe(3)
  })

  it('geri alınca karolar da geri gelir', async () => {
    draw('pencil', [[0, 0]])
    await app.runner.run('edit.undo')
    expect(tileCount(tileset())).toBe(1)
    expect(at(0, 0)).toBe(0)
  })

  it('kova, doldurma ve kenarlık da çalışır', async () => {
    draw('bucket', [[3, 3]])
    expect(cells()).toEqual([[1, 1], [1, 1]])
    app.editor.set({ primary: BLUE })
    await app.runner.run('edit.outline', { color: BLUE, place: 'inside', corners: 'square', scope: 'cel' })
    expect([at(0, 0), at(3, 3)]).toEqual([BLUE, RED])
  })
})

describe('karolarla çalışırken', () => {
  beforeEach(() => {
    draw('pencil', [[0, 0]])
    draw('pencil', [[4, 0]], 'pixels', 'auto', { color: BLUE })
  })

  it('kalem, kova ve silgi hücreleri doldurur', () => {
    doc().tile = 2
    draw('pencil', [[0, 7], [7, 7]], 'tiles')
    expect(cells()).toEqual([[1, 2], [2, 2]])
    doc().tile = 1
    draw('bucket', [[7, 7]], 'tiles')
    expect(cells()).toEqual([[1, 1], [1, 1]])
    draw('eraser', [[2, 2]], 'tiles')
    expect(cells()).toEqual([[0, 1], [1, 1]])
    expect(tileCount(tileset())).toBe(3)
  })

  it('renk karışmaz: saydam boya veya basınç karoyu bozmaz', () => {
    doc().tile = (2 | TILE_FLIP_DIAGONAL) >>> 0
    draw('pencil', [[0, 4]], 'tiles', 'auto', { antialias: true, pressure: 'opacity', startPressure: 0.3 })
    expect(cells()[1][0]).toBe((2 | TILE_FLIP_DIAGONAL) >>> 0)
    for (const cell of [0, 1, 65535, (7 | 0xe0000000) >>> 0]) expect(colorToCell(cellToColor(cell))).toBe(cell)
  })

  it('seçim ızgaraya oturur', () => {
    const lens = lensFor(doc().target, 'tiles', 'auto')!
    const gesture = gestureThrough(lens, { x: 1, y: 1 }, (target, start) =>
      beginSelection('marquee', target, 'replace', { tolerance: 0, contiguous: true }, start))
    gesture.move({ x: 2, y: 5 }, NO_MODIFIERS)
    expect(gesture.sprite.selection!.bounds).toEqual({ x: 0, y: 0, width: 4, height: 8 })
  })

  it('seçili karolar hücre hücre taşınır ve çevrilir', async () => {
    app.editor.set({ tilemapMode: 'tiles' })
    doc().apply('command.select.all', (sprite) => ({ ...sprite, selection: Mask.rect({ x: 0, y: 0, width: 4, height: 4 }) }))
    const floating = floatSelection(app.context, doc())!
    expect(floating).toBeInstanceOf(LensFloating)
    floating.placement = { ...floating.placement, x: 3, y: 5 }
    expect(floating.placement).toMatchObject({ x: 4, y: 4 })
    // Karolar büyütülemez.
    floating.placement = { ...floating.placement, width: 9 }
    expect(floating.placement.width).toBe(4)
    doc().commitFloating()
    expect(cells()).toEqual([[0, 2], [0, 1]])
    await app.runner.run('edit.flipHorizontal')
    doc().commitFloating()
    expect(cells()[1][1]).toBe((1 | TILE_FLIP_X) >>> 0)
    await app.runner.run('edit.undo')
    await app.runner.run('edit.undo')
    expect(cells()).toEqual([[1, 2], [0, 0]])
  })

  it('kopyalanan karolar karo olarak, görüntüler piksel olarak yapışır', async () => {
    app.editor.set({ tilemapMode: 'tiles' })
    doc().tile = (1 | TILE_FLIP_X) >>> 0
    draw('pencil', [[0, 0]], 'tiles')
    doc().apply('command.select.all', (sprite) => ({ ...sprite, selection: Mask.rect({ x: 0, y: 0, width: 4, height: 4 }) }))
    await app.runner.run('edit.copy')
    await app.runner.run('edit.paste')
    const floating = doc().floating!
    floating.placement = { ...floating.placement, x: 4, y: 4 }
    doc().commitFloating()
    expect(cells()[1][1]).toBe((1 | TILE_FLIP_X) >>> 0)
    expect(tileCount(tileset())).toBe(3)

    await app.context.clipboard.write({ pixels: PixelImage.blank(2, 2, 'rgb', BLUE), mask: Mask.rect({ x: 0, y: 0, width: 2, height: 2 })!, at: { x: 0, y: 4 } })
    await app.runner.run('edit.paste')
    doc().commitFloating()
    expect(at(1, 5)).toBe(BLUE)
    expect(tileCount(tileset())).toBe(4)
  })

  it('seçimden karo fırçası yapılır', async () => {
    app.editor.set({ tilemapMode: 'tiles' })
    doc().apply('command.select.all', (sprite) => ({ ...sprite, selection: Mask.rect({ x: 0, y: 0, width: 8, height: 4 }) }))
    await app.runner.run('brush.fromSelection')
    expect(app.editor.get()).toMatchObject({ tool: 'pencil', brush: { shape: 'custom' }, customBrush: null })
    doc().apply('command.select.none', (sprite) => ({ ...sprite, selection: null }))
    draw('pencil', [[4, 4]], 'tiles', 'auto', { brush: app.editor.get().brush })
    expect(cells()[1]).toEqual([1, 2])
    await app.runner.run('tile.select', { cell: 1 })
    expect(app.editor.get().brush.shape).toBe('square')
  })

  it('kesmek ve silmek hücreleri boşaltır', async () => {
    app.editor.set({ tilemapMode: 'tiles' })
    doc().apply('command.select.all', (sprite) => ({ ...sprite, selection: Mask.rect({ x: 0, y: 0, width: 4, height: 4 }) }))
    await app.runner.run('edit.delete')
    expect(cells()).toEqual([[0, 2], [0, 0]])
    expect(tileCount(tileset())).toBe(3)
  })
})

describe('tileset düzenleme', () => {
  beforeEach(() => {
    draw('pencil', [[0, 0]])
    draw('pencil', [[4, 0]], 'pixels', 'auto', { color: BLUE })
  })

  it('karo eklenir, çoğaltılır, taşınır ve silinir; harita bozulmaz', async () => {
    await app.runner.run('tile.add')
    expect([tileCount(tileset()), doc().tile]).toEqual([4, 3])
    await app.runner.run('tile.move', { from: 1, target: 3 })
    expect(cells()[0]).toEqual([2, 1])
    expect([at(0, 0), at(4, 0)]).toEqual([RED, BLUE])
    expect(doc().tile).toBe(2)
    await app.runner.run('tile.duplicate')
    expect(tilePixel(tileset(), 4, 0, 0, 0)).toBe(RED)
    doc().tile = 1
    await app.runner.run('tile.remove')
    expect(cells()[0]).toEqual([1, 0])
    expect([at(0, 0), at(4, 0)]).toEqual([RED, 0])
  })

  it('kullanılmayan karolar silinir', async () => {
    await app.runner.run('tile.add')
    await app.runner.run('tileset.removeUnused')
    expect(tileCount(tileset())).toBe(3)
    await app.runner.run('tileset.removeUnused')
    expect(app.context.ui!.showNotice).toHaveBeenCalledWith('notice.noUnusedTiles')
  })

  it('karo seçilir, gezilir ve çevrilir', async () => {
    await app.runner.run('tile.select', { cell: 2 })
    expect(app.editor.get().tilemapMode).toBe('tiles')
    await app.runner.run('tile.next')
    expect(doc().tile).toBe(1)
    await app.runner.run('tile.previous')
    expect(doc().tile).toBe(2)
    await app.runner.run('tile.rotate')
    await app.runner.run('tile.rotate')
    await app.runner.run('tile.rotate')
    await app.runner.run('tile.rotate')
    expect(doc().tile).toBe(2)
    await app.runner.run('tile.flipX')
    expect(doc().tile).toBe(turnCell(2, true, false))
  })

  it('görselden karo eklenir ve tileset görsel olarak yazılır', async () => {
    const sheet = tilesetSheet(doc().sprite, tileset(), 2)
    expect([sheet.width, sheet.height]).toEqual([8, 4])
    const { encodePng, decodePng } = await import('../../src/io/png')
    const bytes = encodePng(sheet, sheet.frames[0].id)
    expect(decodePng(bytes, '').width).toBe(8)
    const extra = createSprite({ width: 8, height: 8, colorMode: 'rgb' }, '')
    const files = { open: async () => [{ file: { path: '/a.png', name: 'a.png' }, bytes }] }
    const other = testContext({ ui: fakeUi(), files: files as never })
    other.workspace.open(extra, 'command.file.new')
    await other.runner.run('tilemap.new', { name: 'H', tileset: 'new', width: 4, height: 4 })
    await other.runner.run('tileset.import')
    expect(tileCount(activeTileset(other.workspace.active)!)).toBe(3)
    await expect(other.runner.run('tileset.import')).rejects.toThrow()
  })

  it('katman karolara ve geri çevrilir; görüntü aynı kalır', async () => {
    await app.runner.run('tilemap.toImage')
    expect(doc().layer.type).toBe('image')
    expect(doc().sprite.tilesets).toEqual([])
    expect([at(0, 0), at(4, 0)]).toEqual([RED, BLUE])
    await app.runner.run('tilemap.fromLayer', { width: 2, height: 2, matchFlipped: false })
    expect(tileCount(tileset())).toBe(3)
    expect([at(0, 0), at(4, 0), at(1, 1)]).toEqual([RED, BLUE, 0])
  })

  it('çevrilmiş karolar istenirse eşlenir', async () => {
    await app.runner.run('tilemap.toImage')
    doc().apply('command.edit.fill', (sprite) => {
      const cel = getCel(sprite, doc().layerId, doc().frameId)!
      const image = getImage(sprite, cel.imageId).edit((draft) => {
        draft.setPixel(4, 0, 0)
        draft.setPixel(7, 0, RED)
        draft.setPixel(3, 7, RED)
      })
      return { ...sprite, images: new Map(sprite.images).set(cel.imageId, image) }
    })
    const before = Array.from({ length: 64 }, (_, i) => at(i % 8, i >> 3))
    await app.runner.run('tilemap.fromLayer', { width: 4, height: 4, matchFlipped: true })
    expect(tileCount(tileset())).toBe(2)
    expect(Array.from({ length: 64 }, (_, i) => at(i % 8, i >> 3))).toEqual(before)
  })

  it('katman silinince kullanılmayan tileset de gider', async () => {
    await app.runner.run('layer.delete')
    expect(doc().sprite.tilesets).toEqual([])
  })

  it('.aseprite dosyasında saklanır', () => {
    const { sprite } = doc()
    const copy = decodeAseprite(encodeAseprite(sprite))
    const layer = copy.layers.at(-1)!
    expect(layer.type).toBe('tilemap')
    expect(tileCount(copy.tilesets[0])).toBe(3)
    expect([colorAt(copy, copy.frames[0].id, { x: 0, y: 0 }), colorAt(copy, copy.frames[0].id, { x: 4, y: 0 })]).toEqual([RED, BLUE])
  })

  it('mapTiles çevirme bilgisini korur', () => {
    doc().tile = (1 | TILE_FLIP_X) >>> 0
    draw('pencil', [[0, 4]], 'tiles')
    const next = mapTiles(doc().sprite, tileset().id, (id) => id + 1)
    const image = getImage(next, getCel(next, doc().layerId, doc().frameId)!.imageId)
    expect(tileId(image.getPixel(0, 1))).toBe(2)
    expect(image.getPixel(0, 1)).toBe((2 | TILE_FLIP_X) >>> 0)
  })
})

it('mercek yalnızca karo katmanında vardır', () => {
  const plain = testContext()
  plain.workspace.open(createSprite({ width: 4, height: 4, colorMode: 'rgb' }, 'K'), 'command.file.new')
  expect(activeLens(plain.context, plain.workspace.active!)).toBeNull()
})
