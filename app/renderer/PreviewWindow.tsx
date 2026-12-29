import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { Playback, type PlaybackRange } from '../../core/playback'
import type { SpriteDocument } from '../../core/workspace'
import { RANGES } from '../../settings'
import { liveSprites, surfacesOf } from './canvas/surfaces'
import { Icon } from './icons'
import { rangeAt, shownDuration } from './player'
import { updateSettings, useSettings, useTranslate, useWorkspaceVersion } from './store'

/** Başlığın yüksekliği */
const HEADER = 28

const clamp = (value: number, [min, max]: readonly [number, number]): number => Math.round(Math.min(max, Math.max(min, value)))

/** Çizerken animasyonu sürekli oynatan küçük pencere. Başlığından taşınır, sol üst köşesinden boyutlanır. */
export function PreviewWindow({ document }: { document: SpriteDocument }) {
  const t = useTranslate()
  useWorkspaceVersion()
  const { previewSize, previewRight, previewBottom, checkerLight, checkerDark } = useSettings()
  const [area, setArea] = useState({ width: Infinity, height: Infinity })
  const [isPaused, setPaused] = useState(false)
  const canvas = useRef<HTMLCanvasElement>(null)
  const { pixelRatio } = document.sprite
  const width = document.sprite.width * pixelRatio.width
  const height = document.sprite.height * pixelRatio.height
  // Büyük pikseller eşit boyda kalsın diye büyütme tam katlarla yapılır.
  // Paneller tuvali daraltınca pencere taşmasın, o süre küçülsün.
  const size = Math.max(48, Math.min(previewSize, area.width - 16, area.height - HEADER - 16))
  const fitted = size / Math.max(width, height)
  const scale = fitted >= 1 ? Math.floor(fitted) : fitted

  useEffect(() => {
    const context = canvas.current!.getContext('2d')!
    let animation = 0
    let last = performance.now()
    let playback: Playback | null = null
    let shown: { sprite: unknown; frame: number } | null = null
    const isSameRange = (a: PlaybackRange | undefined, b: PlaybackRange): boolean =>
      a?.from === b.from && a.to === b.to && a.direction === b.direction
    const step = (now: number): void => {
      animation = requestAnimationFrame(step)
      const sprite = liveSprites.get(document) ?? document.visibleSprite
      const range = rangeAt(sprite, document.frameIndex)
      const durationOf = shownDuration(sprite)
      if (!playback || !isSameRange(playback.range, range)) playback = new Playback(range, document.frameIndex, true, durationOf)
      if (!isPaused) playback.advance(now - last, durationOf)
      last = now
      const frame = isPaused ? document.frameIndex : playback.frame
      if (shown?.sprite === sprite && shown.frame === frame) return
      shown = { sprite, frame }
      const { canvas: image } = surfacesOf(document).get(sprite, sprite.frames[frame].id)
      context.canvas.width = sprite.width
      context.canvas.height = sprite.height
      context.drawImage(image, 0, 0)
    }
    animation = requestAnimationFrame(step)
    return () => cancelAnimationFrame(animation)
  }, [document, isPaused])

  useLayoutEffect(() => {
    const element = canvas.current!.closest('.canvas-area')!
    const observer = new ResizeObserver(() => setArea({ width: element.clientWidth, height: element.clientHeight }))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  /** Köşeye olan uzaklık arttıkça pencere sola veya yukarı gider. */
  const drag = (event: PointerEvent<HTMLElement>, change: (dx: number, dy: number) => void): void => {
    if (event.buttons === 1 && event.currentTarget.hasPointerCapture(event.pointerId)) change(event.movementX, event.movementY)
  }
  const move = (dx: number, dy: number): void => {
    const stage = canvas.current!.closest('.canvas-area')!.getBoundingClientRect()
    const { width: w, height: h } = canvas.current!.closest('.preview-window')!.getBoundingClientRect()
    updateSettings({
      previewRight: clamp(previewRight - dx, [0, Math.max(0, stage.width - w)]),
      previewBottom: clamp(previewBottom - dy, [0, Math.max(0, stage.height - h)]),
    })
  }

  return (
    <aside
      className="preview-window" aria-label={t('preview.title')}
      style={{
        right: clamp(previewRight, [0, Math.max(0, area.width - size - 2)]), bottom: clamp(previewBottom, [0, Math.max(0, area.height - size - HEADER - 2)]),
      }}
    >
      <header
        onPointerDown={(event) => {
          if (event.target instanceof Element && !event.target.closest('button')) event.currentTarget.setPointerCapture(event.pointerId)
        }}
        onPointerMove={(event) => drag(event, move)}
      >
        <span>{t('preview.title')}</span>
        <button
          className="icon-button small"
          aria-label={t(isPaused ? 'preview.play' : 'preview.pause')}
          title={t(isPaused ? 'preview.play' : 'preview.pause')}
          onClick={() => setPaused(!isPaused)}
        >
          <Icon name={isPaused ? 'play' : 'pause'} />
        </button>
        <button
          className="icon-button small"
          aria-label={t('preview.close')}
          title={t('preview.close')}
          onClick={() => updateSettings({ showPreview: false })}
        >
          <Icon name="close" />
        </button>
      </header>
      <div style={{ minWidth: size, minHeight: size }}>
        <canvas
          ref={canvas}
          style={{
            width: width * scale, height: height * scale, imageRendering: scale < 1 ? 'auto' : 'pixelated',
            background: `repeating-conic-gradient(${checkerDark} 0 25%, ${checkerLight} 0 50%) 0 0 / 16px 16px`,
          }}
        />
      </div>
      <div
        className="corner-handle"
        onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)}
        onPointerMove={(event) =>
          drag(event, (dx, dy) => updateSettings({ previewSize: clamp(previewSize - (Math.abs(dx) > Math.abs(dy) ? dx : dy), RANGES.previewSize) }))
        }
      />
    </aside>
  )
}
