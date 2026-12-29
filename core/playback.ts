import type { Sprite, Tag, TagDirection } from './sprite'

/** Karelerin bir turda gösterilme sırası. Gidiş dönüşte uçtaki kareler iki kez gösterilmez. */
export function playbackOrder(from: number, to: number, direction: TagDirection): number[] {
  const forward = Array.from({ length: to - from + 1 }, (_, i) => from + i)
  const reverse = forward.toReversed()
  switch (direction) {
    case 'forward':
      return forward
    case 'reverse':
      return reverse
    case 'pingpong':
      return [...forward, ...reverse.slice(1, -1)]
    case 'pingpongReverse':
      return [...reverse, ...forward.slice(1, -1)]
  }
}

/** Kareyi içeren en dar etiket; oynatma onun içinde döner. */
export function tagAt(sprite: Sprite, frame: number): Tag | undefined {
  return sprite.tags
    .filter((tag) => tag.from <= frame && frame <= tag.to)
    .sort((a, b) => a.to - a.from - (b.to - b.from))[0]
}

export interface PlaybackRange {
  readonly from: number
  readonly to: number
  readonly direction: TagDirection
}

/** Zamanla ilerleyen oynatıcı. Süreler her adımda sprite'tan okunur; oynarken değişebilirler. */
export class Playback {
  #order: number[]
  #step: number
  #remaining: number

  constructor(
    readonly range: PlaybackRange,
    start: number,
    readonly loops: boolean,
    durationOf: (frame: number) => number,
  ) {
    this.#order = playbackOrder(range.from, range.to, range.direction)
    this.#step = Math.max(0, this.#order.indexOf(start))
    this.#remaining = durationOf(this.frame)
  }

  get frame(): number {
    return this.#order[this.#step]
  }

  /** elapsed: geçen süre, ms. Oynatma bittiyse false döner. */
  advance(elapsed: number, durationOf: (frame: number) => number): boolean {
    this.#remaining -= elapsed
    // Pencere uzun süre uyuduysa kareleri tek tek yetiştirmeye çalışmaz.
    if (this.#remaining < -10_000) this.#remaining = 0
    while (this.#remaining <= 0) {
      if (this.#step === this.#order.length - 1 && !this.loops) return false
      this.#step = (this.#step + 1) % this.#order.length
      this.#remaining += Math.max(1, durationOf(this.frame))
    }
    return true
  }
}
