import type { Point } from './geometry'
import { celLayers, getCel, moveCel, requireLayer, type Sprite } from './sprite'
import type { DrawTarget, Gesture, Modifiers } from './tools'

/** Katmanın (grupsa içindekilerin) bu karedeki cel'lerini kaydırır. Arka plan yerinde kalır. */
export function moveLayerContent({ sprite, layerId, frameId }: DrawTarget, dx: number, dy: number): Sprite {
  let result = sprite
  for (const layer of celLayers([requireLayer(sprite, layerId)])) {
    const cel = getCel(sprite, layer.id, frameId)
    if (!cel || (layer.type === 'image' && layer.background)) continue
    result = moveCel(result, layer.id, frameId, cel.x + dx, cel.y + dy)
  }
  return result
}

/** Seçim yokken Taşı aracı: katmanın içeriğini sürükler. */
export class MoveGesture implements Gesture {
  sprite: Sprite

  constructor(
    readonly target: DrawTarget,
    private start: Point,
  ) {
    this.sprite = target.sprite
  }

  move(point: Point, { constrain }: Modifiers): void {
    let dx = point.x - this.start.x
    let dy = point.y - this.start.y
    if (constrain) [dx, dy] = Math.abs(dx) > Math.abs(dy) ? [dx, 0] : [0, dy]
    this.sprite = moveLayerContent(this.target, dx, dy)
  }

  shift(): void {}
}
