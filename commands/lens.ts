import type { FrameId, Sprite } from '../core/sprite'
import { lensFor, type Lens, type TilemapMode } from '../core/tilemap'
import type { SpriteDocument } from '../core/workspace'
import type { CommandContext } from './registry'

/** Etkin katman karo haritasıysa, seçili çalışma biçimine göre merceği; değilse null. */
export function activeLens({ editor }: Pick<CommandContext, 'editor'>, document: SpriteDocument): Lens | null {
  const { tilemapMode, tilesetMode } = editor.get()
  return lensFor(document.target, tilemapMode, tilesetMode)
}

/** Görüntü katmanı için yazılmış bir işlemi karo katmanında da çalışır hâle getirir. */
export function throughLens(
  { editor }: CommandContext,
  document: SpriteDocument,
  change: (sprite: Sprite, lens: Lens | null) => Sprite,
  { mode = editor.get().tilemapMode, frameId = document.frameId }: { mode?: TilemapMode; frameId?: FrameId } = {},
): (sprite: Sprite) => Sprite {
  return (sprite) => {
    const lens = lensFor({ sprite, layerId: document.layerId, frameId }, mode, editor.get().tilesetMode)
    return lens ? lens.apply(change(lens.target.sprite, lens)) : change(sprite, null)
  }
}
