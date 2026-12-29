import { PixelImage } from '../core/image'
import { pixelEncoder, pixelToRgba } from '../core/pixel-color'
import { renderColors } from '../core/render'
import {
  emptyPixel, getTileset, insertLayer, newTilemapLayer, spriteFromPixels, type Sprite,
} from '../core/sprite'
import {
  collectTiles, fromTilemap, reorderTiles, tileUsage, toTilemap, turnCell, updateTileset,
} from '../core/tilemap'
import { appendTiles, createTileset, tileCount, tileId, type Tileset } from '../core/tileset'
import type { SpriteDocument } from '../core/workspace'
import { UserError } from '../i18n/user-error'
import { decodeFile, FORMATS } from '../io/formats'
import { baseName } from './names'
import { ask } from './forms'
import { nextName } from './layers'
import type { Command, CommandContext, CommandGroup } from './registry'

export const TILE_SIZES = [1, 256] as const
export const MAX_TILES = 65535

/** Etkin katmanın tileset'i; karo katmanı seçili değilse null. */
export function activeTileset(document: SpriteDocument | null): Tileset | null {
  return document?.layer.type === 'tilemap' ? getTileset(document.sprite, document.layer.tilesetId) : null
}

const hasTileset = ({ workspace }: CommandContext): boolean => activeTileset(workspace.active) !== null
const hasTile = ({ workspace }: CommandContext): boolean => (workspace.active ? tileId(workspace.active.tile) : 0) !== 0

const sizeField = (label: 'form.tileWidth' | 'form.tileHeight', value: number) =>
  ({ type: 'number', label, value, min: TILE_SIZES[0], max: TILE_SIZES[1] }) as const

/** Tileset'i değiştirip sonucu geçmişe ekler; tile verilirse o karo seçilir. */
function change(
  { workspace }: CommandContext, label: Command<undefined>['label'],
  run: (sprite: Sprite, tileset: Tileset, document: SpriteDocument) => { sprite: Sprite; tile?: number },
): void {
  const document = workspace.active!
  document.commitFloating()
  const { sprite, tile } = run(document.sprite, activeTileset(document)!, document)
  document.apply(label, () => sprite)
  if (tile !== undefined) document.tile = tile
}

const turn = (label: 'command.tile.flipX' | 'command.tile.flipY' | 'command.tile.rotate', next: (cell: number) => number): Command<undefined> => ({
  label,
  isEnabled: (context) =>
    hasTile(context) && (label !== 'command.tile.rotate' || isSquare(activeTileset(context.workspace.active)!)),
  run({ workspace }) {
    workspace.active!.tile = next(workspace.active!.tile)
  },
})
const isSquare = ({ tileWidth, tileHeight }: Tileset): boolean => tileWidth === tileHeight

const step = (label: 'command.tile.next' | 'command.tile.previous', direction: 1 | -1): Command<undefined> => ({
  label,
  isEnabled: (context) => hasTileset(context) && tileCount(activeTileset(context.workspace.active)!) > 1,
  run({ workspace, editor }) {
    const document = workspace.active!
    const count = tileCount(activeTileset(document)!) - 1
    document.tile = ((tileId(document.tile) - 1 + direction + count) % count) + 1
    editor.set({ tilemapMode: 'tiles' })
  },
})

export const tilemapCommands: CommandGroup<'tilemap' | 'tile' | 'tileset'> = {
  'tilemap.toggleMode': {
    label: 'command.tilemap.toggleMode',
    shortcuts: ['Shift+T'],
    isEnabled: hasTileset,
    run({ workspace, editor }) {
      workspace.active!.commitFloating()
      editor.set({ tilemapMode: editor.get().tilemapMode === 'tiles' ? 'pixels' : 'tiles' })
    },
  },
  'tilemap.new': {
    label: 'command.tilemap.new',
    isEnabled: ({ workspace }) => workspace.active !== null,
    async run(context, args) {
      const document = context.workspace.active!
      document.commitFloating()
      const { sprite } = document
      const { defaultTileWidth, defaultTileHeight } = context.settings.get()
      const isNew = ({ tileset }: { tileset?: unknown }): boolean => tileset === 'new'
      const values = await ask(context, args, {
        title: 'command.tilemap.new',
        confirm: 'newSprite.create',
        fields: {
          name: { type: 'text', label: 'form.name', value: nextName(context, sprite, 'layer.tilemapName') },
          tileset: {
            type: 'choice', label: 'form.tileset', value: 'new',
            options: [
              { value: 'new', label: 'form.tileset.new' },
              ...sprite.tilesets.map(({ id, name, tileWidth, tileHeight }) => ({ value: String(id), text: `${name || id} (${tileWidth}×${tileHeight})` })),
            ],
            isVisible: () => sprite.tilesets.length > 0,
          },
          width: { ...sizeField('form.tileWidth', defaultTileWidth), isVisible: isNew },
          height: { ...sizeField('form.tileHeight', defaultTileHeight), isVisible: isNew },
        },
      })
      if (!values) return
      const layerId = sprite.nextId
      const existing = sprite.tilesets.find(({ id }) => String(id) === values.tileset)
      const tileset = existing ??
        createTileset(layerId + 1, values.name, values.width, values.height, sprite.colorMode, emptyPixel(sprite))
      const added = existing ? sprite : { ...sprite, tilesets: [...sprite.tilesets, tileset] }
      const next = insertLayer(added, newTilemapLayer(layerId, values.name, tileset.id), document.layerId)
      document.apply('command.tilemap.new', () => ({ ...next, nextId: layerId + 2 }), { layerId })
    },
  },
  'tilemap.fromLayer': {
    label: 'command.tilemap.fromLayer',
    isEnabled: ({ workspace: { active } }) => active?.layer.type === 'image' && !active.layer.reference,
    async run(context, args) {
      const document = context.workspace.active!
      document.commitFloating()
      const { layerId, layer } = document
      const { defaultTileWidth, defaultTileHeight } = context.settings.get()
      const values = await ask(context, args, {
        title: 'command.tilemap.fromLayer',
        fields: {
          width: { ...sizeField('form.tileWidth', defaultTileWidth) },
          height: { ...sizeField('form.tileHeight', defaultTileHeight) },
          matchFlipped: { type: 'checkbox', label: 'form.matchFlipped', hint: 'form.matchFlipped.hint', value: false },
        },
      })
      if (!values) return
      document.apply('command.tilemap.fromLayer', (sprite) => {
        const blank = createTileset(sprite.nextId, layer.name, values.width, values.height, sprite.colorMode, emptyPixel(sprite))
        return toTilemap(sprite, layerId, blank, values.matchFlipped)
      })
    },
  },
  'tilemap.toImage': {
    label: 'command.tilemap.toImage',
    isEnabled: hasTileset,
    run({ workspace }) {
      const document = workspace.active!
      document.apply('command.tilemap.toImage', (sprite) => fromTilemap(sprite, document.layerId))
    },
  },

  'tile.select': {
    label: 'command.tile.select',
    isEnabled: hasTileset,
    run({ workspace, editor }, { cell }) {
      const document = workspace.active!
      document.tile = cell
      const { brush } = editor.get()
      // Çok karolu fırça seçiliyken karo seçmek tek karoya döner.
      editor.set({ tilemapMode: 'tiles', ...(brush.shape === 'custom' && { brush: { ...brush, shape: 'square', size: 1 } }) })
    },
  },
  'tile.next': step('command.tile.next', 1),
  'tile.previous': step('command.tile.previous', -1),
  'tile.flipX': turn('command.tile.flipX', (cell) => turnCell(cell, true, false)),
  'tile.flipY': turn('command.tile.flipY', (cell) => turnCell(cell, false, true)),
  'tile.rotate': turn('command.tile.rotate', (cell) => turnCell(cell, false, false, 1)),
  'tile.add': {
    label: 'command.tile.add',
    isEnabled: hasTileset,
    run(context) {
      change(context, 'command.tile.add', (sprite, tileset) => {
        checkCount(tileCount(tileset) + 1)
        const { tileWidth, tileHeight, id } = tileset
        const blank = PixelImage.blank(tileWidth, tileHeight, sprite.colorMode, emptyPixel(sprite))
        return { sprite: updateTileset(sprite, id, { image: appendTiles(tileset, [blank]).image }), tile: tileCount(tileset) }
      })
    },
  },
  'tile.duplicate': {
    label: 'command.tile.duplicate',
    isEnabled: hasTile,
    run(context) {
      change(context, 'command.tile.duplicate', (sprite, tileset, { tile }) => {
        checkCount(tileCount(tileset) + 1)
        const { tileWidth, tileHeight, image } = tileset
        const copy = PixelImage.from(tileWidth, tileHeight, image.mode, (x, y) => image.getPixel(x, tileId(tile) * tileHeight + y))
        return { sprite: updateTileset(sprite, tileset.id, { image: appendTiles(tileset, [copy]).image }), tile: tileCount(tileset) }
      })
    },
  },
  'tile.remove': {
    label: 'command.tile.remove',
    isEnabled: hasTile,
    run(context) {
      change(context, 'command.tile.remove', (sprite, tileset, { tile }) => {
        const removed = tileId(tile)
        const rest = allTiles(tileset).filter((id) => id !== removed)
        return { sprite: reorderTiles(sprite, tileset.id, rest), tile: Math.min(removed, rest.length) }
      })
    },
  },
  'tile.move': {
    label: 'command.tile.move',
    isEnabled: hasTileset,
    run(context, { from, target }) {
      const count = tileCount(activeTileset(context.workspace.active)!)
      if (from < 1 || from >= count || target === from || target === from + 1) return
      change(context, 'command.tile.move', (sprite, tileset) => {
        const at = Math.min(count, Math.max(1, target)) - (target > from ? 1 : 0)
        const order = allTiles(tileset).filter((id) => id !== from).toSpliced(at - 1, 0, from)
        return { sprite: reorderTiles(sprite, tileset.id, order), tile: at }
      })
    },
  },

  'tileset.properties': {
    label: 'command.tileset.properties',
    isEnabled: hasTileset,
    async run(context, args) {
      const { name, baseIndex, id } = activeTileset(context.workspace.active)!
      const values = await ask(context, args, {
        title: 'command.tileset.properties',
        fields: {
          name: { type: 'text', label: 'form.name', value: name },
          baseIndex: { type: 'number', label: 'form.baseIndex', hint: 'form.baseIndex.hint', value: baseIndex, min: 0, max: 9999 },
        },
      })
      if (values) context.workspace.active!.apply('command.tileset.properties', (sprite) => updateTileset(sprite, id, values))
    },
  },
  'tileset.removeUnused': {
    label: 'command.tileset.removeUnused',
    isEnabled: hasTileset,
    run(context) {
      const document = context.workspace.active!
      const tileset = activeTileset(document)!
      const usage = tileUsage(document.sprite, tileset.id)
      const used = allTiles(tileset).filter((id) => usage.has(id))
      if (used.length === tileCount(tileset) - 1) return context.ui?.showNotice('notice.noUnusedTiles')
      change(context, 'command.tileset.removeUnused', (sprite) => ({ sprite: reorderTiles(sprite, tileset.id, used), tile: Math.min(1, used.length) }))
    },
  },
  'tileset.import': {
    label: 'command.tileset.import',
    isEnabled: (context) => context.files !== null && hasTileset(context),
    async run(context) {
      const [opened] = await context.files!.open()
      if (!opened || !hasTileset(context)) return
      const source = decodeFile(opened.file.name, opened.bytes, '')
      const colors = renderColors(source, source.frames[0].id)
      change(context, 'command.tileset.import', (sprite, tileset) => {
        const { tileWidth, tileHeight } = tileset
        const encode = pixelEncoder(sprite)
        const empty = emptyPixel(sprite)
        const collector = collectTiles(tileset, false, empty)
        for (let row = 0; (row + 1) * tileHeight <= source.height; row++) {
          for (let column = 0; (column + 1) * tileWidth <= source.width; column++) {
            collector.cellFor(PixelImage.from(tileWidth, tileHeight, sprite.colorMode, (x, y) => {
              const color = colors[(row * tileHeight + y) * source.width + column * tileWidth + x]
              return color === 0 ? empty : encode(color)
            }))
          }
        }
        const next = collector.finish()
        if (next === tileset) throw new UserError('error.noTiles', { width: tileWidth, height: tileHeight })
        checkCount(tileCount(next))
        return { sprite: updateTileset(sprite, tileset.id, { image: next.image }), tile: tileCount(tileset) }
      })
    },
  },
  'tileset.export': {
    label: 'command.tileset.export',
    isEnabled: (context) => context.files !== null && hasTileset(context) && tileCount(activeTileset(context.workspace.active)!) > 1,
    async run(context, args) {
      const document = context.workspace.active!
      document.commitFloating()
      const { sprite } = document
      const tileset = activeTileset(document)!
      const count = tileCount(tileset) - 1
      const values = await ask(context, args, {
        title: 'command.tileset.export',
        confirm: 'export.confirm',
        fields: { columns: { type: 'number', label: 'form.columns', value: Math.ceil(Math.sqrt(count)), min: 1, max: Math.min(256, count) } },
      })
      if (!values) return
      const file = await context.files!.chooseSavePath(`${tileset.name || baseName(document, context.t)}.png`, [FORMATS.png])
      if (!file) return
      const sheet = tilesetSheet(sprite, tileset, values.columns)
      await context.files!.write(file, FORMATS.png.encode(sheet, sheet.frames[0].id))
      context.ui?.showNotice('notice.exported')
    },
  },
}

const allTiles = (tileset: Tileset): number[] => Array.from({ length: tileCount(tileset) - 1 }, (_, i) => i + 1)

function checkCount(count: number): void {
  if (count > MAX_TILES) throw new UserError('error.tooManyTiles', { max: MAX_TILES })
}

/** Karoları (boş karo hariç) sütunlara dizilmiş bir sprite olarak verir. */
export function tilesetSheet(sprite: Sprite, tileset: Tileset, columns: number): Sprite {
  const { tileWidth, tileHeight, image } = tileset
  const count = tileCount(tileset) - 1
  const { colorMode, palette, transparentIndex } = sprite
  const size = { width: columns * tileWidth, height: Math.ceil(count / columns) * tileHeight }
  return spriteFromPixels({ ...size, colorMode, palette, transparentIndex }, '', (x, y) => {
    const id = Math.floor(y / tileHeight) * columns + Math.floor(x / tileWidth) + 1
    return id > count ? emptyPixel(sprite) : image.getPixel(x % tileWidth, id * tileHeight + (y % tileHeight))
  })
}

/** Karonun ekranda gösterilecek renkleri, RGBA. */
export function tileColors(sprite: Sprite, { image, tileWidth, tileHeight }: Tileset, id: number): Uint32Array<ArrayBuffer> {
  const toRgba = pixelToRgba(sprite)
  return Uint32Array.from({ length: tileWidth * tileHeight }, (_, i) =>
    toRgba(image.getPixel(i % tileWidth, id * tileHeight + Math.floor(i / tileWidth)))) as Uint32Array<ArrayBuffer>
}
