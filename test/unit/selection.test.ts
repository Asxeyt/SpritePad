import { describe, expect, it } from 'vitest'
import { rgba } from '../../src/core/color'
import { dragPlacement, Floating, liftSelection, placementCorners, type Placement } from '../../src/core/floating'
import { borderMask, combineMasks, growMask, invertMask, Mask, shrinkMask, type SelectionMode } from '../../src/core/mask'
import { colorAt } from '../../src/core/render'
import { beginSelection, type SelectionTool } from '../../src/core/selection-tools'
import { createSprite, spriteBounds, spriteFromPixels, type Sprite } from '../../src/core/sprite'
import { beginGesture, NO_MODIFIERS, type Modifiers } from '../../src/core/tools'
import { picture } from './helpers'

const RED = rgba(255, 0, 0)
const area = { x: 0, y: 0, width: 6, height: 5 }
const show = (mask: Mask | null, { width, height } = area): string[] =>
  Array.from({ length: height }, (_, y) =>
    Array.from({ length: width }, (_, x) => (mask?.has(x, y) ? '#' : '.')).join(''),
  )
const parse = (rows: string[]): Mask | null =>
  Mask.from({ x: 0, y: 0, width: rows[0].length, height: rows.length }, (x, y) => rows[y][x] === '#')
const at = (sprite: Sprite) => ({ sprite, layerId: sprite.layers[0].id, frameId: sprite.frames[0].id })
/** Resimdeki '#' pikselleri kırmızı olan sprite. */
const drawn = (rows: string[]): Sprite =>
  spriteFromPixels({ width: rows[0].length, height: rows.length, colorMode: 'rgb' }, 'K', (x, y) => (rows[y][x] === '#' ? RED : 0))

describe('Mask', () => {
  const left = Mask.rect({ x: 0, y: 0, width: 3, height: 2 })
  const right = Mask.rect({ x: 2, y: 1, width: 3, height: 2 })

  it.each([
    ['replace', ['......', '..###.', '..###.']],
    ['add', ['###...', '#####.', '..###.']],
    ['subtract', ['###...', '##....', '......']],
    ['intersect', ['......', '..#...', '......']],
  ] as [SelectionMode, string[]][])('birleştirir: %s', (mode, rows) => {
    expect(show(combineMasks(left, right, mode)).slice(0, 3)).toEqual(rows)
  })

  it('ters çevirir; hiçbir şey kalmazsa null olur', () => {
    expect(show(invertMask(left, area))).toEqual(['...###', '...###', '######', '######', '######'])
    expect(invertMask(Mask.rect(area), area)).toBeNull()
    expect(show(invertMask(null, area))[0]).toBe('######')
  })

  it('genişletir, daraltır, kenarını alır', () => {
    const block = parse(['......', '.####.', '.####.', '.####.', '......'])!
    expect(show(shrinkMask(block, 1))).toEqual(['......', '......', '..##..', '......', '......'])
    expect(show(borderMask(block, 1))).toEqual(['......', '.####.', '.#..#.', '.####.', '......'])
    expect(show(growMask(shrinkMask(block, 1)!, 1, area))).toEqual(show(block))
    expect(shrinkMask(block, 2)).toBeNull()
  })
})

describe('seçim araçları', () => {
  function select(tool: SelectionTool, points: [number, number][], options: { mode?: SelectionMode; sprite?: Sprite; modifiers?: Modifiers; contiguous?: boolean } = {}) {
    const { mode = 'replace', sprite = createSprite({ width: 6, height: 5, colorMode: 'rgb' }, 'K'), modifiers = NO_MODIFIERS, contiguous = true } = options
    const [first, ...rest] = points.map(([x, y]) => ({ x, y }))
    const gesture = beginSelection(tool, at(sprite), mode, { tolerance: 0, contiguous }, first)
    for (const point of rest) gesture.move(point, modifiers)
    return gesture
  }

  it('dikdörtgen tuvalin dışına taşmaz, sürüklemeden tıklamak seçimi kaldırır', () => {
    const { sprite } = select('marquee', [[3, 3], [20, 20]])
    expect(show(sprite.selection)).toEqual(['......', '......', '......', '...###', '...###'])
    expect(select('marquee', [[0, 0]], { sprite }).sprite.selection).toBeNull()
  })

  it('kement köşelerin içini seçer', () => {
    expect(show(select('lasso', [[1, 1], [4, 1], [4, 3], [1, 3]]).sprite.selection))
      .toEqual(['......', '.####.', '.####.', '.####.', '......'])
  })

  it('köşeli kement ilk köşeye tıklanınca tamamlanır', () => {
    const gesture = select('polygonLasso', [[0, 0]])
    expect(gesture.release?.()).toBe(true)
    expect(gesture.press?.({ x: 3, y: 0 })).toBe(false)
    expect(gesture.press?.({ x: 3, y: 3 })).toBe(false)
    expect(gesture.press?.({ x: 0, y: 0 })).toBe(true)
    expect(show(gesture.sprite.selection)).toEqual(['####..', '.###..', '..##..', '...#..', '......'])
  })

  it('sihirli değnek bitişik veya tüm benzer pikselleri seçer', () => {
    const sprite = drawn(['#..#..', '#..#..', '......', '......', '......'])
    expect(show(select('magicWand', [[0, 0]], { sprite }).sprite.selection)[0]).toBe('#.....')
    expect(show(select('magicWand', [[0, 0]], { sprite, contiguous: false }).sprite.selection)[0]).toBe('#..#..')
  })

  it('çizim seçimin dışına çıkmaz', () => {
    const selected = select('marquee', [[1, 1], [3, 2]]).sprite
    const options = { color: RED, eraseColor: 0, brush: { size: 3, shape: 'square' }, pixelPerfect: false, tolerance: 0, contiguous: true } as const
    const stroke = beginGesture('pencil', at(selected), options, { x: 0, y: 2 })
    stroke.move({ x: 5, y: 2 }, NO_MODIFIERS)
    expect(picture(stroke.sprite)).toEqual(['......', '.###..', '.###..', '......', '......'])
    expect(picture(beginGesture('bucket', at(selected), options, { x: 1, y: 1 }).sprite)).toEqual(picture(stroke.sprite))
    expect(beginGesture('bucket', at(selected), options, { x: 0, y: 0 }).sprite).toBe(selected)
  })
})

describe('yüzen parça', () => {
  const shape = ['......', '.##...', '.#....', '.#....', '......']
  function lift(): Floating {
    const sprite = { ...drawn(shape), selection: Mask.rect({ x: 1, y: 1, width: 2, height: 3 }) }
    return liftSelection(sprite, sprite.layers[0].id, sprite.frames[0].id, 0)!
  }
  const moved = (change: Partial<Placement>) => {
    const floating = lift()
    floating.placement = { ...floating.placement, ...change }
    return picture(floating.sprite)
  }

  it('taşınır, aynalanır, büyür; seçim de onunla gider', () => {
    expect(moved({})).toEqual(shape)
    expect(moved({ x: 4, y: 0 })).toEqual(['....##', '....#.', '....#.', '......', '......'])
    expect(moved({ width: -2 })).toEqual(['......', '.##...', '..#...', '..#...', '......'])
    expect(moved({ x: 0, y: 0, width: 4 })).toEqual(['####..', '##....', '##....', '......', '......'])
    const floating = lift()
    floating.placement = { ...floating.placement, x: 3 }
    expect(floating.sprite.selection?.bounds).toEqual({ x: 3, y: 1, width: 2, height: 3 })
  })

  it('90 derecelik dönüşlerde hiçbir piksel kaybolmaz', () => {
    expect(moved({ angle: 180 })).toEqual(['......', '..#...', '..#...', '.##...', '......'])
    const right = moved({ angle: 90 })
    expect(right.map((row) => row.replace(/^\.+|\.+$/g, '')).filter(Boolean)).toEqual(['###', '#'])
    const left = moved({ angle: 270 })
    expect(left.map((row) => row.replace(/^\.+|\.+$/g, '')).filter(Boolean)).toEqual(['#', '###'])
  })

  it('tuvalin dışına taşınıp geri gelince bozulmaz', () => {
    const floating = lift()
    floating.placement = { ...floating.placement, x: -20 }
    expect(picture(floating.sprite).join('')).not.toContain('#')
    floating.placement = { ...floating.placement, x: 1 }
    expect(picture(floating.sprite)).toEqual(shape)
    expect(floating.isMoved).toBe(false)
  })

  const box: Placement = { x: 10, y: 10, width: 8, height: 4, angle: 0 }
  const drag = (handle: Parameters<typeof dragPlacement>[1], dx: number, dy: number, start = box, modifiers = NO_MODIFIERS) =>
    dragPlacement(start, handle, { x: 0, y: 0 }, { x: dx, y: dy }, modifiers)

  it('tutamaklar karşı köşeyi yerinde tutar', () => {
    expect(drag({ x: 1, y: 1 }, 4, 2)).toEqual({ ...box, width: 12, height: 6 })
    expect(drag({ x: -1, y: -1 }, 4, 2)).toEqual({ ...box, x: 14, y: 12, width: 4, height: 2 })
    expect(drag({ x: 1, y: 0 }, 3, 9)).toEqual({ ...box, width: 11 })
    expect(drag({ x: 1, y: 0 }, -12, 0)).toEqual({ ...box, x: 6, width: -4 })
    expect(drag({ x: 1, y: 1 }, 8, 0, box, { constrain: true, fromCenter: false })).toEqual({ ...box, width: 16, height: 8 })
    expect(drag({ x: 1, y: 0 }, 2, 0, box, { constrain: false, fromCenter: true })).toEqual({ ...box, x: 8, width: 12 })
  })

  it('dönmüş kutuda da karşı kenar yerinde kalır', () => {
    const start = { ...box, angle: 30 }
    const [topLeft, , , bottomLeft] = placementCorners(start)
    const after = placementCorners(drag({ x: 1, y: 0 }, 5, 5, start))
    expect(after[0].x).toBeCloseTo(topLeft.x)
    expect(after[0].y).toBeCloseTo(topLeft.y)
    expect(after[3].x).toBeCloseTo(bottomLeft.x)
  })

  it('döndürme Shift ile 15 derecelik adımlarla ilerler', () => {
    const rotate = (constrain: boolean) =>
      dragPlacement(box, 'rotate', { x: 20, y: 12 }, { x: 19, y: 15.5 }, { constrain, fromCenter: false }).angle
    expect(rotate(false)).toBe(35)
    expect(rotate(true)).toBe(30)
  })
})

it('kaldırılan parça arka planda silme rengini bırakır', () => {
  const sprite = drawn(['##', '##'])
  const background = { ...sprite, layers: [{ ...sprite.layers[0], background: true }], selection: Mask.rect({ x: 0, y: 0, width: 1, height: 1 }) } as Sprite
  const floating = liftSelection(background, sprite.layers[0].id, sprite.frames[0].id, rgba(0, 0, 255))!
  floating.placement = { ...floating.placement, x: 1 }
  expect(colorAt(floating.sprite, sprite.frames[0].id, { x: 0, y: 0 })).toBe(rgba(0, 0, 255))
  expect(spriteBounds(floating.sprite)).toEqual({ x: 0, y: 0, width: 2, height: 2 })
})
