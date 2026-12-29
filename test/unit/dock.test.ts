import { describe, expect, it } from 'vitest'
import { parseSettings } from '../../src/settings'
import {
  DEFAULT_DOCK, dockAt, DOCK_SIDES, dockWith, findPanel, movePanel, PANELS, parseDock, resizeGroups, resizeLine, showPanel, TABBED_DOCK,
  type Dock, type DockTarget,
} from '../../src/settings/dock'
import { isInFront, DEFAULT_LAYOUT } from '../../src/settings/layout'

/** 'left: tools | right: tileset / history, color* ' gibi: sıralar '/', gruplar ';', sekmeler ',' ile ayrılır. */
const draw = (dock: Dock): string =>
  DOCK_SIDES.filter((side) => dock[side].length > 0)
    .map((side) => `${side}: ${dock[side].map(({ groups }) => groups.map(({ panels }) => panels.join(',')).join(';')).join(' / ')}`)
    .join(' | ')

const isWhole = (dock: Dock): boolean => {
  const all = DOCK_SIDES.flatMap((side) => dock[side].flatMap(({ groups }) => groups.flatMap(({ panels, active }) => {
    expect(panels).toContain(active)
    return panels
  })))
  return all.length === PANELS.length && new Set(all).size === PANELS.length
}

describe('taşınabilir paneller', () => {
  it('panel kenara, araya ve başka panelin üstüne taşınır', () => {
    expect(draw(DEFAULT_DOCK)).toBe('left: tools | right: tileset / history / color | bottom: timeline')
    const right = dockAt(DEFAULT_DOCK, 'tools', 'right')
    expect(draw(right)).toBe('right: tools / tileset / history / color | bottom: timeline')
    const stacked = dockWith(dockWith(DEFAULT_DOCK, 'tools', 'color'), 'timeline', 'color')
    expect(draw(stacked)).toBe('right: tileset / history / color,tools,timeline')
    expect(stacked.right[2].groups[0].active).toBe('timeline')
    const below = movePanel(DEFAULT_DOCK, 'history', { type: 'group', side: 'right', line: 2, group: 1 })
    expect(draw(below)).toBe('left: tools | right: tileset / color;history | bottom: timeline')
    // Kenardan tuvale: yeni sıra her zaman tuvalin yanında açılır.
    expect(draw(dockAt(DEFAULT_DOCK, 'color', 'left'))).toBe('left: tools / color | right: tileset / history | bottom: timeline')
    expect(draw(dockAt(DEFAULT_DOCK, 'color', 'bottom'))).toContain('bottom: color / timeline')
  })

  it('kendi yerine bırakılan panel yerinde kalır, sekme sırası değişir', () => {
    expect(movePanel(DEFAULT_DOCK, 'tools', { type: 'tab', side: 'left', line: 0, group: 0 })).toBe(DEFAULT_DOCK)
    expect(draw(movePanel(DEFAULT_DOCK, 'tools', { type: 'line', side: 'left', line: 1 }))).toBe(draw(DEFAULT_DOCK))
    const first = movePanel(TABBED_DOCK, 'color', { type: 'tab', side: 'right', line: 0, group: 0, index: 0 })
    expect(first.right[0].groups[0].panels.slice(0, 2)).toEqual(['color', 'tools'])
    const last = movePanel(TABBED_DOCK, 'tools', { type: 'tab', side: 'right', line: 0, group: 0 })
    expect(last.right[0].groups[0].panels.at(-1)).toBe('tools')
    // Boyu, yön değişmedikçe korunur.
    expect(movePanel(resizeLine(DEFAULT_DOCK, 'right', 2, 400), 'color', { type: 'line', side: 'left', line: 0 }).left[0].size).toBe(400)
    expect(movePanel(resizeLine(DEFAULT_DOCK, 'right', 2, 900), 'color', { type: 'line', side: 'bottom', line: 0 }).bottom[0].size).toBe(300)
  })

  it('rastgele taşımalarda hiçbir panel kaybolmaz veya çoğalmaz', () => {
    let seed = 7
    const random = (limit: number): number => (seed = (seed * 48271) % 2147483647) % limit
    let dock = DEFAULT_DOCK
    for (let i = 0; i < 4000; i++) {
      const panel = PANELS[random(PANELS.length)]
      const side = DOCK_SIDES[random(4)]
      const lines = dock[side]
      let target: DockTarget = { type: 'line', side, line: random(lines.length + 1) }
      if (lines.length > 0 && random(3) > 0) {
        const line = random(lines.length)
        const { groups } = lines[line]
        target = random(2) ? { type: 'group', side, line, group: random(groups.length + 1) } : { type: 'tab', side, line, group: random(groups.length) }
      }
      const before = target.type === 'tab' ? dock[side][target.line].groups[target.group].panels : null
      dock = movePanel(dock, panel, target)
      expect(isWhole(dock)).toBe(true)
      if (before) expect(dock[side].some(({ groups }) => groups.some(({ panels }) => panels.includes(panel) && before.every((item) => panels.includes(item))))).toBe(true)
      expect(parseDock(JSON.parse(JSON.stringify(dock)))).toEqual(dock)
    }
  })

  it('boylar sınırların içinde kalır', () => {
    expect(resizeLine(DEFAULT_DOCK, 'right', 0, 5).right[0].size).toBe(80)
    const two = movePanel(DEFAULT_DOCK, 'history', { type: 'group', side: 'right', line: 2, group: 0 })
    const [a, b] = resizeGroups(two, 'right', 1, [0, 1], 5).right[1].groups
    expect([a.share, b.share].map((share) => Math.round(share * 10))).toEqual([18, 2])
  })

  it('bozuk yerleşim onarılır, eski ayarlar yeni düzene çevrilir', () => {
    const broken = parseDock({ left: [{ size: 1, groups: [{ panels: ['color', 'color', 'yok'], active: 'x' }] }], right: 'x' })!
    expect(isWhole(broken)).toBe(true)
    expect(broken.left[0].size).toBe(244)
    expect(parseDock({})).toBeUndefined()
    const old = parseSettings({ toolbarSide: 'right', panelSide: 'left', timelineSide: 'top', panelWidth: 300, timelineHeight: 200 })
    expect(draw(old.dock)).toBe('left: color / history / tileset | right: tools | top: timeline')
    expect([old.dock.left[0].size, old.dock.top[0].size]).toEqual([300, 226])
    expect(draw(parseSettings({ toolbarSide: 'right' }).dock)).toBe('right: tileset / history / color / tools | bottom: timeline')
  })

  it('arkada kalan sekme önde sayılmaz', () => {
    const layout = { ...DEFAULT_LAYOUT, dock: TABBED_DOCK }
    expect([isInFront(layout, 'tools'), isInFront(layout, 'color')]).toEqual([true, false])
    expect(isInFront({ ...layout, showToolbar: false }, 'color')).toBe(true)
    expect(isInFront({ ...layout, dock: showPanel(TABBED_DOCK, 'timeline') }, 'timeline')).toBe(true)
    expect(findPanel(TABBED_DOCK, 'history')).toEqual({ side: 'right', line: 0, group: 0 })
  })
})
