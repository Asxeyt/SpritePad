import { create } from 'zustand'
import {
  closePane, MAX_PANES, panesOf, placePane, resizeSplit, showInPane, splitPane, tilePanes, type PaneNode, type PaneSide, type SplitDirection,
} from '../../core/panes'
import { workspace } from './store'

interface EditorsState {
  root: PaneNode
  /** Komutların uygulandığı bölme; her zaman etkin dosyayı gösterir. */
  activeId: number
}

const FIRST: EditorsState = { root: { type: 'pane', id: 1, documentId: 0 }, activeId: 1 }
let nextId = 2
/** Etkin bölmede en son görünüp yerini başkasına bırakan dosya. */
let replacedId: number | null = null

export const useEditors = create<EditorsState>(() => FIRST)

/** Etkin dosya değişince etkin bölmede o görünür; kapanan dosyaların bölmeleri de ona geçer. */
export function syncEditors(): void {
  const { root, activeId } = useEditors.getState()
  const active = workspace.active
  if (!active) {
    if (root !== FIRST.root) useEditors.setState(FIRST)
    return
  }
  const isOpen = (id: number): boolean => workspace.documents.some((document) => document.id === id)
  let next = root
  const shown = panesOf(root).find((pane) => pane.id === activeId)?.documentId
  if (shown !== undefined && shown !== active.id) replacedId = shown
  for (const pane of panesOf(root)) if (pane.id === activeId || !isOpen(pane.documentId)) next = showInPane(next, pane.id, active.id)
  if (next !== root) useEditors.setState({ root: next })
}

export function activatePane(id: number): void {
  const { root, activeId } = useEditors.getState()
  const pane = panesOf(root).find((item) => item.id === id)
  if (!pane || id === activeId) return
  useEditors.setState({ activeId: id })
  workspace.activate(pane.documentId)
}

export function closeEditor(id: number): void {
  const { root, activeId } = useEditors.getState()
  const panes = panesOf(root)
  if (panes.length < 2) return
  if (id === activeId) {
    const index = panes.findIndex((pane) => pane.id === id)
    activatePane((panes[index + 1] ?? panes[index - 1]).id)
  }
  useEditors.setState({ root: closePane(root, id) })
  // Kapanan bölmenin gösterdiği dosya açık kalır; sekmesinden ulaşılır.
  syncEditors()
}

export const resizeEditors = (splitId: number, ratio: number): void =>
  useEditors.setState(({ root }) => ({ root: resizeSplit(root, splitId, ratio) }))

/**
 * Dosyayı bölmenin yanında açar; center ise bölmenin içinde gösterir. Başka bir bölmede görünüyorsa oradan taşınır.
 */
export function placeDocument(documentId: number, side: PaneSide | 'center', paneId = useEditors.getState().activeId): void {
  let { root } = useEditors.getState()
  const target = panesOf(root).find(({ id }) => id === paneId)
  if (!target) return
  const existing = panesOf(root).find((pane) => pane.documentId === documentId && pane.id !== paneId)
  const isFull = panesOf(root).length >= MAX_PANES && !existing
  let activeId = paneId
  if (side === 'center' || isFull) {
    // İkisi de görünüyorsa yer değiştirirler.
    if (existing) root = showInPane(root, existing.id, target.documentId)
    root = showInPane(root, paneId, documentId)
  } else {
    const shown = panesOf(root).map((pane) => pane.documentId)
    let kept = target.documentId
    if (kept === documentId) {
      // Görünen sayfa yana çekildi: boşalan yere diğeri gelir.
      const others = workspace.documents.map(({ id }) => id).filter((id) => !shown.includes(id))
      if (others.length === 0 && shown.length > 1) return
      kept = others.find((id) => id === replacedId) ?? others[0] ?? documentId
    }
    if (existing) root = closePane(root, existing.id)
    // Yeni numaralar, iki tuvalin de yeni yerine sığdırılmasını sağlar.
    activeId = nextId++
    root = placePane(root, paneId, side, { added: documentId, kept }, { added: activeId, kept: nextId++, split: nextId++ })
  }
  useEditors.setState({ root, activeId })
  workspace.activate(documentId)
}

export const editorAccess = {
  place: (side: PaneSide): void => placeDocument(workspace.active!.id, side),
  tile(): void {
    const active = workspace.active!.id
    const ids = workspace.documents.map(({ id }) => id)
    const documents = ids.length <= MAX_PANES ? ids : [...ids.filter((id) => id !== active).slice(0, MAX_PANES - 1), active]
    const root = tilePanes(documents, () => nextId++)
    useEditors.setState({ root, activeId: panesOf(root).find((pane) => pane.documentId === active)!.id })
  },
  single(): void {
    const id = nextId++
    useEditors.setState({ root: { type: 'pane', id, documentId: workspace.active!.id }, activeId: id })
  },
  count: (): number => panesOf(useEditors.getState().root).length,
  split(direction: SplitDirection): void {
    const { root, activeId } = useEditors.getState()
    if (panesOf(root).length >= MAX_PANES) return
    useEditors.setState({ root: splitPane(root, activeId, direction, { pane: nextId++, split: nextId++ }) })
  },
  close: (): void => closeEditor(useEditors.getState().activeId),
  next(): void {
    const { root, activeId } = useEditors.getState()
    const panes = panesOf(root)
    activatePane(panes[(panes.findIndex(({ id }) => id === activeId) + 1) % panes.length].id)
  },
}
