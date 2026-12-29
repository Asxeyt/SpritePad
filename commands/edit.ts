import type { historyCommands } from './workspace'
import { Floating, clearPixels, copyPixels, fillPixels, liftSelection, type FloatingPiece, type Placement } from '../core/floating'
import { PixelImage } from '../core/image'
import { borderMask, combineMasks, growMask, invertMask, Mask, shrinkMask } from '../core/mask'
import { outlineCel } from '../core/outline'
import { painter, pixelEncoder, pixelToRgba } from '../core/pixel-color'
import { celBounds } from '../core/render'
import { flipCels, rotateContent } from '../core/sprite-ops'
import { emptyPixel, getCel, mapCels, removeCel, spriteBounds, type FrameId, type LayerId, type Sprite } from '../core/sprite'
import { cellToColor, LensFloating, lensFor, type Lens } from '../core/tilemap'
import type { SpriteDocument } from '../core/workspace'
import { ask, choices } from './forms'
import { activeLens, throughLens } from './lens'
import {
  drawableDocument, hasDocument, hasSelection, type Command, type CommandContext, type CommandGroup,
} from './registry'
import { activeTileset } from './tilemap'

/** Etkin cel'in tamamı veya seçili kısmı; ikisi de boşsa null. */
function pieceArea({ sprite, layer, frameId }: SpriteDocument): Mask | null {
  if (sprite.selection) return sprite.selection
  const cel = layer.type === 'group' ? undefined : getCel(sprite, layer.id, frameId)
  return cel && layer.type !== 'group' ? Mask.rect(celBounds(sprite, layer, cel)) : null
}

async function copy(context: CommandContext): Promise<boolean> {
  const { clipboard, workspace } = context
  const document = workspace.active
  if (!document || document.layer.type === 'group') return false
  document.commitFloating()
  const area = pieceArea(document)
  if (!area) return false
  const at = { x: area.bounds.x, y: area.bounds.y }
  const pixelView = lensFor(document.target, 'pixels', 'auto')?.target ?? document.target
  const { pixels, mask } = copyPixels(pixelView.sprite, document.layerId, document.frameId, area)
  const toRgba = pixelToRgba(document.sprite)
  const colors = PixelImage.from(pixels.width, pixels.height, 'rgb', (x, y) => toRgba(pixels.getPixel(x, y)))
  const piece = { pixels: colors, mask, at }
  await clipboard.write(piece)

  const lens = activeLens(context, document)
  const selection = lens?.target.sprite.selection ?? (lens && Mask.rect(spriteBounds(lens.target.sprite)))
  clipboard.tiles = lens?.mode === 'tiles' && selection
    ? {
        cells: copyPixels(lens.target.sprite, document.layerId, document.frameId, selection).pixels,
        mask: selection.translate(-selection.bounds.x, -selection.bounds.y), at: selection.bounds, piece,
        tileset: activeTileset(document)!.image,
      }
    : null
  return true
}

const isSameImage = (a: PixelImage, b: PixelImage): boolean => {
  if (a.width !== b.width || a.height !== b.height) return false
  for (let y = 0; y < a.height; y++) {
    for (let x = 0; x < a.width; x++) if (a.getPixel(x, y) !== b.getPixel(x, y)) return false
  }
  return true
}

/** Seçili pikselleri siler; seçim yoksa cel'in tamamını kaldırır. */
function clear(context: CommandContext, label: string): void {
  const document = drawableDocument(context)
  if (!document) return
  const { floating, layerId, frameId } = document
  if (floating) {
    // Kaldırılmış parça zaten yerinden ayrıldı; geriye altındaki hâl kalır.
    document.cancelFloating()
    if (floating.label === 'command.edit.move') document.apply(label, () => ({ ...floating.base, selection: null }))
    return
  }
  document.apply(label, document.sprite.selection
    ? throughLens(context, document, (sprite) =>
        sprite.selection ? clearPixels(sprite, layerId, frameId, sprite.selection, context.editor.get().secondary) : sprite)
    : (sprite) => removeCel(sprite, layerId, frameId))
}

/** Seçili parçayı kaldırır ve yerini değiştirir. */
function transform(
  context: CommandContext,
  label: string,
  change: (placement: Placement) => Placement,
  changeCel: (sprite: Sprite, document: SpriteDocument) => Sprite,
): void {
  const document = drawableDocument(context)
  if (!document) return
  if (!document.floating && !document.sprite.selection) {
    document.apply(label, (sprite) => changeCel(sprite, document))
    return
  }
  const floating = floatSelection(context, document)
  if (!floating) return
  floating.placement = change(floating.placement)
  document.floatingChanged()
}

/** Katmanın kareleri; bağlı cel'lerden yalnızca biri. */
function uniqueCels(sprite: Sprite, layerId: LayerId): FrameId[] {
  const seen = new Set<number>()
  return sprite.frames.flatMap(({ id }) => {
    const cel = getCel(sprite, layerId, id)
    if (!cel || seen.has(cel.imageId)) return []
    seen.add(cel.imageId)
    return [id]
  })
}

/** Karo katmanındaysa parçayı merceğin üzerinden yüzdürür. */
export function floatPiece({ editor }: CommandContext, document: SpriteDocument, piece: Floating, lens: Lens | null): FloatingPiece {
  const floating = lens ? new LensFloating(lens, piece) : piece
  floating.method = editor.get().rotation
  document.float(floating)
  return floating
}

export function floatSelection(context: CommandContext, document: SpriteDocument): FloatingPiece | null {
  if (document.floating) return document.floating
  if (document.layer.type === 'group') return null
  const lens = activeLens(context, document)
  const { sprite, layerId, frameId } = lens?.target ?? document.target
  const piece = liftSelection(sprite, layerId, frameId, context.editor.get().secondary)
  return piece && floatPiece(context, document, piece, lens)
}

/** Doldururken sürülecek boya: ön renk veya seçili karo. */
function currentPaint({ editor }: CommandContext, { tile }: SpriteDocument, sprite: Sprite, lens: Lens | null): (current: number) => number {
  const color = cellToColor(tile)
  return lens?.mode === 'tiles' ? () => color : painter(editor.get().primary, sprite)
}

const flip = (axis: 'horizontal' | 'vertical', label: 'command.edit.flipHorizontal' | 'command.edit.flipVertical', shortcut: string): Command<undefined> => ({
  label,
  shortcuts: [shortcut],
  isEnabled: hasDocument,
  run: (context) =>
    transform(
      context, label,
      (placement) => {
        // Dönmüş parçayı aynalamak, açısını da ters çevirir.
        const { width, height, angle } = placement
        return axis === 'horizontal'
          ? { ...placement, width: -width, angle: -angle }
          : { ...placement, height: -height, angle: -angle }
      },
      (sprite, { layerId, frameId }) =>
        flipCels(sprite, axis, (bounds) => bounds, (layer, frame) => layer.id === layerId && frame === frameId),
    ),
})

const rotate = (angle: 90 | 180 | 270, label: 'command.edit.rotateRight' | 'command.edit.rotate180' | 'command.edit.rotateLeft'): Command<undefined> => ({
  label,
  isEnabled: hasDocument,
  run: (context) =>
    transform(
      context, label,
      (placement) => ({ ...placement, angle: (placement.angle + angle) % 360 }),
      (sprite, document) => rotateCel(sprite, document, (angle / 90) as 1 | 2 | 3),
    ),
})

/** Cel'i kendi merkezi çevresinde döndürür. */
function rotateCel(sprite: Sprite, { layerId, frameId, layer }: SpriteDocument, turns: 1 | 2 | 3): Sprite {
  if (layer.type === 'group' || (layer.type === 'image' && layer.background)) return sprite
  return mapCels(
    sprite,
    (image, cel, target) => {
      const { x, y, width, height } = celBounds(sprite, target, cel)
      const shift = turns === 2 ? 0 : Math.trunc((width - height) / 2)
      const { size } = cel
      return {
        image: rotateContent(sprite, target, image, turns), x: x + shift, y: y - shift,
        ...(size && turns !== 2 && { size: { width: size.height, height: size.width } }),
      }
    },
    (target, frame) => target.id === layerId && frame === frameId,
  )
}

export const editCommands: Omit<CommandGroup<'edit' | 'select'>, keyof typeof historyCommands> = {
  'edit.undo': {
    label: 'command.edit.undo',
    shortcuts: ['CmdOrCtrl+Z'],
    isEnabled: ({ workspace }) => workspace.active?.canUndo ?? false,
    run({ workspace }) {
      workspace.active?.undo()
    },
  },
  'edit.redo': {
    label: 'command.edit.redo',
    shortcuts: ['CmdOrCtrl+Shift+Z', 'CmdOrCtrl+Y'],
    isEnabled: ({ workspace }) => workspace.active?.history.canRedo ?? false,
    run({ workspace }) {
      workspace.active?.redo()
    },
  },
  'edit.cut': {
    label: 'command.edit.cut',
    shortcuts: ['CmdOrCtrl+X'],
    isEnabled: hasDocument,
    async run(context) {
      if (drawableDocument(context) && (await copy(context))) clear(context, 'command.edit.cut')
    },
  },
  'edit.copy': {
    label: 'command.edit.copy',
    shortcuts: ['CmdOrCtrl+C'],
    isEnabled: hasDocument,
    async run(context) {
      await copy(context)
    },
  },
  'edit.paste': {
    label: 'command.edit.paste',
    shortcuts: ['CmdOrCtrl+V'],
    isEnabled: hasDocument,
    async run(context) {
      const document = drawableDocument(context)
      const piece = document && (await context.clipboard.read())
      if (!piece) return
      document.commitFloating()
      const { layerId, frameId } = document
      const { tiles } = context.clipboard
      const lens = activeLens(context, document)
      const isTiles = lens?.mode === 'tiles' && tiles?.tileset === activeTileset(document)?.image && isSameImage(tiles!.piece.pixels, piece.pixels)
      if (lens && isTiles) {
        const { sprite } = lens.target
        floatPiece(context, document, new Floating(sprite, sprite, layerId, frameId, tiles!.cells, tiles!.mask, tiles!.at, 'command.edit.paste'), lens)
      } else {
        // Görüntüler karo katmanına piksel olarak gelir, bırakılınca karolara bölünür.
        const pixelLens = lens && lensFor(document.target, 'pixels', context.editor.get().tilesetMode)
        const { sprite } = pixelLens?.target ?? document.target
        const encode = pixelEncoder(sprite)
        const { width, height } = piece.pixels
        const pixels = PixelImage.from(width, height, sprite.colorMode, (x, y) => {
          const color = piece.pixels.getPixel(x, y)
          return color === 0 ? emptyPixel(sprite) : encode(color)
        })
        const isInside = piece.at && piece.at.x < sprite.width && piece.at.y < sprite.height &&
          piece.at.x + width > 0 && piece.at.y + height > 0
        const at = isInside && piece.at
          ? piece.at
          : { x: Math.floor((sprite.width - width) / 2), y: Math.floor((sprite.height - height) / 2) }
        floatPiece(context, document, new Floating(sprite, sprite, layerId, frameId, pixels, piece.mask, at, 'command.edit.paste'), pixelLens)
      }
      // Yapıştırılan parça hemen taşınabilsin.
      context.editor.set({ tool: 'move' })
    },
  },
  'edit.delete': {
    label: 'command.edit.delete',
    shortcuts: ['Delete', 'Backspace'],
    isEnabled: hasDocument,
    run: (context) => clear(context, 'command.edit.delete'),
  },
  'edit.fill': {
    label: 'command.edit.fill',
    shortcuts: ['F'],
    isEnabled: hasDocument,
    run(context) {
      const document = drawableDocument(context)
      if (!document) return
      const { layerId, frameId } = document
      document.apply('command.edit.fill', throughLens(context, document, (sprite, lens) =>
        fillPixels(sprite, layerId, frameId, sprite.selection ?? Mask.rect(spriteBounds(sprite))!, currentPaint(context, document, sprite, lens))))
    },
  },
  'edit.stroke': {
    label: 'command.edit.stroke',
    shortcuts: ['S'],
    isEnabled: hasDocument,
    async run(context, args) {
      const document = drawableDocument(context)
      if (!document) return
      const { layerId, frameId } = document
      document.commitFloating()
      const stroke = (before: Sprite, width: number): Sprite => throughLens(context, document, (sprite, lens) => {
        const border = borderMask(sprite.selection ?? Mask.rect(spriteBounds(sprite))!, width)
        return border ? fillPixels(sprite, layerId, frameId, border, currentPaint(context, document, sprite, lens)) : sprite
      })(before)
      const values = await ask(context, args, {
        title: 'command.edit.stroke',
        fields: { width: { type: 'number', label: 'form.strokeWidth', value: 1, min: 1, max: 64 } },
        preview: ({ width }) => stroke(document.sprite, width),
      })
      if (values) document.apply('command.edit.stroke', (sprite) => stroke(sprite, values.width))
    },
  },
  'edit.outline': {
    label: 'command.edit.outline',
    shortcuts: ['Shift+O'],
    isEnabled: hasDocument,
    async run(context, args) {
      const document = drawableDocument(context)
      if (!document) return
      document.commitFloating()
      const { layerId, frameId } = document
      const change = (sprite: Sprite, { scope, ...options }: NonNullable<typeof args>): Sprite =>
        (scope === 'cel' ? [frameId] : uniqueCels(sprite, layerId)).reduce(
          (result, frame) =>
            throughLens(context, document, (view) => outlineCel(view, layerId, frame, options), { mode: 'pixels', frameId: frame })(result),
          sprite)
      const values = await ask(context, args, {
        title: 'command.edit.outline',
        fields: {
          color: { type: 'color', label: 'settings.color', value: context.editor.get().primary },
          place: { type: 'choice', label: 'form.outline.place', value: 'outside', options: choices('form.outline', ['outside', 'inside']) },
          corners: { type: 'choice', label: 'form.outline.corners', value: 'round', options: choices('form.outline', ['round', 'square']) },
          scope: { type: 'choice', label: 'form.scope', value: 'cel', options: choices('form.scope', ['cel', 'layer']) },
        },
        preview: (next) => change(document.sprite, next),
      })
      if (values) document.apply('command.edit.outline', (sprite) => change(sprite, values))
    },
  },
  'edit.flipHorizontal': flip('horizontal', 'command.edit.flipHorizontal', 'Shift+H'),
  'edit.flipVertical': flip('vertical', 'command.edit.flipVertical', 'Shift+V'),
  'edit.rotateRight': rotate(90, 'command.edit.rotateRight'),
  'edit.rotateLeft': rotate(270, 'command.edit.rotateLeft'),
  'edit.rotate180': rotate(180, 'command.edit.rotate180'),

  'select.all': selectCommand('command.select.all', ['CmdOrCtrl+A'], hasDocument, (_mask, sprite) => Mask.rect(spriteBounds(sprite))),
  'select.none': selectCommand('command.select.none', ['CmdOrCtrl+D'], hasSelection, () => null),
  'select.invert': selectCommand('command.select.invert', ['CmdOrCtrl+Shift+I'], hasDocument, (mask, sprite) =>
    invertMask(mask, spriteBounds(sprite)),
  ),
  'select.grow': resizeSelection('command.select.grow', (mask, size, sprite) => growMask(mask, size, spriteBounds(sprite))),
  'select.shrink': resizeSelection('command.select.shrink', shrinkMask),
  'select.border': resizeSelection('command.select.border', borderMask),
}

type SelectLabel = `command.select.${'all' | 'none' | 'invert' | 'grow' | 'shrink' | 'border'}`

function selectCommand(
  label: SelectLabel,
  shortcuts: string[],
  isEnabled: (context: CommandContext) => boolean,
  change: (mask: Mask | null, sprite: Sprite) => Mask | null,
): Command<undefined> {
  return {
    label,
    shortcuts,
    isEnabled,
    run({ workspace }) {
      workspace.active?.apply(label, (sprite) => withSelection(sprite, change(sprite.selection, sprite)))
    },
  }
}

const withSelection = (sprite: Sprite, mask: Mask | null): Sprite => {
  const selection = combineMasks(null, mask, 'replace')
  return selection === sprite.selection ? sprite : { ...sprite, selection }
}

function resizeSelection(
  label: SelectLabel,
  change: (mask: Mask, size: number, sprite: Sprite) => Mask | null,
): Command<{ size: number } | undefined> {
  return {
    label,
    isEnabled: hasSelection,
    async run(context, args) {
      const document = context.workspace.active!
      document.commitFloating()
      const apply = (sprite: Sprite, size: number): Sprite =>
        sprite.selection ? withSelection(sprite, change(sprite.selection, size, sprite)) : sprite
      const values = await ask(context, args, {
        title: label,
        fields: { size: { type: 'number', label: 'form.pixels', value: 1, min: 1, max: 256 } },
        preview: ({ size }) => apply(document.sprite, size),
      })
      if (values) document.apply(label, (sprite) => apply(sprite, values.size))
    },
  }
}
