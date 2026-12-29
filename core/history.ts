export const DEFAULT_HISTORY_LIMIT = 1000

export interface HistoryNode<T> {
  readonly id: number
  readonly label: string
  readonly state: T
  readonly parent: HistoryNode<T> | null
  readonly children: readonly HistoryNode<T>[]
}

interface MutableNode<T> extends HistoryNode<T> {
  state: T
  parent: MutableNode<T> | null
  children: MutableNode<T>[]
  /** Yinele'nin gideceği dal: en son üzerinde bulunulan çocuk. */
  redoTarget: MutableNode<T> | null
}

/**
 * Geçmiş ağacı. Geri alıp yeni bir şey yapmak eski dalı silmez, yanına yeni dal açar.
 * Durumlar değiştirilemez olduğu için geri almak yalnızca başka bir düğüme geçmektir.
 */
export class History<T> {
  #root: MutableNode<T>
  #current: MutableNode<T>
  #size = 1
  #nextId = 1

  constructor(
    initial: T,
    label: string,
    /** En fazla bu kadar adım saklanır; değişirse bir sonraki adımda uygulanır. */
    public limit = DEFAULT_HISTORY_LIMIT,
  ) {
    this.#root = { id: 0, label, state: initial, parent: null, children: [], redoTarget: null }
    this.#current = this.#root
  }

  get current(): HistoryNode<T> {
    return this.#current
  }

  get root(): HistoryNode<T> {
    return this.#root
  }

  get size(): number {
    return this.#size
  }

  get canUndo(): boolean {
    return this.#current.parent !== null
  }

  get canRedo(): boolean {
    return this.#current.redoTarget !== null
  }

  push(label: string, state: T): void {
    const parent = this.#current
    const node: MutableNode<T> = {
      id: this.#nextId++,
      label,
      state,
      parent,
      children: [],
      redoTarget: null,
    }
    parent.children.push(node)
    parent.redoTarget = node
    this.#current = node
    this.#size++
    while (this.#size > Math.max(2, this.limit)) this.#forgetOldest()
  }

  /** Son adımı yeni bir adım eklemeden günceller; kaydırıcı sürüklemek gibi sürekli değişiklikler için. */
  amend(state: T): void {
    this.#current.state = state
  }

  undo(): boolean {
    if (!this.#current.parent) return false
    this.#current = this.#current.parent
    return true
  }

  redo(): boolean {
    if (!this.#current.redoTarget) return false
    this.#current = this.#current.redoTarget
    return true
  }

  /** Hangi dalda olursa olsun bir adıma atlar. */
  goTo(id: number): boolean {
    const target = this.#nodes().find((node) => node.id === id)
    if (!target) return false
    this.#current = target
    for (let node = target; node.parent; node = node.parent) node.parent.redoTarget = node
    return true
  }

  /** Bir adımı ve ondan sonrakileri siler; şu an bulunulan dal silinmez. */
  drop(id: number): void {
    const target = this.#nodes().find((node) => node.id === id)
    if (!target?.parent) return
    const removed = new Set(this.#nodes(target))
    if (removed.has(this.#current)) return
    const { parent } = target
    parent.children = parent.children.filter((child) => child !== target)
    if (parent.redoTarget === target) parent.redoTarget = parent.children.at(-1) ?? null
    this.#size -= removed.size
  }

  /** Önce terk edilmiş dalların en eski ucunu, dal yoksa en eski adımı siler. */
  #forgetOldest(): void {
    const activePath = new Set<MutableNode<T>>()
    for (let node: MutableNode<T> | null = this.#current; node; node = node.parent) activePath.add(node)

    const leaf = this.#nodes()
      .filter((node) => node.children.length === 0 && !activePath.has(node))
      .sort((a, b) => a.id - b.id)[0]

    if (leaf?.parent) {
      leaf.parent.children = leaf.parent.children.filter((child) => child !== leaf)
      if (leaf.parent.redoTarget === leaf) leaf.parent.redoTarget = null
    } else {
      // Yan dal kalmadı: kökün tek çocuğu yeni kök olur.
      this.#root = this.#root.children[0]
      this.#root.parent = null
    }
    this.#size--
  }

  #nodes(from = this.#root): MutableNode<T>[] {
    const nodes: MutableNode<T>[] = []
    const pending = [from]
    for (let node = pending.pop(); node; node = pending.pop()) {
      nodes.push(node)
      pending.push(...node.children)
    }
    return nodes
  }
}
