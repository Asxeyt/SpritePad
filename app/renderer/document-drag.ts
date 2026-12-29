import { isBeside } from '../../settings/dock'
import { MAX_PANES, panesOf, type PaneSide } from '../../core/panes'
import { edgeOf, nearestSide, usePanelDrag, type Box } from './DockArea'
import { startDrag } from './drag'
import { placeDocument, useEditors } from './editors'

interface Drop { readonly paneId: number; readonly side: PaneSide | 'center'; readonly box: Box }

/** İmlecin altındaki tuval: kenarları yanına koyar, birden çok tuval varken ortası yerine geçer. */
function dropAt(x: number, y: number): Drop | null {
  // Tuvalin üstünde duran önizleme engel olmasın.
  const pane = document.elementsFromPoint(x, y).map((element) => element.closest<HTMLElement>('.pane')).find(Boolean)
  if (!pane) return null
  const { left, top, width, height } = pane.getBoundingClientRect()
  const box = { left, top, width, height }
  const paneId = Number(pane.dataset.pane)
  const count = panesOf(useEditors.getState().root).length
  const [side, distance] = nearestSide(box, x, y)
  if (count >= MAX_PANES || (count > 1 && distance > 0.3)) return { paneId, side: 'center', box }
  return { paneId, side, box: edgeOf(box, side, (isBeside(side) ? width : height) / 2) }
}

/** Dosyayı sekmesinden veya bölmesinin adından sürükler. Tuvalin dışındayken outside çalışır. */
export function dragDocument(
  event: { button: number; clientX: number; clientY: number }, id: number, name: string,
  outside?: { onMove(x: number | null): void; onDrop(): void },
): void {
  let drop: Drop | null = null
  startDrag(event, {
    onMove(x, y) {
      drop = dropAt(x, y)
      usePanelDrag.setState({ drag: { name, x, y, box: drop?.box ?? null } })
      outside?.onMove(drop ? null : x)
    },
    onEnd(isDone) {
      usePanelDrag.setState({ drag: null })
      outside?.onMove(null)
      if (!isDone) return
      if (drop) placeDocument(id, drop.side, drop.paneId)
      else outside?.onDrop()
    },
  })
}
