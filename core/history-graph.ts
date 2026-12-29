import type { HistoryNode } from './history'

export interface HistoryRow {
  readonly id: number
  readonly label: string
  /** Dalın çizileceği sütun, 0'dan başlar */
  readonly lane: number
  /** Bir önceki adımın satırı; ilk adımda null */
  readonly parentRow: number | null
}

/**
 * Bütün adımlar yapıldıkları sırayla. Bir adımın ilk devamı aynı sütunda sürer, sonradan açılan
 * dallar boş bir sütuna geçer; böylece adımlar arasında gezinirken satırların yeri değişmez.
 */
export function historyRows(root: HistoryNode<unknown>): HistoryRow[] {
  const nodes: HistoryNode<unknown>[] = []
  const pending = [root]
  for (let node = pending.pop(); node; node = pending.pop()) {
    nodes.push(node)
    pending.push(...node.children)
  }
  nodes.sort((a, b) => a.id - b.id)
  const rowOf = new Map(nodes.map((node, row) => [node, row]))
  /** Her sütunun en son dolu olduğu satır */
  const busyUntil: number[] = []
  const laneOf = new Map<HistoryNode<unknown>, number>()

  for (const node of nodes) {
    if (laneOf.has(node)) continue
    // Dal: buradan başlayıp ilk çocuklarla süren zincir.
    const chain = [node]
    for (let next = node.children[0]; next; next = next.children[0]) chain.push(next)
    const start = node.parent ? rowOf.get(node.parent)! : 0
    const end = rowOf.get(chain.at(-1)!)!
    let lane = busyUntil.findIndex((row) => row < start)
    if (lane < 0) lane = busyUntil.length
    busyUntil[lane] = end
    for (const item of chain) laneOf.set(item, lane)
  }
  return nodes.map((node) => ({
    id: node.id, label: node.label, lane: laneOf.get(node)!, parentRow: node.parent ? rowOf.get(node.parent)! : null,
  }))
}
