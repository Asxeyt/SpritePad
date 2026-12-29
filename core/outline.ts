import { alpha } from './color'
import { painter, pixelToRgba } from './pixel-color'
import { drawOnCel, getCel, type FrameId, type LayerId, type Sprite } from './sprite'

export interface OutlineOptions {
  readonly color: number
  readonly place: 'outside' | 'inside'
  /** round: yalnızca kenarlar, square: köşeler de */
  readonly corners: 'round' | 'square'
}

/** Dolu piksellerin çevresine (veya içine) bir piksellik çizgi çeker; seçim varsa yalnızca içinde. */
export function outlineCel(sprite: Sprite, layerId: LayerId, frameId: FrameId, { color, place, corners }: OutlineOptions): Sprite {
  if (!getCel(sprite, layerId, frameId)) return sprite
  const { width, height, selection } = sprite
  const toRgba = pixelToRgba(sprite)
  const paint = painter(color, sprite)
  return drawOnCel(sprite, layerId, frameId, (draft) => {
    const filled = new Uint8Array(width * height)
    for (let i = 0; i < filled.length; i++) filled[i] = alpha(toRgba(draft.getPixel(i % width, Math.floor(i / width)))) > 0 ? 1 : 0
    const isFilled = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < width && y < height && filled[y * width + x] === 1
    const wanted = place === 'outside'
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (isFilled(x, y) === wanted || (selection && !selection.has(x, y))) continue
        const touches = NEIGHBORS.some(([dx, dy]) =>
          (corners === 'square' || dx === 0 || dy === 0) && isFilled(x + dx, y + dy) === wanted)
        if (touches) draft.setPixel(x, y, paint(draft.getPixel(x, y)))
      }
    }
  })
}

const NEIGHBORS = [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]] as const
