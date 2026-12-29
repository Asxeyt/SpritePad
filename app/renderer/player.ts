import { create } from 'zustand'
import { Playback, tagAt, type PlaybackRange } from '../../core/playback'
import type { Sprite } from '../../core/sprite'
import type { SpriteDocument } from '../../core/workspace'
import { useSettings, workspace } from './store'

interface PlayerState {
  /** Tuvalde oynayan animasyon; kare, belgenin etkin karesini değiştirmeden ilerler. */
  playing: { document: SpriteDocument; frame: number } | null
}

export const usePlayer = create<PlayerState>(() => ({ playing: null }))

export const isPlaying = (): boolean => usePlayer.getState().playing !== null

/** Tuvalde görünen kare: oynatılan veya etkin olan. */
export function frameShown(document: SpriteDocument): number {
  const { playing } = usePlayer.getState()
  return playing?.document === document ? playing.frame : document.frameIndex
}

/** Kare bir etiketin içindeyse yalnızca o, değilse bütün animasyon oynar. */
export function rangeAt(sprite: Sprite, frame: number): PlaybackRange {
  return tagAt(sprite, frame) ?? { from: 0, to: sprite.frames.length - 1, direction: 'forward' }
}

/** Karenin ekranda kalacağı süre; hız ayarı da hesaba katılır. */
export const shownDuration = (sprite: Sprite) => (frame: number): number =>
  ((sprite.frames[frame]?.duration ?? 100) * 100) / useSettings.getState().playbackSpeed

let animation = 0
let unsubscribe: (() => void) | null = null

export function togglePlayback(): void {
  if (stopPlayback()) return
  const document = workspace.active
  if (!document || document.sprite.frames.length < 2) return
  document.commitFloating()
  const start = document.frameIndex
  const range = rangeAt(document.sprite, start)
  const playback = new Playback(range, start, useSettings.getState().loopPlayback, shownDuration(document.sprite))
  usePlayer.setState({ playing: { document, frame: playback.frame } })

  // Başka bir kareye veya dosyaya geçilirse ya da kareler silinirse oynatma anlamını yitirir.
  unsubscribe = workspace.subscribe(() => {
    if (workspace.active !== document || document.frameIndex !== start || range.to >= document.sprite.frames.length) finish()
  })
  let last = performance.now()
  const step = (now: number): void => {
    const continues = playback.advance(now - last, shownDuration(document.sprite))
    last = now
    if (!continues) {
      stopPlayback()
      return
    }
    if (playback.frame !== usePlayer.getState().playing?.frame) {
      usePlayer.setState({ playing: { document, frame: playback.frame } })
    }
    animation = requestAnimationFrame(step)
  }
  animation = requestAnimationFrame(step)
}

/** Oynuyorsa durdurur ve true döner. */
export function stopPlayback(): boolean {
  const { playing } = usePlayer.getState()
  if (!playing) return false
  finish()
  if (!useSettings.getState().rewindOnStop) playing.document.activate({ frame: playing.frame })
  return true
}

function finish(): void {
  cancelAnimationFrame(animation)
  unsubscribe?.()
  unsubscribe = null
  usePlayer.setState({ playing: null })
}
