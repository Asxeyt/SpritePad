import { describe, expect, it } from 'vitest'
import { commands } from '../../src/commands'
import { ASSIGNABLE, groupCommands } from '../../src/commands/groups'
import { History } from '../../src/core/history'
import { historyRows } from '../../src/core/history-graph'
import { closePane, PANE_SIDES, panesOf, placePane, resizeSplit, showInPane, splitPane, tilePanes, type PaneNode, type PaneSide } from '../../src/core/panes'
import { DEFAULT_SETTINGS, parseSettings } from '../../src/settings'
import { DEFAULT_DOCK, LEFT_HANDED_DOCK, TABBED_DOCK } from '../../src/settings/dock'
import { DEFAULT_LAYOUT, workspaceChoices } from '../../src/settings/layout'
import { fakeUi, testContext } from './helpers'

describe('bölmeler', () => {
  const one: PaneNode = { type: 'pane', id: 1, documentId: 7 }
  const ids = (node: PaneNode) => panesOf(node).map(({ id }) => id)

  it('bölünür, dosyası değişir, boyutlanır, kapanınca yeri kardeşine kalır', () => {
    let root = splitPane(one, 1, 'row', { pane: 2, split: 3 })
    root = splitPane(root, 1, 'column', { pane: 4, split: 5 })
    expect(ids(root)).toEqual([1, 4, 2])
    expect(root).toMatchObject({ type: 'split', direction: 'row', ratio: 0.5, children: [{ direction: 'column' }, { id: 2, documentId: 7 }] })
    root = showInPane(root, 4, 9)
    expect(panesOf(root).map(({ documentId }) => documentId)).toEqual([7, 9, 7])
    expect(resizeSplit(root, 5, 2)).toMatchObject({ ratio: 0.5, children: [{ ratio: 0.9 }, {}] })
    root = closePane(root, 1)
    expect(ids(root)).toEqual([4, 2])
    expect(closePane(root, 2)).toMatchObject({ type: 'pane', id: 4, documentId: 9 })
    expect(closePane(one, 1)).toBe(one)
    expect(showInPane(root, 4, 9)).toBe(root)
  })
})

describe('geçmiş grafiği', () => {
  const lanes = (history: History<number>) => historyRows(history.root).map(({ id, lane, parentRow }) => [id, lane, parentRow])

  it('dallar kendi sütununda durur, gezinince yer değiştirmez', () => {
    const history = new History(0, 'başlangıç')
    for (const step of [1, 2, 3]) history.push(`a${step}`, step)
    history.undo()
    history.undo()
    history.push('b1', 4)
    history.push('b2', 5)
    const expected = [[0, 0, null], [1, 0, 0], [2, 0, 1], [3, 0, 2], [4, 1, 1], [5, 1, 4]]
    expect(lanes(history)).toEqual(expected)
    history.goTo(3)
    expect(lanes(history)).toEqual(expected)
    history.goTo(0)
    history.push('c', 6)
    // İki sütun da başlangıç adımından sonra dolu olduğu için yeni dal üçüncüye geçer.
    expect(lanes(history).at(-1)).toEqual([6, 2, 0])
    history.goTo(5)
    history.goTo(3)
    history.push('a4', 7)
    history.goTo(6)
    history.push('c2', 8)
    expect(lanes(history).slice(-2)).toEqual([[7, 0, 3], [8, 2, 6]])
  })

  it('binlerce adımda da hızlı', () => {
    const history = new History(0, '', 5000)
    for (let i = 1; i < 5000; i++) {
      if (i % 10 === 0) history.goTo(i - 5)
      history.push('x', i)
    }
    const start = performance.now()
    expect(historyRows(history.root)).toHaveLength(5000)
    expect(performance.now() - start).toBeLessThan(200)
  })

  it('zamanda geri, bırakılan dala da uğrar', async () => {
    const app = testContext()
    await app.runner.run('file.new', { width: 4, height: 4, colorMode: 'rgb' })
    const doc = app.workspace.active!
    const label = () => doc.history.current.label
    await app.runner.run('layer.new')
    await app.runner.run('edit.undo')
    await app.runner.run('frame.newEmpty')
    await app.runner.run('edit.older')
    expect(label()).toBe('command.layer.new')
    expect([doc.sprite.layers.length, doc.sprite.frames.length]).toEqual([2, 1])
    await app.runner.run('edit.newer')
    expect(label()).toBe('command.frame.newEmpty')
    expect(app.runner.isEnabled('edit.newer')).toBe(false)
    await app.runner.run('edit.goTo', { step: 0 })
    expect(doc.sprite.layers).toHaveLength(1)
    expect(app.runner.isEnabled('edit.older')).toBe(false)
  })
})

describe('çalışma alanı', () => {
  it('hazır yerleşim uygulanır, kullanıcınınki saklanır ve geri okunur', async () => {
    const app = testContext({ ui: fakeUi() })
    const settings = () => app.context.settings.get()
    await app.runner.run('app.setWorkspace', { id: 'leftHanded' })
    expect(settings()).toMatchObject({ dock: LEFT_HANDED_DOCK, theme: DEFAULT_SETTINGS.theme })
    await app.runner.run('view.toggleHistory')
    await app.runner.run('app.saveWorkspace', { name: ' Benim ' })
    await app.runner.run('app.setWorkspace', { id: 'default' })
    expect(settings()).toMatchObject(DEFAULT_LAYOUT)
    await app.runner.run('app.setWorkspace', { id: 'user:Benim' })
    expect(settings()).toMatchObject({ dock: LEFT_HANDED_DOCK, showHistory: true })
    await app.runner.run('app.saveWorkspace', { name: 'Benim' })
    expect(settings().workspaces).toHaveLength(1)
    const read = parseSettings(JSON.parse(JSON.stringify(settings())))
    expect(read).toEqual(settings())
  })

  it('bozuk yerleşim varsayılana döner, gizli paneller açılışta geri gelir', () => {
    const read = parseSettings({ hidePanels: true, dock: { left: 5 }, showPreview: false, workspaces: [{ name: 'x', layout: { dock: TABBED_DOCK, toolbarColumns: -1 } }, { name: 3 }, null] })
    expect(read).toMatchObject({ hidePanels: false, dock: DEFAULT_DOCK, showPreview: true })
    expect(parseSettings({ previewAtStart: false, showPreview: false }).showPreview).toBe(false)
    expect(read.workspaces).toEqual([{ name: 'x', layout: { ...DEFAULT_LAYOUT, dock: TABBED_DOCK } }])
    expect(new Set(workspaceChoices([]).map(({ layout }) => JSON.stringify(layout))).size).toBe(6)
  })

  it('kısayol listesinde her komut bir başlığın altındadır', () => {
    const listed = groupCommands(ASSIGNABLE).flatMap(({ ids }) => ids)
    expect(ASSIGNABLE.filter((id) => !listed.includes(id))).toEqual([])
    expect(listed).toHaveLength(ASSIGNABLE.length)
    expect(Object.keys(commands).length - ASSIGNABLE.length).toBe(13)
  })
})

describe('yan yana sayfalar', () => {
  const sizes = (node: PaneNode): unknown => (node.type === 'pane' ? node.documentId : [node.direction, ...node.children.map(sizes)])

  it('sayfa istenen kenara konur', () => {
    const one: PaneNode = { type: 'pane', id: 1, documentId: 7 }
    const place = (side: PaneSide) => sizes(placePane(one, 1, side, { added: 8, kept: 7 }, { added: 2, kept: 3, split: 4 }))
    expect(PANE_SIDES.map(place)).toEqual([['row', 8, 7], ['row', 7, 8], ['column', 8, 7], ['column', 7, 8]])
  })

  it('açık sayfalar dizilir', () => {
    let id = 0
    const tile = (...documents: number[]) => sizes(tilePanes(documents, () => ++id))
    expect(tile(1)).toBe(1)
    expect(tile(1, 2)).toEqual(['row', 1, 2])
    expect(tile(1, 2, 3, 4)).toEqual(['row', ['column', 1, 2], ['column', 3, 4]])
  })
})
