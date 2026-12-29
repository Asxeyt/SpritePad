import { describe, expect, it, vi } from 'vitest'
import type { FormValues } from '../../src/commands/forms'
import { rgba } from '../../src/core/color'
import { Mask } from '../../src/core/mask'
import { drawOnCel, type Layer, type Sprite } from '../../src/core/sprite'
import { fakeUi, picture, testContext } from './helpers'

const RED = rgba(255, 0, 0)

async function open(ui = fakeUi()) {
  const setup = testContext({ ui })
  await setup.runner.run('file.new', { width: 6, height: 4, colorMode: 'rgb' })
  const document = setup.workspace.active!
  const draw = (...points: [number, number][]) =>
    document.apply('tool.pencil', (sprite) =>
      drawOnCel(sprite, document.layerId, document.frameId, (draft) => points.forEach(([x, y]) => draft.setPixel(x, y, RED))),
    )
  const select = (x: number, y: number, width: number, height: number) =>
    document.apply('command.select.all', (sprite) => ({ ...sprite, selection: Mask.rect({ x, y, width, height }) }))
  return { ...setup, document, draw, select, ui, look: () => picture(document.visibleSprite) }
}
const names = (layers: readonly Layer[]): string =>
  layers.map((layer) => (layer.type === 'group' ? `${layer.name}(${names(layer.children)})` : layer.name)).join(', ')

describe('katman komutları', () => {
  it('ekler, çoğaltır, gruplar, siler; etkin katman hep geçerlidir', async () => {
    const { runner, document, ui } = await open()
    await runner.run('layer.new')
    expect(document.layer.name).toBe('Katman 2')
    await runner.run('layer.duplicate')
    expect(names(document.sprite.layers)).toBe('Katman 1, Katman 2, Katman 2 kopyası')
    await runner.run('layer.group')
    await runner.run('layer.moveDown')
    expect(names(document.sprite.layers)).toBe('Katman 1, Grup 1(Katman 2 kopyası), Katman 2')
    await runner.run('layer.delete')
    expect(names(document.sprite.layers)).toBe('Katman 1, Katman 2')
    await runner.run('layer.delete')
    await runner.run('layer.delete')
    expect(ui.showNotice).toHaveBeenCalledWith('notice.lastLayer')
    expect(document.sprite.layers).toHaveLength(1)
  })

  it('geri alınca o adımdaki katmana dönülür', async () => {
    const { runner, document } = await open()
    const first = document.layerId
    await runner.run('layer.new')
    const second = document.layerId
    document.undo()
    expect(document.layerId).toBe(first)
    document.redo()
    expect(document.layerId).toBe(second)
  })

  it('gruptan çıkarır, üstteki ve alttakine geçer', async () => {
    const { runner, document } = await open()
    await runner.run('layer.new')
    await runner.run('layer.group')
    await runner.run('layer.selectBelow')
    expect(document.layer.name).toBe('Katman 2')
    await runner.run('layer.moveUp')
    expect(names(document.sprite.layers)).toBe('Katman 1, Grup 1(), Katman 2')
  })

  it('özellikler penceresi önizler, onaylanınca tek adım ekler', async () => {
    const preview = vi.fn()
    const ui = fakeUi({
      askForm: async (form) => {
        const values: FormValues = { name: 'Yüz', opacity: 50, blendMode: 'multiply' }
        preview((form.preview!(values) as Sprite).layers[0])
        return values
      },
    })
    const { runner, document } = await open(ui)
    await runner.run('layer.properties')
    const expected = { name: 'Yüz', opacity: 128, blendMode: 'multiply' }
    expect(preview).toHaveBeenCalledWith(expect.objectContaining(expected))
    expect(document.layer).toMatchObject(expected)
    expect(document.history.size).toBe(2)
  })

  it('kilitli, gizli katmana ve gruba dokunmaz', async () => {
    const { runner, document, draw, look, ui } = await open()
    draw([0, 0])
    const before = look()
    await runner.run('layer.toggleLock')
    await runner.run('edit.fill')
    expect(ui.showNotice).toHaveBeenLastCalledWith('notice.locked')
    await runner.run('layer.toggleLock')
    await runner.run('layer.toggleVisible')
    await runner.run('edit.delete')
    expect(ui.showNotice).toHaveBeenLastCalledWith('notice.hidden')
    await runner.run('layer.toggleVisible')
    await runner.run('layer.group')
    await runner.run('edit.cut')
    expect(ui.showNotice).toHaveBeenLastCalledWith('notice.group')
    expect(look()).toEqual(before)
    expect(document.drawingObstacle).toBe('notice.group')
  })
})

describe('seçim ve pano', () => {
  it('keser, yapıştırır; yapıştırılan parça bırakılana kadar geri alınabilir', async () => {
    const { runner, document, draw, select, look, editor } = await open()
    draw([0, 0], [1, 0], [5, 3])
    select(0, 0, 2, 2)
    await runner.run('edit.cut')
    expect(look()).toEqual(['......', '......', '......', '.....#'])
    await runner.run('edit.paste')
    expect(editor.get().tool).toBe('move')
    expect(look()[0]).toBe('##....')
    const steps = document.history.size
    await runner.run('edit.undo')
    expect(look()[0]).toBe('......')
    expect(document.history.size).toBe(steps)

    await runner.run('edit.paste')
    document.floating!.placement = { ...document.floating!.placement, x: 3, y: 1 }
    document.floatingChanged()
    await runner.run('select.none')
    expect(look()).toEqual(['......', '...##.', '......', '.....#'])
  })

  it('başka renk modundaki sprite’a da yapıştırır', async () => {
    const { runner, workspace, draw } = await open()
    draw([2, 2])
    await runner.run('edit.copy')
    await runner.run('file.new', { width: 6, height: 4, colorMode: 'indexed' })
    await runner.run('edit.paste')
    workspace.active!.commitFloating()
    expect(picture(workspace.active!.sprite)[2]).toBe('..#...')
  })

  it('siler: seçim varsa içini, yoksa cel’i; kaldırılmış parçayı da', async () => {
    const { runner, document, draw, select, look } = await open()
    draw([0, 0], [3, 3])
    select(0, 0, 1, 1)
    await runner.run('edit.delete')
    expect(look()).toEqual(['......', '......', '......', '...#..'])
    select(3, 3, 1, 1)
    await runner.run('edit.flipHorizontal')
    expect(document.floating).not.toBeNull()
    await runner.run('edit.delete')
    expect(look().join('')).not.toContain('#')
    expect(document.floating).toBeNull()
    document.undo()
    expect(look()[3]).toBe('...#..')
    await runner.run('select.none')
    await runner.run('edit.delete')
    expect(document.sprite.cels.size).toBe(0)
  })

  it('kenar çizer, doldurur, seçimi değiştirir', async () => {
    const { runner, select, look, document } = await open()
    select(1, 0, 4, 4)
    await runner.run('edit.stroke', { width: 1 })
    expect(look()).toEqual(['.####.', '.#..#.', '.#..#.', '.####.'])
    await runner.run('select.shrink', { size: 1 })
    await runner.run('edit.fill')
    expect(look()[1]).toBe('.####.')
    await runner.run('select.invert')
    expect(document.sprite.selection!.has(2, 1)).toBe(false)
    expect(document.sprite.selection!.has(0, 0)).toBe(true)
  })

  it('yalnızca seçim değişirse kaydetme gerekmez', async () => {
    const { runner, document } = await open()
    await runner.run('select.all')
    expect(document.isModified).toBe(false)
    expect(document.canUndo).toBe(true)
    await runner.run('edit.fill')
    expect(document.isModified).toBe(true)
  })

  it('seçim yokken cel’i çevirir ve döndürür', async () => {
    const { runner, draw, look } = await open()
    draw([0, 0], [1, 0], [0, 1])
    await runner.run('edit.flipHorizontal')
    expect(look().slice(0, 2)).toEqual(['....##', '.....#'])
    await runner.run('edit.rotate180')
    expect(look().slice(2)).toEqual(['#.....', '##....'])
  })
})

describe('sprite komutları', () => {
  it('kırpar, boş kenarları atar, ortalar', async () => {
    const { runner, draw, select, look, document } = await open()
    draw([1, 1], [2, 1])
    await runner.run('sprite.center')
    expect(look()).toEqual(['......', '..##..', '......', '......'])
    select(2, 0, 4, 3)
    await runner.run('sprite.crop')
    expect(look()).toEqual(['....', '##..', '....'])
    expect(document.sprite.selection).toBeNull()
    await runner.run('sprite.trim')
    expect(look()).toEqual(['##'])
    await runner.run('sprite.size', { width: 4, height: 2, method: 'nearest' })
    expect(look()).toEqual(['####', '####'])
    await runner.run('sprite.canvasSize', { x: -1, y: 0, width: 6, height: 2 })
    expect(look()).toEqual(['.####.', '.####.'])
  })
})

describe('dosyalar', () => {
  it('katmanlı sprite PNG’ye yazılmadan önce sorulur', async () => {
    const written: string[] = []
    const files = {
      open: async () => [],
      chooseSavePath: async (name: string, formats: readonly unknown[]) =>
        formats.length > 1 ? { path: '/a.png', name: 'a.png' } : { path: `/${name}`, name },
      write: async (file: { path: string }) => void written.push(file.path),
      existing: async () => [],
      writeBeside: async () => {},
    }
    const askChoice = vi.fn(async () => 2)
    const { runner, workspace } = testContext({ files, ui: fakeUi({ askChoice }) })
    await runner.run('file.new', { width: 2, height: 2, colorMode: 'rgb' })
    await runner.run('layer.new')
    await runner.run('file.save')
    expect(written).toEqual([])
    askChoice.mockResolvedValue(0)
    await runner.run('file.save')
    expect(written).toEqual(['/Adsız 1.aseprite'])
    expect(workspace.active!.isModified).toBe(false)
    await runner.run('file.export', { kind: 'png', frames: 'all', scale: 1, loops: true })
    expect(written).toEqual(['/Adsız 1.aseprite', '/Adsız 1.png'])
  })

  it('kapatılan sprite geçmişiyle geri gelir', async () => {
    const { runner, workspace, draw, look } = await open()
    draw([0, 0])
    workspace.close(workspace.active!.id)
    expect(workspace.active).toBeNull()
    await runner.run('file.reopenClosed')
    expect(look()[0]).toBe('#.....')
    expect(workspace.active!.undo()).toBe(true)
    expect(await runner.run('file.reopenClosed')).toBe(false)
  })
})
