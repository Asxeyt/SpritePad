import { beforeEach, describe, expect, it } from 'vitest'
import { rgba } from '../../src/core/color'
import { packBoxes } from '../../src/core/packing'
import { colorAt } from '../../src/core/render'
import { sliceAt, SliceGesture, sliceUnder } from '../../src/core/slices'
import { NO_MODIFIERS } from '../../src/core/tools'
import type { FileInfo } from '../../src/core/workspace'
import { decodeFile } from '../../src/io/formats'
import { spriteFromImages, type Picture } from '../../src/io/pictures'
import { buildSheet, DEFAULT_SHEET, frameName, gridCells, sheetData, type SheetOptions } from '../../src/io/sheet'
import { splitSheet } from '../../src/commands/sheet'
import { fakeUi, testContext } from './helpers'

const RED = rgba(255, 0, 0)
const GREEN = rgba(0, 255, 0)
const BLUE = rgba(0, 0, 255)
const picture = (width: number, height: number, at: (x: number, y: number) => number, duration = 100): Picture => ({
  width, height, duration, colors: Uint32Array.from({ length: width * height }, (_, i) => at(i % width, Math.floor(i / width))),
})
/** 8×8, dört kare: kırmızı nokta (2,3)'te, yeşil 3×2 kutu, yine kırmızı, boş. */
const animation = () => spriteFromImages([
  picture(8, 8, (x, y) => (x === 2 && y === 3 ? RED : 0), 80),
  picture(8, 8, (x, y) => (x >= 1 && x < 4 && y >= 5 && y < 7 ? GREEN : 0), 120),
  picture(8, 8, (x, y) => (x === 2 && y === 3 ? RED : 0)),
  picture(8, 8, () => 0),
], 'K')

const build = (options: Partial<SheetOptions>) => buildSheet([{ sprite: animation(), name: 'kahraman' }], { ...DEFAULT_SHEET, ...options }, DEFAULT_SHEET.pattern)!

describe('kutu dizme', () => {
  const boxes = Array.from({ length: 40 }, (_, i) => ({ width: 3 + ((i * 7) % 13), height: 2 + ((i * 5) % 11) }))
  it.each([false, true])('üst üste binmez, taşmaz ve fazla yer harcamaz (2’nin katı: %s)', (powerOfTwo) => {
    const { width, height, places } = packBoxes(boxes, powerOfTwo)
    const used = new Set<number>()
    boxes.forEach((box, i) => {
      expect(places[i].x + box.width).toBeLessThanOrEqual(width)
      expect(places[i].y + box.height).toBeLessThanOrEqual(height)
      for (let y = places[i].y; y < places[i].y + box.height; y++) {
        for (let x = places[i].x; x < places[i].x + box.width; x++) {
          expect(used.has(y * width + x)).toBe(false)
          used.add(y * width + x)
        }
      }
    })
    if (powerOfTwo) expect([Math.log2(width) % 1, Math.log2(height) % 1]).toEqual([0, 0])
    else expect(used.size / (width * height)).toBeGreaterThan(0.85)
  })
})

describe('sprite sheet', () => {
  it('satırlara dizer, boşlukları bırakır', () => {
    const sheet = build({ layout: 'rows', perLine: 2, merge: false, border: 1, gap: 2 })
    expect([sheet.picture.width, sheet.picture.height]).toEqual([20, 20])
    expect(sheet.frames.map(({ frame }) => [frame.x, frame.y])).toEqual([[1, 1], [11, 1], [1, 11], [11, 11]])
    expect(sheet.picture.colors[(1 + 3) * 20 + 1 + 2]).toBe(RED)
    expect(build({ layout: 'columns', perLine: 3, merge: false }).frames[3].frame).toMatchObject({ x: 8, y: 0 })
  })

  it('kırpar, aynı kareleri birleştirir ve boşları atlar', () => {
    const sheet = build({ trim: true, skipEmpty: true })
    expect(sheet.frames).toHaveLength(3)
    expect(sheet.frames[0].source).toEqual({ x: 2, y: 3, width: 1, height: 1 })
    expect(sheet.frames[1].source).toEqual({ x: 1, y: 5, width: 3, height: 2 })
    expect(sheet.frames[2].frame).toEqual(sheet.frames[0].frame)
    expect(sheet.picture.width * sheet.picture.height).toBeLessThanOrEqual(8)
  })

  it('kenar pikselleri dışa taşar', () => {
    const { picture: sheet, frames } = build({ layout: 'horizontal', trim: true, skipEmpty: true, extrude: true })
    const { x, y } = frames[0].frame
    for (const [dx, dy] of [[-1, -1], [0, -1], [1, 1]]) expect(sheet.colors[(y + dy) * sheet.width + x + dx]).toBe(RED)
  })

  it('büyütme veri dosyasındaki sayılara da yansır', () => {
    const sheet = build({ layout: 'horizontal', scale: 3, trim: true })
    expect(sheet.frames[1]).toMatchObject({ source: { x: 3, y: 15, width: 9, height: 6 }, sourceSize: { width: 24, height: 24 } })
  })

  it('JSON iki düzende de doğru', () => {
    const sprite = { ...animation(), tags: [{ id: 90, name: 'koş', from: 1, to: 3, direction: 'pingpongReverse', repeat: 2 } as const] }
    const sheet = buildSheet([{ sprite, name: 'a' }], { ...DEFAULT_SHEET, trim: true, skipEmpty: true }, '{name}-{tag}-{tagframe}-{frame}')!
    const hash = JSON.parse(sheetData(sheet, 'hash', 'a.png', 'SpritePad', '1', 1))
    expect(Object.keys(hash.frames)).toEqual(['a-0', 'a-koş-0-1', 'a-koş-1-2'])
    expect(hash.frames['a-0']).toMatchObject({ trimmed: true, rotated: false, duration: 80, sourceSize: { w: 8, h: 8 }, spriteSourceSize: { x: 2, y: 3, w: 1, h: 1 } })
    expect(hash.meta).toMatchObject({ image: 'a.png', frameTags: [{ name: 'koş', from: 1, to: 2, direction: 'pingpong_reverse', repeat: '2' }] })
    const list = JSON.parse(sheetData(sheet, 'array', 'a.png', 'SpritePad', '1', 1))
    expect(list.frames[2]).toMatchObject({ filename: 'a-koş-1-2', duration: 100 })
  })

  it('aynı adlar birbirini ezmez', () => {
    const sheet = buildSheet([{ sprite: animation(), name: 'a' }], DEFAULT_SHEET, '{name}')!
    expect(Object.keys(JSON.parse(sheetData(sheet, 'hash', '', '', '', 1)).frames)).toEqual(['a', 'a-2', 'a-3', 'a-4'])
    expect(frameName('{name}-{layer}-{frame}', { name: 'x', layer: '', frame: '3' })).toBe('x-3')
  })
})

describe('sheet’i bölme', () => {
  it('kareler ve boşluklar', () => {
    expect(gridCells({ width: 20, height: 10 }, { width: 4, height: 4, x: 1, y: 1, gapX: 1, gapY: 1, order: 'rows' })).toHaveLength(8)
    expect(gridCells({ width: 21, height: 11 }, { width: 4, height: 4, x: 1, y: 1, gapX: 1, gapY: 1, order: 'columns' })[1]).toMatchObject({ x: 1, y: 6 })
  })
  it('dışa aktarılan sheet geri bölününce aynı kareler çıkar', () => {
    const sheet = build({ layout: 'rows', perLine: 2, merge: false, border: 1, gap: 2 })
    const flat = spriteFromImages([sheet.picture], 'K')
    const back = splitSheet(flat, { width: 8, height: 8, x: 1, y: 1, gapX: 2, gapY: 2, order: 'rows', skipEmpty: true }, 'K')
    expect(back.frames).toHaveLength(3)
    expect(back.colorMode).toBe(flat.colorMode)
    expect([colorAt(back, back.frames[0].id, { x: 2, y: 3 }), colorAt(back, back.frames[1].id, { x: 1, y: 5 })]).toEqual([RED, GREEN])
  })
})

describe('slice', () => {
  let written: Map<string, Uint8Array>
  let app: ReturnType<typeof testContext>
  const doc = () => app.workspace.active!
  beforeEach(() => {
    written = new Map()
    const files = {
      open: async () => [], existing: async () => [],
      chooseSavePath: async (name: string): Promise<FileInfo> => ({ path: `/tmp/${name}`, name }),
      write: async (file: FileInfo, bytes: Uint8Array) => void written.set(file.name, bytes),
      writeBeside: async (_file: FileInfo, name: string, bytes: Uint8Array) => void written.set(name, bytes),
    }
    app = testContext({ files, ui: fakeUi() })
    app.workspace.open(animation(), 'command.file.new')
  })

  it('sürükleyerek açılır, taşınır, boyutlanır', () => {
    const { sprite } = doc()
    const gesture = new SliceGesture(sprite, 0, { x: 5, y: 6 }, { name: 'a' })
    expect(gesture.sprite).toBe(sprite)
    gesture.move({ x: 2, y: 3 }, NO_MODIFIERS)
    const next = gesture.sprite
    expect(next.slices[0].keys).toEqual([{ frame: 0, bounds: { x: 2, y: 3, width: 4, height: 4 } }])
    const { bounds } = next.slices[0].keys[0]
    const move = new SliceGesture(next, 2, { x: 3, y: 4 }, { id: gesture.id, bounds, handle: 'move' })
    move.move({ x: 4, y: 2 }, NO_MODIFIERS)
    expect(sliceAt(move.sprite.slices[0], 0)!.bounds).toEqual({ x: 3, y: 1, width: 4, height: 4 })
    const size = new SliceGesture(next, 0, { x: 2, y: 4 }, { id: gesture.id, bounds, handle: { x: -1, y: 0 } })
    size.move({ x: 9, y: 4 }, NO_MODIFIERS)
    expect(sliceAt(size.sprite.slices[0], 0)!.bounds).toMatchObject({ x: 6, width: 3 })
    expect(sliceUnder(next, 0, { x: 2, y: 3 })?.id).toBe(gesture.id)
    expect(sliceUnder(next, 0, { x: 1, y: 3 })).toBeNull()
  })

  it('özellikler: 9 parça, dayanak ve kareye özel konum', async () => {
    await app.runner.run('slice.new', { name: 'gövde', bounds: { x: 0, y: 0, width: 6, height: 6 } })
    expect(doc().slice?.name).toBe('gövde')
    const values = {
      name: 'gövde', x: 0, y: 0, width: 6, height: 6, hasCenter: true, left: 1, top: 2, right: 1, bottom: 1, hasPivot: true, pivotX: 3, pivotY: 6,
      color: BLUE, note: 'çarpışma', fromFrame: false,
    }
    await app.runner.run('slice.properties', values)
    doc().activate({ frame: 2 })
    await app.runner.run('slice.properties', { ...values, x: 2, fromFrame: true })
    const slice = doc().slice!
    expect(slice.keys.map(({ frame, bounds }) => [frame, bounds.x])).toEqual([[0, 0], [2, 2]])
    expect(sliceAt(slice, 1)).toMatchObject({ center: { x: 1, y: 2, width: 4, height: 3 }, pivot: { x: 3, y: 6 } })

    await app.runner.run('sheet.export', { ...DEFAULT_SHEET, frames: 'all', allOpen: false })
    expect([...written.keys()]).toEqual(['Adsız 1-sheet.png', 'Adsız 1-sheet.json'])
    const { meta } = JSON.parse(new TextDecoder().decode(written.get('Adsız 1-sheet.json')))
    expect(meta.slices[0]).toMatchObject({ name: 'gövde', data: 'çarpışma', color: '#0000ffff' })
    expect(meta.slices[0].keys[0]).toMatchObject({ center: { x: 1, y: 2, w: 4, h: 3 }, pivot: { x: 3, y: 6 } })
  })

  it('ızgaradan açılır ve ayrı dosyalara yazılır', async () => {
    await app.runner.run('slice.grid', { width: 4, height: 4, skipEmpty: true })
    expect(doc().sprite.slices.map(({ keys }) => keys[0].bounds)).toEqual([{ x: 0, y: 0, width: 4, height: 4 }, { x: 0, y: 4, width: 4, height: 4 }])
    await app.runner.run('slice.export', { onlySelected: false, frames: 'current', trim: false, scale: 2 })
    expect([...written.keys()]).toEqual(['Adsız 1-Slice 1.png', 'Adsız 1-Slice 2.png'])
    const first = decodeFile('a.png', written.get('Adsız 1-Slice 1.png')!, 'K')
    expect([first.width, colorAt(first, first.frames[0].id, { x: 5, y: 7 })]).toEqual([8, RED])
    await app.runner.run('slice.export', { onlySelected: false, frames: 'all', trim: false, scale: 1 })
    expect(written.has('Adsız 1-Slice 2-1.png')).toBe(true)
    await app.runner.run('slice.deleteAll')
    expect(doc().sprite.slices).toEqual([])
  })

  it('atlas açık bütün çizimleri toplar', async () => {
    app.workspace.open(spriteFromImages([picture(5, 5, () => BLUE)], 'K'), 'command.file.new').markUnsaved('kutu')
    await app.runner.run('sheet.export', { ...DEFAULT_SHEET, frames: 'all', allOpen: true, data: 'array' })
    const { frames } = JSON.parse(new TextDecoder().decode(written.get('kutu-sheet.json')))
    expect(frames.map(({ filename }: { filename: string }) => filename)).toEqual(['Adsız 1-0', 'Adsız 1-1', 'Adsız 1-2', 'Adsız 1-3', 'kutu-0'])
  })

  it('yeni biçimlerde dışa aktarılır', async () => {
    for (const kind of ['jpg', 'bmp', 'tga', 'pcx', 'flc'] as const) {
      await app.runner.run('file.export', { kind, frames: 'all', scale: 2, loops: true, background: BLUE })
      const file = decodeFile(`a.${kind}`, written.get(`Adsız 1.${kind}`)!, 'K')
      expect(file.width).toBe(16)
      if (kind === 'pcx') expect(colorAt(file, file.frames[0].id, { x: 0, y: 0 })).toBe(BLUE)
      if (kind === 'flc') expect(file.frames.length).toBe(4)
    }
  })
})
