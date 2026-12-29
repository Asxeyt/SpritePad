/** Kaydırma hareketinin sürdüğü kabul edilen süre (ms). */
const GESTURE_GAP = 250
/** Dokunmatik yüzeyde bir yakınlık basamağı için gereken parmak hareketi. */
const PINCH_STEP = 24
/** Hızlı çevrilen tekerlek basamakları atlamasın. */
const MIN_STEP_INTERVAL = 25

/**
 * Tekerlek olaylarının fareden mi dokunmatik yüzeyden mi geldiğini tahmin eder. Tarayıcı bunu
 * söylemez: fareler sabit adımlarla (120'nin katları) veya kesirli değerlerle, dokunmatik
 * yüzeyler küçük tam sayılarla kaydırır.
 */
export class WheelReader {
  #lastTrackpadAt = -Infinity
  #lastStepAt = -Infinity
  #travel = 0

  isTrackpad(event: WheelEvent): boolean {
    const isRecent = event.timeStamp - this.#lastTrackpadAt < GESTURE_GAP
    // Standart dışı ama Chromium'da var olan alan; farelerde bir çentik 120'dir.
    const { wheelDeltaY = 0 } = event as WheelEvent & { wheelDeltaY?: number }
    const looksLikeMouse =
      event.deltaMode !== WheelEvent.DOM_DELTA_PIXEL ||
      (event.deltaX === 0 && (wheelDeltaY % 120 === 0 || !Number.isInteger(event.deltaY)))
    if (looksLikeMouse && !isRecent) return false
    this.#lastTrackpadAt = event.timeStamp
    return true
  }

  /** Bu olayla kaç basamak yakınlaşılacağı: 1, -1 veya 0. */
  zoomDirection(event: WheelEvent, isTrackpad: boolean): 1 | -1 | 0 {
    if (event.deltaY === 0) return 0
    const direction = event.deltaY < 0 ? 1 : -1
    if (isTrackpad) {
      if (Math.sign(this.#travel) !== Math.sign(event.deltaY)) this.#travel = 0
      this.#travel += event.deltaY
      if (Math.abs(this.#travel) < PINCH_STEP) return 0
      this.#travel = 0
      return direction
    }
    if (event.timeStamp - this.#lastStepAt < MIN_STEP_INTERVAL) return 0
    this.#lastStepAt = event.timeStamp
    return direction
  }
}
