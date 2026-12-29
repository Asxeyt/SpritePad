import { describe, expect, it, vi } from 'vitest'
import { alpha, rgba } from '../../src/core/color'
import { Floating } from '../../src/core/floating'
import { PixelImage, type ColorMode } from '../../src/core/image'
import { Mask } from '../../src/core/mask'
import { outlineCel } from '../../src/core/outline'
import { celBounds, colorAt, renderFrame } from '../../src/core/render'
import { flattenLayers } from '../../src/core/compose'
import { scaleSprite } from '../../src/core/sprite-ops'
import {
  addFrame, celLayers, createSprite, drawOnCel, getCel, getImage, insertLayer, newImageLayer, putCel, type Sprite,
} from '../../src/core/sprite'
import { beginGesture, NO_MODIFIERS, type DrawingTool, type DrawOptions, type Gesture } from '../../src/core/tools'
import { decodeAseprite, encodeAseprite } from '../../src/io/aseprite'
import { encodePng } from '../../src/io/png'
import { fakeUi, picture, testContext } from './helpers'

const RED = rgba(255, 0, 0)
const BLUE = rgba(0, 0, 255)
const WHITE = rgba(255, 255, 255)
const options: DrawOptions = {
  color: RED, eraseColor: WHITE, brush: { size: 1, shape: 'square' }, pixelPerfect: false, tolerance: 0, contiguous: true,
}
const blank = (width = 6, height = 6, colorMode: ColorMode = 'rgb') => createSprite({ width, height, colorMode }, 'K')
const target = (sprite: Sprite) => ({ sprite, layerId: sprite.layers[0].id, frameId: sprite.frames[0].id })
const at = (sprite: Sprite, x: number, y: number) => colorAt(sprite, sprite.frames[0].id, { x, y })
type Points = [number, number][]

function begin(sprite: Sprite, tool: DrawingTool, points: Points, changes: Partial<DrawOptions> = {}): Gesture {
  const [first, ...rest] = points.map(([x, y]) => ({ x, y }))
  const gesture = beginGesture(tool, target(sprite), { ...options, ...changes }, first)
  for (const point of rest) gesture.move(point, NO_MODIFIERS)
  return gesture
}
const draw = (sprite: Sprite, tool: DrawingTool, points: Points, changes: Partial<DrawOptions> = {}): Sprite =>
  begin(sprite, tool, points, changes).sprite
/** Satırları '#' ve '.' ile verilen çizim. */
function from(rows: string[], color = RED): Sprite {
  return draw2(blank(rows[0].length, rows.length), (set) =>
    rows.forEach((row, y) => [...row].forEach((char, x) => char === '#' && set(x, y, color))))
}
function draw2(sprite: Sprite, plot: (set: (x: number, y: number, pixel: number) => void) => void): Sprite {
  const { layerId, frameId } = target(sprite)
  return drawOnCel(sprite, layerId, frameId, (draft) => plot((x, y, pixel) => draft.setPixel(x, y, pixel)))
}

describe('simetri ve döşeme', () => {
  it('çizim eksenlere göre yansır', () => {
    expect(picture(draw(blank(), 'pencil', [[0, 0], [1, 0]], { symmetryX: true }))[0]).toBe('##..##')
    expect(picture(draw(blank(), 'pencil', [[0, 1]], { symmetryX: true, symmetryY: true })))
      .toEqual(['......', '#....#', '......', '......', '#....#', '......'])
  })

  it('eksen taşınabilir; yarım değer bir pikselin ortasından geçer', () => {
    const row = (x: number) => picture(draw(blank(), 'pencil', [[0, 0]], { symmetryX: true, symmetryCenter: { x, y: 3 } }))[0]
    expect(row(1)).toBe('##....')
    expect(row(1.5)).toBe('#.#...')
  })

  it('yarı saydam renk eksenin üstünde iki kez binmez', () => {
    const half = rgba(255, 0, 0, 128)
    const sprite = draw(blank(5, 1), 'pencil', [[0, 0], [4, 0]], { symmetryX: true, color: half })
    for (let x = 0; x < 5; x++) expect(at(sprite, x, 0)).toBe(half)
  })

  it('kova, silgi ve şekiller de yansır', () => {
    const wall = from(['..##..', '..##..'])
    expect(picture(draw(wall, 'bucket', [[0, 0]], { symmetryX: true, color: BLUE }))).toEqual(['######', '######'])
    expect(at(draw(wall, 'bucket', [[0, 0]], { color: BLUE }), 5, 0)).toBe(0)
    expect(picture(draw(from(['######']), 'eraser', [[1, 0]], { symmetryX: true }))).toEqual(['#.##.#'])
    expect(picture(draw(blank(6, 1), 'line', [[0, 0], [1, 0]], { symmetryX: true }))).toEqual(['##..##'])
  })

  it('yarı saydam kova iki eş aynı alandaysa bir kez boyar', () => {
    const half = rgba(255, 0, 0, 128)
    expect(at(draw(blank(4, 1), 'bucket', [[0, 0]], { symmetryX: true, color: half }), 3, 0)).toBe(half)
  })

  it('döşemede çizgi karşı kenardan sürer', () => {
    expect(picture(draw(blank(4, 1), 'pencil', [[3, 0], [5, 0]], { tiledX: true }))).toEqual(['##.#'])
    expect(picture(draw(blank(4, 1), 'pencil', [[3, 0], [5, 0]]))).toEqual(['...#'])
    expect(picture(draw(blank(2, 3), 'pencil', [[0, -1]], { tiledY: true }))).toEqual(['..', '..', '#.'])
  })

  it('seçimin dışına yansımaz', () => {
    const sprite = { ...blank(6, 1), selection: Mask.rect({ x: 0, y: 0, width: 3, height: 1 }) }
    expect(picture(draw(sprite, 'pencil', [[0, 0]], { symmetryX: true }))).toEqual(['#.....'])
  })
})

describe('eğri ve çokgenler', () => {
  it('eğri iki tıklamayla biçimlenir', () => {
    const gesture = begin(blank(7, 6), 'curve', [[0, 0], [6, 0]])
    expect(picture(gesture.sprite)[0]).toBe('#######')
    expect(gesture.release!()).toBe(true)
    gesture.move({ x: 0, y: 5 }, NO_MODIFIERS)
    expect(gesture.press!({ x: 0, y: 5 })).toBe(false)
    expect(gesture.release!()).toBe(true)
    expect(gesture.press!({ x: 6, y: 5 })).toBe(true)
    const rows = picture(gesture.sprite)
    expect(rows[0]).toBe('#.....#')
    expect(rows.join('\n')).toContain('#')
    expect(rows[4].slice(2, 5)).toContain('#')
    expect(rows[5]).toBe('.......')
  })

  it('sürüklemeden bırakılan eğri bekletmez', () => {
    expect(begin(blank(), 'curve', [[2, 2]]).release!()).toBe(false)
  })

  it('çokgen ilk köşeye tıklayınca kapanır ve dolar', () => {
    const gesture = begin(blank(), 'polygon', [[0, 0]])
    for (const [x, y] of [[4, 0], [4, 4], [0, 4]]) {
      expect(gesture.release!()).toBe(true)
      gesture.move({ x, y }, NO_MODIFIERS)
      expect(gesture.press!({ x, y })).toBe(false)
    }
    expect(gesture.press!({ x: 0, y: 0 })).toBe(true)
    expect(picture(gesture.sprite)).toEqual(['#####.', '#####.', '#####.', '#####.', '#####.', '......'])
  })

  it('serbest dolu şekil çizginin içini doldurur', () => {
    expect(picture(draw(blank(5, 5), 'contour', [[0, 0], [4, 0], [4, 4], [0, 4]]))).toEqual(Array(5).fill('#####'))
  })
})

describe('kenar yumuşatma', () => {
  it('eğik çizgide ara tonlar, düz çizgide tam pikseller olur', () => {
    const straight = draw(blank(), 'line', [[0, 2], [5, 2]], { antialias: true })
    expect(picture(straight)).toEqual(picture(draw(blank(), 'line', [[0, 2], [5, 2]])))
    const sloped = draw(blank(), 'line', [[0, 0], [5, 2]], { antialias: true })
    const levels = new Set([...new Uint32Array(renderFrame(sloped, sloped.frames[0].id).buffer)].map(alpha))
    expect(levels.has(255)).toBe(true)
    expect([...levels].some((level) => level > 0 && level < 255)).toBe(true)
  })

  it('dolu elipsin içi tam kapalıdır', () => {
    const sprite = draw(blank(12, 12), 'filledEllipse', [[0, 0], [11, 11]], { antialias: true })
    expect(alpha(at(sprite, 5, 5))).toBe(255)
    expect(alpha(at(sprite, 1, 2))).toBeLessThan(255)
  })

  it('paletli modda yalnızca paletteki renkler kullanılır', () => {
    const palette = [0, rgba(0, 0, 0), rgba(128, 128, 128), WHITE]
    let sprite: Sprite = { ...blank(8, 8, 'indexed'), palette }
    sprite = draw(sprite, 'filledRectangle', [[0, 0], [7, 7]], { color: WHITE })
    sprite = draw(sprite, 'line', [[0, 0], [7, 3]], { color: rgba(0, 0, 0), antialias: true })
    const colors = new Set([...new Uint32Array(renderFrame(sprite, sprite.frames[0].id).buffer)])
    expect(colors).toEqual(new Set(palette.slice(1)))
  })
})

describe('fırça', () => {
  const image = { width: 2, height: 1, pixels: [BLUE, 0] }

  it('kendi fırçam kendi renkleriyle veya seçili renkle çizer', () => {
    const own = { size: 1, shape: 'custom', image } as const
    expect(at(draw(blank(), 'pencil', [[1, 0]], { brush: own }), 0, 0)).toBe(BLUE)
    expect(at(draw(blank(), 'pencil', [[1, 0]], { brush: { ...own, ownColors: false } }), 0, 0)).toBe(RED)
    expect(picture(draw(blank(3, 1), 'pencil', [[1, 0]], { brush: own }))).toEqual(['#..'])
  })

  it('basınç boyutu ve opaklığı değiştirir', () => {
    const thick = { brush: { size: 5, shape: 'square' } as const }
    const count = (sprite: Sprite) => picture(sprite).join('').split('#').length - 1
    expect(count(draw(blank(9, 9), 'pencil', [[4, 4]], { ...thick, pressure: 'size', startPressure: 0.2 }))).toBe(1)
    expect(count(draw(blank(9, 9), 'pencil', [[4, 4]], { ...thick, startPressure: 0.2 }))).toBe(25)
    const light = draw(blank(), 'pencil', [[0, 0]], { pressure: 'opacity', startPressure: 0.5 })
    expect(alpha(at(light, 0, 0))).toBe(128)
    expect(alpha(at(draw(blank(), 'pencil', [[0, 0]], { startPressure: 0.5 }), 0, 0))).toBe(255)
  })

  it('basınç iki nokta arasında düzgün değişir, güçlü basış zayıfı yeniler', () => {
    const gesture = beginGesture('pencil', target(blank(5, 1)), { ...options, pressure: 'opacity', startPressure: 0.2 }, { x: 0, y: 0 })
    gesture.move({ x: 4, y: 0 }, { ...NO_MODIFIERS, pressure: 1 })
    expect([0, 1, 2, 3, 4].map((x) => alpha(at(gesture.sprite, x, 0)))).toEqual([51, 102, 153, 204, 255])
    gesture.move({ x: 0, y: 0 }, { ...NO_MODIFIERS, pressure: 1 })
    expect(alpha(at(gesture.sprite, 0, 0))).toBe(255)
  })
})

describe('sprey ve efekt araçları', () => {
  it('sprey her adımda damla ekler ve genişliğin dışına çıkmaz', () => {
    const gesture = begin(blank(21, 21), 'spray', [[10, 10]], { sprayRadius: 3, sprayAmount: 5 })
    for (let i = 0; i < 40; i++) gesture.tick!()
    const rows = picture(gesture.sprite)
    expect(rows.join('')).toContain('#')
    rows.forEach((row, y) => [...row].forEach((char, x) => {
      if (char === '#') expect(Math.hypot(x - 10, y - 10)).toBeLessThanOrEqual(4)
    }))
  })

  it('bulanıklaştır kenarı yumuşatır, boş rengi karartmaz', () => {
    const sprite = draw(from(['###...', '###...', '###...']), 'blur', [[3, 1]], { strength: 100 })
    const color = at(sprite, 3, 1)
    expect(alpha(color)).toBeGreaterThan(0)
    expect(alpha(color)).toBeLessThan(255)
    expect(color & 0xffffff).toBe(RED & 0xffffff)
  })

  it('bulaştır rengi hareket yönünde taşır', () => {
    const sprite = draw(from(['#.....']), 'smudge', [[0, 0], [2, 0]], { strength: 100 })
    expect(at(sprite, 1, 0)).toBe(RED)
    expect(at(sprite, 2, 0)).toBe(RED)
    expect(at(sprite, 3, 0)).toBe(0)
  })

  it('karıştır yakındaki pikselleri yer değiştirir', () => {
    const sprite = from(['#.#.#.#'])
    const values = [0.5, 0.99]
    const random = () => (values.reverse(), values[0])
    const mixed = draw(sprite, 'jumble', [[0, 0], [2, 0]], { random, strength: 10 })
    expect(picture(mixed)[0]).not.toBe('#.#.#.#')
    expect(picture(mixed)[0].replaceAll('.', '')).toBe('####')
    expect(picture(mixed)[0].slice(4)).toBe('#.#')
  })

  it('paletli modda bulanıklaştırmak yarı saydam üretmez', () => {
    const sprite = draw(blank(6, 6, 'indexed'), 'filledRectangle', [[0, 0], [2, 5]])
    const blurred = draw(sprite, 'blur', [[2, 2], [4, 2]], { strength: 100, brush: { size: 3, shape: 'square' } })
    for (const color of new Uint32Array(renderFrame(blurred, blurred.frames[0].id).buffer)) expect([0, 255]).toContain(alpha(color))
  })
})

describe('dış çizgi', () => {
  const dot = from(['.....', '.....', '..#..', '.....', '.....'])
  const outline = (sprite: Sprite, changes = {}) => {
    const { layerId, frameId } = target(sprite)
    return outlineCel(sprite, layerId, frameId, { color: BLUE, place: 'outside', corners: 'round', ...changes })
  }

  it('dışına veya içine çeker', () => {
    expect(picture(outline(dot))).toEqual(['.....', '..#..', '.###.', '..#..', '.....'])
    expect(picture(outline(dot, { corners: 'square' }))).toEqual(['.....', '.###.', '.###.', '.###.', '.....'])
    const inside = outline(from(['###', '###', '###']), { place: 'inside' })
    expect(at(inside, 1, 1)).toBe(RED)
    expect(at(inside, 0, 0)).toBe(BLUE)
  })

  it('komut bütün kareleri işler, bağlı kareyi iki kez işlemez', async () => {
    const { workspace, runner } = testContext()
    await runner.run('file.new', { width: 7, height: 7, colorMode: 'rgb' })
    const document = workspace.active!
    document.apply('tool.pencil', (sprite) => draw(sprite, 'pencil', [[3, 3]]))
    await runner.run('frame.duplicate', undefined)
    await runner.run('edit.outline', { color: BLUE, place: 'outside', corners: 'round', scope: 'layer' })
    for (const { id } of document.sprite.frames) {
      expect(colorAt(document.sprite, id, { x: 3, y: 2 })).toBe(BLUE)
      expect(colorAt(document.sprite, id, { x: 3, y: 1 })).toBe(0)
    }
  })
})

describe('RotSprite', () => {
  const square = from(Array.from({ length: 16 }, (_, y) => (y > 3 && y < 12 ? '....########....' : '................')))
  const lifted = (method: 'nearest' | 'rotsprite') => {
    const { layerId, frameId } = target(square)
    const pixels = PixelImage.from(8, 8, 'rgb', () => RED)
    const mask = Mask.rect({ x: 0, y: 0, width: 8, height: 8 })!
    const floating = new Floating(blank(16, 16), blank(16, 16), layerId, frameId, pixels, mask, { x: 4, y: 4 }, 'command.edit.move')
    floating.method = method
    return floating
  }

  it('45° dönünce alan korunur, yeni renk çıkmaz', () => {
    const floating = lifted('rotsprite')
    floating.placement = { ...floating.placement, angle: 45 }
    const colors = [...new Uint32Array(renderFrame(floating.sprite, floating.sprite.frames[0].id).buffer)]
    expect(new Set(colors)).toEqual(new Set([0, RED]))
    expect(Math.abs(colors.filter(Boolean).length - 64)).toBeLessThan(8)
  })

  it('90° ve taşıma iki yöntemde de aynıdır', () => {
    for (const change of [{ angle: 90 }, { x: 2 }]) {
      const [a, b] = (['nearest', 'rotsprite'] as const).map((method) => {
        const floating = lifted(method)
        floating.placement = { ...floating.placement, ...change }
        return picture(floating.sprite)
      })
      expect(a).toEqual(b)
    }
  })
})

describe('kendi fırçam ve simetri komutları', () => {
  it('seçimden fırça yapar, saklar', async () => {
    const notice = vi.fn()
    const { workspace, runner, editor, settings } = testContext({ ui: fakeUi({ showNotice: notice }) })
    await runner.run('file.new', { width: 80, height: 8, colorMode: 'rgb' })
    const document = workspace.active!
    expect(runner.isEnabled('brush.fromSelection')).toBe(false)
    const select = (width: number) =>
      document.apply('command.select.all', (sprite) => ({ ...sprite, selection: Mask.rect({ x: 0, y: 0, width, height: 2 }) }))
    select(3)
    await runner.run('brush.fromSelection')
    expect(notice).toHaveBeenCalledWith('notice.emptyBrush')
    document.apply('tool.pencil', (sprite) => draw(sprite, 'pencil', [[0, 0], [1, 0]]))
    await runner.run('brush.fromSelection')
    expect(editor.get()).toMatchObject({ tool: 'pencil', brush: { shape: 'custom' }, customBrush: { width: 3, height: 2, pixels: [RED, RED, 0, 0, 0, 0] } })
    expect(document.sprite.selection).toBeNull()
    await runner.run('brush.save', { name: 'Çizgi' })
    expect(settings.get().userBrushes).toMatchObject([{ name: 'Çizgi', width: 3 }])
    select(70)
    await expect(runner.run('brush.fromSelection')).rejects.toMatchObject({ key: 'error.brushTooLarge' })
  })

  it('simetri ekseni yarım pikselle taşınır, ortadaysa sıfırlanır', async () => {
    const { workspace, runner } = testContext()
    await runner.run('file.new', { width: 8, height: 8, colorMode: 'rgb' })
    await runner.run('symmetry.center', { x: 5, y: 8 })
    expect(workspace.active!.symmetryCenter).toEqual({ x: 2.5, y: 4 })
    await runner.run('symmetry.center', { x: 8, y: 8 })
    expect(workspace.active!.symmetryCenter).toBeNull()
  })

  it('piksel oranı geri alınabilir', async () => {
    const { workspace, runner } = testContext()
    await runner.run('file.new', { width: 8, height: 8, colorMode: 'rgb' })
    await runner.run('sprite.pixelRatio', { ratio: '2:1' })
    expect(workspace.active!.sprite.pixelRatio).toEqual({ width: 2, height: 1 })
    await runner.run('edit.undo')
    expect(workspace.active!.sprite.pixelRatio).toEqual({ width: 1, height: 1 })
  })
})

describe('referans katmanı', () => {
  const picture40 = { ...blank(40, 20) }
  const photo = draw(picture40, 'filledRectangle', [[0, 0], [19, 19]])

  async function withReference() {
    const notice = vi.fn()
    const files = {
      open: async () => [{ file: { path: '/foto.png', name: 'foto.png' }, bytes: encodePng(photo, photo.frames[0].id) }],
      chooseSavePath: async () => null, write: async () => {}, existing: async () => [], writeBeside: async () => {},
    }
    const context = testContext({ files, ui: fakeUi({ showNotice: notice }) })
    await context.runner.run('file.new', { width: 10, height: 10, colorMode: 'rgb' })
    context.workspace.active!.apply('kare', (sprite) => addFrame(sprite).sprite)
    await context.runner.run('layer.newReference')
    const document = context.workspace.active!
    // Çizim katmanı seçili kalır; hemen üzerinden çizilebilir.
    expect(document.drawingObstacle).toBeNull()
    document.activate({ layerId: document.sprite.layers.at(-1)!.id })
    return { ...context, notice, document }
  }

  it('oranı korunarak sığar, her karede görünür, çizime karışmaz', async () => {
    const { document } = await withReference()
    const { sprite, layerId } = document
    const layer = celLayers(sprite.layers).find(({ id }) => id === layerId)!
    expect(layer).toMatchObject({ reference: true, name: 'foto', opacity: 128 })
    for (const { id } of sprite.frames) {
      const cel = getCel(sprite, layerId, id)!
      expect(celBounds(sprite, layer, cel)).toEqual({ x: 0, y: 2, width: 10, height: 5 })
      expect(getImage(sprite, cel.imageId).width).toBe(40)
    }
    expect(picture(sprite).join('')).not.toContain('#')
    expect(document.drawingObstacle).toBe('notice.reference')
    expect(document.movingObstacle).toBeNull()
  })

  it('ayarları, boyutlandırma ve dosya görüntünün keskinliğini korur', async () => {
    const { document, runner } = await withReference()
    await runner.run('layer.reference', { x: -1, y: 3, scale: 50, opacity: 100 })
    const { layerId, frameId } = document
    expect(getCel(document.sprite, layerId, frameId)).toMatchObject({ x: -1, y: 3, size: { width: 20, height: 10 } })
    expect(document.layer.opacity).toBe(255)

    const large = scaleSprite(document.sprite, 20, 20, 'nearest')
    const cel = getCel(large, layerId, frameId)!
    expect(cel).toMatchObject({ x: -2, y: 6, size: { width: 40, height: 20 } })
    expect(getImage(large, cel.imageId).width).toBe(40)

    const opened = decodeAseprite(encodeAseprite(document.sprite))
    const layer = opened.layers.at(-1)!
    expect(layer).toMatchObject({ reference: true })
    const read = getCel(opened, layer.id, opened.frames[0].id)!
    expect(read).toMatchObject({ x: -1, y: 3, size: { width: 20, height: 10 } })
    expect(getImage(opened, read.imageId).width).toBe(40)
  })

  it('düzleştirince kaybolmaz ve çizime karışmaz', async () => {
    const { document } = await withReference()
    const flat = flattenLayers(document.sprite, 'Düz').sprite
    expect(flat.layers).toHaveLength(2)
    expect(picture(flat).join('')).not.toContain('#')
  })

  it('eski dosyadaki boyutsuz referans da açılır', () => {
    let sprite = blank()
    sprite = insertLayer(sprite, { ...newImageLayer(sprite.nextId, 'R'), reference: true })
    const layer = sprite.layers.at(-1)!
    sprite = putCel(sprite, layer.id, sprite.frames[0].id, { image: PixelImage.from(3, 2, 'rgb', () => BLUE), x: 1, y: 1 })
    const opened = decodeAseprite(encodeAseprite(sprite))
    expect(celBounds(opened, celLayers(opened.layers)[1], getCel(opened, opened.layers[1].id, opened.frames[0].id)!))
      .toEqual({ x: 1, y: 1, width: 3, height: 2 })
  })
})
