import { useRef, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { create } from 'zustand'
import type { SpriteDocument } from '../../core/workspace'
import type { MessageKey } from '../../i18n'
import { RANGES, type Settings } from '../../settings'
import {
  DOCK_SIDES, findPanel, isBeside, LINE_RANGE, movePanel, PANELS, resizeGroups, resizeLine, showPanel, sizeFor,
  type DockSide, type DockTarget, type PanelId,
} from '../../settings/dock'
import { PANEL_FLAGS } from '../../settings/layout'
import { ColorPanel } from './ColorPanel'
import { openContextMenu, type ContextItem } from './ContextMenu'
import { startDrag } from './drag'
import { HistoryPanel } from './HistoryPanel'
import { Icon } from './icons'
import { updateSettings, useSettings, useTranslate, workspace } from './store'
import { TilesetPanel } from './TilesetPanel'
import { Timeline } from './Timeline'
import { Toolbar } from './Toolbar'

export const PANEL_NAMES: Record<PanelId, MessageKey> = {
  tools: 'toolbar.label', color: 'color.panel', timeline: 'timeline.layers', history: 'history.title', tileset: 'tileset.panel',
}

const TOGGLES = {
  tools: 'view.toggleToolbar', color: 'view.toggleColorPanel', timeline: 'view.toggleTimeline', history: 'view.toggleHistory',
} as const

const CLOSABLE = ['tools', 'timeline', 'color', 'history'] as const

/** Kapatılan her şeyin geri açıldığı düğme. */
export function PanelsButton() {
  const t = useTranslate()
  const name = t('menu.panels')
  return (
    <button
      className="icon-button settings-button" aria-label={name} title={t('dock.panels.hint')}
      onClick={(event) => {
        const settings = useSettings.getState()
        const { left, bottom } = event.currentTarget.getBoundingClientRect()
        openContextMenu({ preventDefault() {}, clientX: left, clientY: bottom }, [
          ...CLOSABLE.map((panel): ContextItem => ({
            // Arkadaki sekme de açıktır; listeden seçmek onu öne getirir.
            id: TOGGLES[panel], label: t(PANEL_NAMES[panel]), isChecked: settings[PANEL_FLAGS[panel]],
          })),
          { id: 'view.togglePreview', isChecked: settings.showPreview },
          { id: 'view.toggleToolOptions', isChecked: settings.showToolOptions },
          { id: 'view.toggleStatusBar', isChecked: settings.showStatusBar },
          'separator',
          { id: 'app.setWorkspace', args: { id: 'default' }, label: t('dock.reset') },
        ])
      }}
    >
      <Icon name="panels" />
    </button>
  )
}

const CONTENT: Record<PanelId, (document: SpriteDocument) => ReactNode> = {
  tools: () => <Toolbar />,
  color: (document) => <ColorPanel document={document} />,
  timeline: (document) => <Timeline document={document} />,
  history: (document) => <HistoryPanel key={document.id} document={document} />,
  tileset: (document) => <TilesetPanel document={document} />,
}

const isVisible = (settings: Settings, document: SpriteDocument, panel: PanelId): boolean =>
  panel === 'tileset' ? document.layer.type === 'tilemap' : settings[PANEL_FLAGS[panel]]

/** Bir kenardaki bütün paneller. */
export function DockArea({ side, document }: { side: DockSide; document: SpriteDocument }) {
  const settings = useSettings()
  const { dock, hidePanels, toolbarColumns } = settings
  const lines = dock[side]
    .map(({ size, groups }, line) => ({
      size, line,
      groups: groups
        .map((group, index) => ({ ...group, index, panels: group.panels.filter((panel) => isVisible(settings, document, panel)) }))
        .filter(({ panels }) => panels.length > 0),
    }))
    .filter(({ groups }) => groups.length > 0)
  if (hidePanels || lines.length === 0) return null

  return (
    <div className={`dock ${side} ${isBeside(side) ? 'beside' : 'across'}`}>
      {lines.map(({ size, line, groups }) => {
        // Araçlar tek başınayken düğmelerinin kapladığı kadar yer tutar.
        const isToolbar = groups.every(({ panels }) => panels.length === 1 && panels[0] === 'tools')
        return (
          <div
            key={groups.map(({ panels }) => panels.join()).join(';')}
            className={isToolbar ? 'dock-line toolbar-only' : 'dock-line'}
            style={isToolbar ? { '--columns': toolbarColumns } as CSSProperties : { [isBeside(side) ? 'width' : 'height']: size }}
          >
            {groups.map(({ index, panels, active, share }, position) => {
              const shown = panels.includes(active) ? active : panels[0]
              const previous = groups[position - 1]
              return [
                previous && (
                  <GroupHandle
                    key={`handle-${index}`} side={side} line={line} indexes={[previous.index, index]}
                    ratio={previous.share / (previous.share + share)}
                  />
                ),
                <section key={panels.join()} className="dock-group" style={{ flexGrow: share }} data-side={side} data-line={line} data-group={index}>
                  <PanelTabs panels={panels} shown={shown} order={dock[side][line].groups[index].panels} />
                  <div className="dock-body" key={shown}>{CONTENT[shown](document)}</div>
                </section>,
              ]
            })}
            {!(isToolbar && !isBeside(side)) && <LineHandle side={side} line={line} isToolbar={isToolbar} />}
          </div>
        )
      })}
    </div>
  )
}

/** Panelin adı; sürükleyince panel taşınır, sağ tıklayınca yerleri listelenir. */
function PanelTabs({ panels, shown, order }: { panels: readonly PanelId[]; shown: PanelId; order: readonly PanelId[] }) {
  const t = useTranslate()
  const openMenu = (event: { preventDefault(): void; clientX: number; clientY: number }, panel: PanelId): void => {
    const settings = useSettings.getState()
    const place = findPanel(settings.dock, panel)
    const others = PANELS.filter((other) => other !== panel && !panels.includes(other) && isVisible(settings, workspace.active!, other))
    const closed = CLOSABLE.filter((other) => !settings[PANEL_FLAGS[other]])
    const items: ContextItem[] = [
      ...DOCK_SIDES.map((side): ContextItem => ({
        id: 'view.dockPanel', args: { panel, side }, label: t(`dock.move.${side}`), isChecked: place?.side === side && panels.length === 1,
      })),
      ...(others.length > 0 ? ['separator' as const] : []),
      ...others.map((other): ContextItem => ({ id: 'view.dockPanel', args: { panel, with: other }, label: t('dock.tabWith', { name: t(PANEL_NAMES[other]) }) })),
      ...(panel === 'tileset' ? [] : ['separator' as const, { id: 'view.closePanel' as const, args: { panel }, label: t('panel.close') }]),
      ...closed.map((other): ContextItem => ({ id: TOGGLES[other], label: t('dock.open', { name: t(PANEL_NAMES[other]) }) })),
    ]
    openContextMenu(event, items)
  }
  return (
    <header className="dock-tabs" role="tablist">
      {panels.map((panel) => (
        <button
          key={panel}
          role="tab"
          aria-selected={panel === shown}
          data-index={order.indexOf(panel)}
          title={t('dock.hint')}
          onPointerDown={(event) => grab(event, panel, t(PANEL_NAMES[panel]))}
          onClick={() => updateSettings({ dock: showPanel(useSettings.getState().dock, panel) })}
          onContextMenu={(event) => openMenu(event, panel)}
        >
          {t(PANEL_NAMES[panel])}
        </button>
      ))}
      {/* Boş yerinden tutmak da öndeki paneli taşır. */}
      <span onPointerDown={(event) => grab(event, shown, t(PANEL_NAMES[shown]))} onContextMenu={(event) => openMenu(event, shown)} />
      <button
        className="icon-button small" aria-label={t('dock.menu', { name: t(PANEL_NAMES[shown]) })} title={t('dock.menu', { name: t(PANEL_NAMES[shown]) })}
        onClick={(event) => {
          const { right, bottom } = event.currentTarget.getBoundingClientRect()
          openMenu({ preventDefault() {}, clientX: right, clientY: bottom }, shown)
        }}
      >
        <Icon name="more" />
      </button>
    </header>
  )
}

// --- Sürükleme ---

export interface Box { readonly left: number; readonly top: number; readonly width: number; readonly height: number }

export const usePanelDrag = create<{ drag: { name: string; x: number; y: number; box: Box | null } | null }>(() => ({ drag: null }))

/** İmlece en yakın kenar ve ona uzaklığı; 0 kenarın üstü, 0.5 tam orta. */
export function nearestSide({ left, top, width, height }: Box, x: number, y: number): [DockSide, number] {
  const distances: [DockSide, number][] = [
    ['left', (x - left) / width], ['right', 1 - (x - left) / width], ['top', (y - top) / height], ['bottom', 1 - (y - top) / height],
  ]
  return distances.reduce((best, item) => (item[1] < best[1] ? item : best))
}

/** Kutunun side kenarındaki, size kalınlığındaki parçası. */
export function edgeOf({ left, top, width, height }: Box, side: DockSide, size: number): Box {
  if (isBeside(side)) return { left: side === 'left' ? left : left + width - size, top, width: size, height }
  return { left, top: side === 'top' ? top : top + height - size, width, height: size }
}

/** İmlecin altındaki yer: panelin ortası sekme yapar, kenarları yanına koyar; tuvalin üstünde en yakın kenar seçilir. */
function dropAt(panel: PanelId, x: number, y: number): { target: DockTarget; box: Box } | null {
  const element = document.elementFromPoint(x, y)
  const groupElement = element?.closest<HTMLElement>('.dock-group')
  if (groupElement) {
    const side = groupElement.dataset.side as DockSide
    const [line, group] = [Number(groupElement.dataset.line), Number(groupElement.dataset.group)]
    const box = groupElement.getBoundingClientRect()
    if (element!.closest('.dock-tabs')) {
      const before = [...groupElement.querySelectorAll<HTMLElement>('[role="tab"]')].find((tab) => {
        const { left, width } = tab.getBoundingClientRect()
        return x < left + width / 2
      })
      return { target: { type: 'tab', side, line, group, index: before && Number(before.dataset.index) }, box }
    }
    const [edge, distance] = nearestSide(box, x, y)
    if (distance > 0.25) return { target: { type: 'tab', side, line, group }, box }
    const isAfter = edge === 'right' || edge === 'bottom' ? 1 : 0
    // Sıra boyunca olan kenarlar araya girer, diğerleri yeni sıra açar.
    return isBeside(edge) === isBeside(side)
      ? { target: { type: 'line', side, line: line + isAfter }, box: edgeOf(box, edge, box.width / 3) }
      : { target: { type: 'group', side, line, group: group + isAfter }, box: edgeOf(box, edge, isBeside(edge) ? box.width / 2 : box.height / 2) }
  }
  const area = element?.closest('.canvas-area')
  if (!area) return null
  const box = area.getBoundingClientRect()
  const [side] = nearestSide(box, x, y)
  const size = Math.min(sizeFor(panel, side), (isBeside(side) ? box.width : box.height) / 2)
  const line = side === 'left' || side === 'top' ? useSettings.getState().dock[side].length : 0
  return { target: { type: 'line', side, line }, box: edgeOf(box, side, size) }
}

function grab(event: PointerEvent, panel: PanelId, name: string): void {
  let target: DockTarget | null = null
  startDrag(event, {
    onMove(x, y) {
      const drop = dropAt(panel, x, y)
      target = drop?.target ?? null
      usePanelDrag.setState({ drag: { name, x, y, box: drop?.box ?? null } })
    },
    onEnd(isDone) {
      usePanelDrag.setState({ drag: null })
      if (isDone && target) updateSettings({ dock: movePanel(useSettings.getState().dock, panel, target) })
    },
  })
}

/** Sürüklenen panelin nereye yerleşeceğini gösterir. */
export function PanelDragLayer() {
  const { drag } = usePanelDrag()
  if (!drag) return null
  const { name, x, y, box } = drag
  return (
    <div className="panel-drag">
      {box && <div className="panel-drop" style={{ left: box.left, top: box.top, width: box.width, height: box.height }} />}
      <span style={{ left: x + 12, top: y + 12 }}>{name}</span>
    </div>
  )
}

// --- Boyutlandırma ---

const arrowStep = ({ key }: KeyboardEvent, isRow: boolean): number =>
  ({ [isRow ? 'ArrowLeft' : 'ArrowUp']: -1, [isRow ? 'ArrowRight' : 'ArrowDown']: 1 })[key] ?? 0

/** Sıranın tuvale bakan kenarı. */
function LineHandle({ side, line, isToolbar }: { side: DockSide; line: number; isToolbar: boolean }) {
  const t = useTranslate()
  const { dock, toolbarColumns } = useSettings()
  const handle = useRef<HTMLDivElement>(null)
  const isRow = isBeside(side)
  const { size } = dock[side][line]
  const outward = side === 'left' || side === 'top' ? 1 : -1
  const [min, max] = isToolbar ? RANGES.toolbarColumns : LINE_RANGE
  const resize = (value: number): void => {
    if (!isToolbar) return updateSettings({ dock: resizeLine(useSettings.getState().dock, side, line, value) })
    // Düğme ve aralığı 36, kenar boşlukları 12 pikseldir.
    updateSettings({ toolbarColumns: Math.min(max, Math.max(min, Math.round((value - 12) / 36))) })
  }
  /** Çizginin neresinden tutulduğu; sürüklerken kenar imlece göre kaymaz. */
  const grip = useRef(0)
  const sizeAt = (event: PointerEvent): number => {
    const { left, right, top, bottom } = handle.current!.parentElement!.getBoundingClientRect()
    return { left: event.clientX - left, right: right - event.clientX, top: event.clientY - top, bottom: bottom - event.clientY }[side]
  }
  const drag = (event: PointerEvent<HTMLDivElement>): void => {
    if (event.buttons === 1 && event.currentTarget.hasPointerCapture(event.pointerId)) resize(sizeAt(event) - grip.current)
  }
  return (
    <div
      ref={handle}
      className="panel-handle"
      role="separator"
      aria-orientation={isRow ? 'vertical' : 'horizontal'}
      aria-label={t('panel.resize')}
      aria-valuenow={isToolbar ? toolbarColumns : size}
      aria-valuemin={min}
      aria-valuemax={max}
      tabIndex={0}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId)
        const { width, height } = handle.current!.parentElement!.getBoundingClientRect()
        grip.current = sizeAt(event) - (isRow ? width : height)
      }}
      onPointerMove={drag}
      onKeyDown={(event) => {
        const step = arrowStep(event, isRow) * outward
        if (step === 0) return
        event.preventDefault()
        event.stopPropagation()
        resize(isToolbar ? (toolbarColumns + step) * 36 + 12 : size + step * 10)
      }}
    />
  )
}

/** Aynı sıradaki iki grubun arasındaki çizgi. */
function GroupHandle({ side, line, indexes, ratio }: { side: DockSide; line: number; indexes: readonly [number, number]; ratio: number }) {
  const t = useTranslate()
  // Sıra yandaysa gruplar üst üstedir.
  const isRow = !isBeside(side)
  const resize = (value: number): void => updateSettings({ dock: resizeGroups(useSettings.getState().dock, side, line, indexes, value) })
  const drag = (event: PointerEvent<HTMLDivElement>): void => {
    if (event.buttons !== 1 || !event.currentTarget.hasPointerCapture(event.pointerId)) return
    const from = event.currentTarget.previousElementSibling!.getBoundingClientRect()
    const to = event.currentTarget.nextElementSibling!.getBoundingClientRect()
    resize(isRow ? (event.clientX - from.left) / (to.right - from.left) : (event.clientY - from.top) / (to.bottom - from.top))
  }
  return (
    <div
      className="splitter"
      role="separator"
      aria-orientation={isRow ? 'vertical' : 'horizontal'}
      aria-label={t('panel.resize')}
      aria-valuenow={Math.round(ratio * 100)}
      tabIndex={0}
      onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)}
      onPointerMove={drag}
      onDoubleClick={() => resize(0.5)}
      onKeyDown={(event) => {
        const step = arrowStep(event, isRow)
        if (step === 0) return
        event.preventDefault()
        event.stopPropagation()
        resize(ratio + step * 0.03)
      }}
    />
  )
}
