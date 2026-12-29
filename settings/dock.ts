/** Yeri değiştirilebilen paneller. */
export const PANELS = ['tools', 'color', 'timeline', 'history', 'tileset'] as const
export type PanelId = (typeof PANELS)[number]

export const DOCK_SIDES = ['left', 'right', 'top', 'bottom'] as const
export type DockSide = (typeof DOCK_SIDES)[number]

/** Aynı yeri paylaşan paneller; birden çoksa sekme olurlar. */
export interface DockGroup {
  readonly panels: readonly PanelId[]
  readonly active: PanelId
  /** Aynı sıradaki komşularına göre boyu */
  readonly share: number
}

/** Kenara paralel bir sıra: yanlarda üst üste, üstte ve altta yan yana duran gruplar. */
export interface DockLine {
  /** Kenardan tuvale doğru kalınlığı, piksel */
  readonly size: number
  readonly groups: readonly DockGroup[]
}

/** Sıralar soldan sağa veya yukarıdan aşağıya dizilidir. */
export type Dock = { readonly [Side in DockSide]: readonly DockLine[] }

/** Panelin bırakılacağı yer. Numaralar, panel eski yerinden alınmadan öncekilerdir. */
export type DockTarget =
  | { readonly type: 'tab'; readonly side: DockSide; readonly line: number; readonly group: number; readonly index?: number }
  /** Sıradaki group numaralı grubun önü */
  | { readonly type: 'group'; readonly side: DockSide; readonly line: number; readonly group: number }
  /** line numaralı sıranın önü */
  | { readonly type: 'line'; readonly side: DockSide; readonly line: number }

export const LINE_RANGE = [80, 1200] as const

const single = (panel: PanelId, size: number): DockLine => ({ size, groups: [{ panels: [panel], active: panel, share: 1 }] })
const tabs = (panels: readonly PanelId[], size: number): DockLine => ({ size, groups: [{ panels, active: panels[0], share: 1 }] })

/** Panelin tek başına, rahat göründüğü kalınlık. */
const PANEL_SIZES: Record<PanelId, { readonly beside: number; readonly across: number }> = {
  tools: { beside: 120, across: 92 },
  color: { beside: 244, across: 300 },
  timeline: { beside: 300, across: 206 },
  history: { beside: 208, across: 180 },
  tileset: { beside: 228, across: 200 },
}

export const isBeside = (side: DockSide): boolean => side === 'left' || side === 'right'

export const sizeFor = (panel: PanelId, side: DockSide): number => PANEL_SIZES[panel][isBeside(side) ? 'beside' : 'across']

export const DEFAULT_DOCK: Dock = {
  left: [single('tools', 120)],
  right: [single('tileset', 228), single('history', 208), single('color', 244)],
  top: [],
  bottom: [single('timeline', 206)],
}

export const LEFT_HANDED_DOCK: Dock = {
  left: [single('color', 244), single('history', 208), single('tileset', 228)],
  right: [single('tools', 120)],
  top: [],
  bottom: [single('timeline', 206)],
}

/** Her şey sağda, tek yerde sekme sekme. */
export const TABBED_DOCK: Dock = {
  left: [],
  right: [tabs(['tools', 'color', 'timeline', 'history', 'tileset'], 300)],
  top: [],
  bottom: [],
}

export interface PanelPlace {
  readonly side: DockSide
  readonly line: number
  readonly group: number
}

export function findPanel(dock: Dock, panel: PanelId): PanelPlace | null {
  for (const side of DOCK_SIDES) {
    for (const [line, { groups }] of dock[side].entries()) {
      const group = groups.findIndex(({ panels }) => panels.includes(panel))
      if (group >= 0) return { side, line, group }
    }
  }
  return null
}

const changeLine = (dock: Dock, side: DockSide, line: number, change: (line: DockLine) => DockLine): Dock =>
  ({ ...dock, [side]: dock[side].map((item, index) => (index === line ? change(item) : item)) })

const changeGroup = (dock: Dock, { side, line, group }: PanelPlace, change: (group: DockGroup) => DockGroup): Dock =>
  changeLine(dock, side, line, (item) => ({ ...item, groups: item.groups.map((other, index) => (index === group ? change(other) : other)) }))

/** Paneli yerinden alır; boşalan grup ve sıralar kalkar. */
function without(dock: Dock, panel: PanelId): Dock {
  const strip = ({ size, groups }: DockLine): DockLine => ({
    size,
    groups: groups.flatMap((group) => {
      if (!group.panels.includes(panel)) return [group]
      const panels = group.panels.filter((item) => item !== panel)
      if (panels.length === 0) return []
      const index = group.panels.indexOf(panel)
      return [{ ...group, panels, active: group.active === panel ? panels[Math.min(index, panels.length - 1)] : group.active }]
    }),
  })
  return Object.fromEntries(DOCK_SIDES.map((side) => [side, dock[side].map(strip).filter(({ groups }) => groups.length > 0)])) as unknown as Dock
}

/** Paneli yeni yerine taşır ve orada öne getirir. */
export function movePanel(dock: Dock, panel: PanelId, target: DockTarget): Dock {
  const from = findPanel(dock, panel)
  const { side, line } = target
  // Panel eski yerinden çıkınca ondan sonraki numaralar bir kayar.
  const source = from && dock[from.side][from.line]
  const isAlone = source !== null && source.groups[from!.group].panels.length === 1
  const leavesLine = isAlone && source.groups.length === 1
  const base = without(dock, panel)
  const shiftLine = leavesLine && from!.side === side && from!.line < line ? 1 : 0
  const isSameLine = from?.side === side && from.line === line

  if (target.type === 'line') {
    const size = leavesLine && isBeside(from!.side) === isBeside(side) ? source.size : sizeFor(panel, side)
    return { ...base, [side]: base[side].toSpliced(line - shiftLine, 0, single(panel, size)) }
  }
  // Kendi başına durduğu sıraya bırakılmak bir şey değiştirmez.
  if (isSameLine && leavesLine) return dock
  const group = target.group - (isSameLine && isAlone && from.group < target.group ? 1 : 0)
  if (target.type === 'group') {
    const shares = base[side][line - shiftLine].groups.map(({ share }) => share)
    const share = shares.reduce((sum, item) => sum + item, 0) / shares.length
    return changeLine(base, side, line - shiftLine, (item) => ({
      ...item, groups: item.groups.toSpliced(group, 0, { panels: [panel], active: panel, share }),
    }))
  }
  if (isSameLine && isAlone && from.group === target.group) return dock
  return changeGroup(base, { side, line: line - shiftLine, group }, (item) => {
    const before = dock[side][line].groups[target.group].panels.slice(0, target.index ?? Infinity).filter((other) => other !== panel).length
    return { ...item, panels: item.panels.toSpliced(before, 0, panel), active: panel }
  })
}

/** Panel o kenarda, tuvale en yakın sırada tek başına durur. */
export const dockAt = (dock: Dock, panel: PanelId, side: DockSide): Dock =>
  movePanel(dock, panel, { type: 'line', side, line: side === 'left' || side === 'top' ? dock[side].length : 0 })

/** Panel, diğerinin yanına sekme olur. */
export function dockWith(dock: Dock, panel: PanelId, other: PanelId): Dock {
  const place = findPanel(dock, other)
  return place && panel !== other ? movePanel(dock, panel, { type: 'tab', ...place }) : dock
}

/** Panelin sekmesini öne getirir. */
export function showPanel(dock: Dock, panel: PanelId): Dock {
  const place = findPanel(dock, panel)
  if (!place || dock[place.side][place.line].groups[place.group].active === panel) return dock
  return changeGroup(dock, place, (group) => ({ ...group, active: panel }))
}

export const resizeLine = (dock: Dock, side: DockSide, line: number, size: number): Dock =>
  changeLine(dock, side, line, (item) => ({ ...item, size: Math.round(Math.min(LINE_RANGE[1], Math.max(LINE_RANGE[0], size))) }))

/** İki komşu grubun arasındaki çizgiyi kaydırır. ratio: ilkinin, ikisinin toplamındaki payı. */
export function resizeGroups(dock: Dock, side: DockSide, line: number, [first, second]: readonly [number, number], ratio: number): Dock {
  return changeLine(dock, side, line, (item) => {
    const total = item.groups[first].share + item.groups[second].share
    const part = total * Math.min(0.9, Math.max(0.1, ratio))
    return {
      ...item,
      groups: item.groups.map((group, index) => (index === first ? { ...group, share: part } : index === second ? { ...group, share: total - part } : group)),
    }
  })
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null

/** Dosyadan okunan yerleşimi denetler: her panel tam bir kez bulunur, eksik olanlar varsayılan kenarına eklenir. */
export function parseDock(value: unknown): Dock | undefined {
  if (!isObject(value)) return undefined
  const seen = new Set<PanelId>()
  const readGroup = (group: unknown): DockGroup[] => {
    if (!isObject(group) || !Array.isArray(group.panels)) return []
    const panels = group.panels.filter((panel): panel is PanelId => PANELS.includes(panel) && !seen.has(panel) && Boolean(seen.add(panel)))
    if (panels.length === 0) return []
    const share = typeof group.share === 'number' && group.share > 0.01 && group.share < 100 ? group.share : 1
    return [{ panels, active: panels.find((panel) => panel === group.active) ?? panels[0], share }]
  }
  const readLine = (line: unknown, side: DockSide): DockLine[] => {
    const groups = isObject(line) && Array.isArray(line.groups) ? line.groups.flatMap(readGroup) : []
    if (groups.length === 0) return []
    const { size } = line as { size: unknown }
    const isValid = typeof size === 'number' && Number.isInteger(size) && size >= LINE_RANGE[0] && size <= LINE_RANGE[1]
    return [{ size: isValid ? size : sizeFor(groups[0].active, side), groups }]
  }
  let dock = Object.fromEntries(DOCK_SIDES.map((side) => {
    const lines = value[side]
    return [side, Array.isArray(lines) ? lines.flatMap((line) => readLine(line, side)) : []]
  })) as unknown as Dock
  if (seen.size === 0) return undefined
  for (const panel of PANELS) if (!seen.has(panel)) dock = dockAt(dock, panel, findPanel(DEFAULT_DOCK, panel)!.side)
  return dock
}

/** Öndeki sekme dışında aynı mı? */
export function isSameDock(a: Dock, b: Dock): boolean {
  const shape = (dock: Dock): string => JSON.stringify(DOCK_SIDES.map((side) => dock[side].map(({ size, groups }) => [size, groups.map(({ panels, share }) => [panels, share])])))
  return a === b || shape(a) === shape(b)
}
