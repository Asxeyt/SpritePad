/** Bu kadar kıpırdamadan basış, sürükleme değil tıklamadır. */
const THRESHOLD = 5

interface DragHandlers {
  onMove(x: number, y: number): void
  /** isDone: fare bırakıldı; Esc ile vazgeçildiyse false. */
  onEnd(isDone: boolean): void
}

/** Basılan düğmeyi sürüklemeye başlar. Düğme sürüklenirken yerinden oynayabileceği için pencere dinlenir. */
export function startDrag(event: { button: number; clientX: number; clientY: number }, { onMove, onEnd }: DragHandlers): void {
  if (event.button !== 0) return
  const { clientX, clientY } = event
  let isDragging = false
  const move = (next: PointerEvent): void => {
    if (!isDragging && Math.hypot(next.clientX - clientX, next.clientY - clientY) < THRESHOLD) return
    isDragging = true
    onMove(next.clientX, next.clientY)
  }
  const stop = (isDone: boolean): void => {
    controller.abort()
    if (!isDragging) return
    onEnd(isDone)
    // Bırakınca gelen tıklama, altta kalan düğmeye basmış sayılmasın.
    const swallow = (click: MouseEvent): void => click.stopPropagation()
    window.addEventListener('click', swallow, { capture: true, once: true })
    setTimeout(() => window.removeEventListener('click', swallow, { capture: true }))
  }
  const controller = new AbortController()
  const { signal } = controller
  window.addEventListener('pointermove', move, { signal })
  window.addEventListener('pointerup', () => stop(true), { signal })
  window.addEventListener('pointercancel', () => stop(false), { signal })
  window.addEventListener('blur', () => stop(false), { signal })
  window.addEventListener('keydown', (key) => {
    if (key.key !== 'Escape' || !isDragging) return
    key.preventDefault()
    key.stopPropagation()
    stop(false)
  }, { signal, capture: true })
}
