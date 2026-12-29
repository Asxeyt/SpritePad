/** Bölünmüş düzenleyiciler: yaprakları bölmeler olan bir ağaç. */
export interface Pane {
  readonly type: 'pane'
  readonly id: number
  readonly documentId: number
}

export interface Split {
  readonly type: 'split'
  readonly id: number
  /** row: yan yana, column: alt alta */
  readonly direction: SplitDirection
  /** İlk bölmenin payı, 0-1 */
  readonly ratio: number
  readonly children: readonly [PaneNode, PaneNode]
}

export type SplitDirection = 'row' | 'column'
export type PaneNode = Pane | Split

export const MAX_PANES = 8

/** Soldan sağa, yukarıdan aşağıya. */
export const panesOf = (node: PaneNode): Pane[] => (node.type === 'pane' ? [node] : node.children.flatMap(panesOf))

/** change, null döndürürse düğüm silinir ve yerini kardeşi alır. */
function mapNodes(node: PaneNode, change: (node: PaneNode) => PaneNode | null): PaneNode | null {
  if (node.type === 'pane') return change(node)
  const [first, second] = node.children.map((child) => mapNodes(child, change))
  if (!first || !second) return first ?? second
  return change(first === node.children[0] && second === node.children[1] ? node : { ...node, children: [first, second] })
}

/** Bölmenin yanına aynı dosyayı gösteren yeni bir bölme açar. */
export function splitPane(root: PaneNode, paneId: number, direction: SplitDirection, ids: { pane: number; split: number }): PaneNode {
  return mapNodes(root, (node) =>
    node.type === 'pane' && node.id === paneId
      ? { type: 'split', id: ids.split, direction, ratio: 0.5, children: [node, { ...node, id: ids.pane }] }
      : node)!
}

export const PANE_SIDES = ['left', 'right', 'top', 'bottom'] as const
export type PaneSide = (typeof PANE_SIDES)[number]

/** Bölmeyi ikiye ayırır: side tarafında added, diğerinde kept dosyası görünür. */
export function placePane(
  root: PaneNode, paneId: number, side: PaneSide, documents: { added: number; kept: number }, ids: { added: number; kept: number; split: number },
): PaneNode {
  const added: Pane = { type: 'pane', id: ids.added, documentId: documents.added }
  const kept: Pane = { type: 'pane', id: ids.kept, documentId: documents.kept }
  return mapNodes(root, (node) =>
    node.type === 'pane' && node.id === paneId
      ? {
          type: 'split', id: ids.split, direction: side === 'left' || side === 'right' ? 'row' : 'column', ratio: 0.5,
          children: side === 'left' || side === 'top' ? [added, kept] : [kept, added],
        }
      : node)!
}

/** Dosyaları birbirine yakın boyda bölmelere dizer; ikisi yan yana durur. */
export function tilePanes(documents: readonly number[], newId: () => number, direction: SplitDirection = 'row'): PaneNode {
  if (documents.length === 1) return { type: 'pane', id: newId(), documentId: documents[0] }
  const half = Math.ceil(documents.length / 2)
  const next = direction === 'row' ? 'column' : 'row'
  return {
    type: 'split', id: newId(), direction, ratio: 0.5,
    children: [tilePanes(documents.slice(0, half), newId, next), tilePanes(documents.slice(half), newId, next)],
  }
}

/** Son bölme kapatılamaz. */
export const closePane = (root: PaneNode, paneId: number): PaneNode =>
  mapNodes(root, (node) => (node.type === 'pane' && node.id === paneId ? null : node)) ?? root

export const showInPane = (root: PaneNode, paneId: number, documentId: number): PaneNode =>
  mapNodes(root, (node) => (node.type === 'pane' && node.id === paneId && node.documentId !== documentId ? { ...node, documentId } : node))!

export const resizeSplit = (root: PaneNode, splitId: number, ratio: number): PaneNode =>
  mapNodes(root, (node) => (node.type === 'split' && node.id === splitId ? { ...node, ratio: Math.min(0.9, Math.max(0.1, ratio)) } : node))!
