import { useEffect, useRef } from 'react'
import type { SpriteDocument } from '../../../core/workspace'
import { useTranslate } from '../store'
import { CanvasController } from './controller'

export function CanvasView({ document, paneId }: { document: SpriteDocument; paneId: number }) {
  const t = useTranslate()
  const canvas = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const controller = new CanvasController(canvas.current!, document, paneId)
    return () => controller.dispose()
  }, [document, paneId])

  return <canvas ref={canvas} className="canvas" tabIndex={0} aria-label={t('document.canvas')} />
}
