import { BLEND_MODES } from '../core/blend'
import { flattenLayers, fromBackground, layerBelow, mergeDown, toBackground } from '../core/compose'
import {
  celLayers, duplicateLayer, findLayer, getCel, getImage, groupLayer, insertLayer, isReference, layerPath, linkCel, MAX_SPRITE_SIZE,
  moveLayer, newGroupLayer, newImageLayer, putCel, removeLayer, ungroupLayer, updateCel, updateLayer, type Layer, type LayerId, type Sprite,
} from '../core/sprite'
import { PixelImage } from '../core/image'
import { pixelEncoder } from '../core/pixel-color'
import { renderColors } from '../core/render'
import { decodeFile } from '../io/formats'
import type { SpriteDocument } from '../core/workspace'
import { ask, choices } from './forms'
import { hasDocument, type Command, type CommandContext, type CommandGroup, type LayerProperties } from './registry'

type Change = { sprite: Sprite; layerId?: LayerId } | Sprite

/** Etkin katmana uygulanan, sonunda sonuç katmanına geçen komut. */
function layerCommand(
  label: Command<undefined>['label'],
  isAvailable: (layer: Layer, document: SpriteDocument) => boolean,
  change: (sprite: Sprite, layer: Layer, context: CommandContext) => Change,
  shortcuts?: string[],
): Command<undefined> {
  return {
    label,
    shortcuts,
    isEnabled: ({ workspace: { active } }) => active !== null && isAvailable(active.layer, active),
    run: (context) => applyChange(context, label, (sprite, layer) => change(sprite, layer, context)),
  }
}

function applyChange({ workspace }: CommandContext, label: string, change: (sprite: Sprite, layer: Layer) => Change): void {
  const document = workspace.active!
  document.commitFloating()
  const result = change(document.sprite, document.layer)
  const { sprite, layerId } = 'sprite' in result ? result : { sprite: result, layerId: undefined }
  document.apply(label, () => sprite, { layerId })
}

const isBackground = (layer: Layer): boolean => layer.type === 'image' && layer.background
const always = (): boolean => true

/** Adında sıradaki numara: "Katman 3". */
export function nextName({ t }: CommandContext, sprite: Sprite, key: 'layer.defaultName' | 'layer.groupName' | 'layer.tilemapName'): string {
  const names = new Set<string>()
  const visit = (layers: readonly Layer[]): void => {
    for (const layer of layers) {
      names.add(layer.name)
      if (layer.type === 'group') visit(layer.children)
    }
  }
  visit(sprite.layers)
  for (let number = 1; ; number++) {
    const name = t(key, { number })
    if (!names.has(name)) return name
  }
}

/** Katmanı ağaçta bir basamak taşır; grubun ucundaysa gruptan çıkarır. */
function step(sprite: Sprite, layer: Layer, direction: 1 | -1): Sprite {
  const parent = layerPath(sprite.layers, layer.id).at(-2)
  const siblings = parent?.type === 'group' ? parent.children : sprite.layers
  const neighbor = siblings[siblings.findIndex(({ id }) => id === layer.id) + direction]
  const place = direction > 0 ? 'above' : 'below'
  if (neighbor) return moveLayer(sprite, layer.id, neighbor.id, place)
  return parent ? moveLayer(sprite, layer.id, parent.id, place) : sprite
}

/** Zaman çizelgesinde görünen sırayla bütün katmanlar, alttan üste. Kapalı grupların içi atlanır. */
export const visibleRows = (layers: readonly Layer[]): Layer[] =>
  layers.flatMap((layer) =>
    layer.type === 'group' && !layer.collapsed ? [...visibleRows(layer.children), layer] : [layer],
  )

const selectNeighbor = (label: Command<undefined>['label'], direction: 1 | -1, shortcut: string): Command<undefined> => ({
  label,
  shortcuts: [shortcut],
  isEnabled: hasDocument,
  run({ workspace }) {
    const document = workspace.active!
    const rows = visibleRows(document.sprite.layers)
    const next = rows[rows.findIndex(({ id }) => id === document.layerId) + direction]
    if (next) document.activate({ layerId: next.id })
  },
})

const toggle = (label: Command<undefined>['label'], key: 'visible' | 'locked', shortcuts?: string[]): Command<{ layerId: LayerId } | undefined> => ({
  label,
  shortcuts,
  isEnabled: hasDocument,
  run({ workspace }, args) {
    const document = workspace.active!
    document.apply(label, (sprite) => {
      const layer = findLayer(sprite.layers, args?.layerId ?? document.layerId)
      return layer ? updateLayer(sprite, layer.id, { [key]: !layer[key] }) : sprite
    })
  },
})

export const layerCommands: CommandGroup<'layer'> = {
  'layer.new': layerCommand('command.layer.new', always, (sprite, layer, context) => {
    const layerId = sprite.nextId
    return { sprite: insertLayer(sprite, newImageLayer(layerId, nextName(context, sprite, 'layer.defaultName')), layer.id), layerId }
  }, ['Shift+N']),
  'layer.newGroup': layerCommand('command.layer.newGroup', always, (sprite, layer, context) => {
    const layerId = sprite.nextId
    return { sprite: insertLayer(sprite, newGroupLayer(layerId, nextName(context, sprite, 'layer.groupName')), layer.id), layerId }
  }, ['Alt+Shift+N']),
  'layer.duplicate': layerCommand('command.layer.duplicate', always, (sprite, layer, { t }) =>
    duplicateLayer(sprite, layer.id, t('layer.copyName', { name: layer.name })),
  ),
  'layer.delete': {
    label: 'command.layer.delete',
    isEnabled: hasDocument,
    run({ workspace, ui }, args) {
      const document = workspace.active!
      const layer = findLayer(document.sprite.layers, args?.layerId ?? document.layerId)
      if (!layer) return
      const inside = layer.type === 'group' ? celLayers([layer]).length : 1
      if (celLayers(document.sprite.layers).length === inside) return ui?.showNotice('notice.lastLayer')
      const below = layerBelow(document.sprite, layer.id)
      const isActive = layerPath([layer], document.layerId).length > 0
      document.apply('command.layer.delete', (sprite) => removeLayer(sprite, layer.id), {
        layerId: isActive ? below?.id : document.layerId,
      })
    },
  },
  'layer.newReference': {
    label: 'command.layer.newReference',
    isEnabled: (context) => context.files !== null && hasDocument(context),
    async run(context) {
      const document = context.workspace.active!
      const [opened] = await context.files!.open()
      if (!opened) return
      document.commitFloating()
      const { sprite } = document
      const source = decodeFile(opened.file.name, opened.bytes, '')
      const colors = renderColors(source, source.frames[0].id)
      const encode = pixelEncoder(sprite)
      const image = PixelImage.from(source.width, source.height, sprite.colorMode, (x, y) => encode(colors[y * source.width + x]))
      // Oranı bozulmadan tuvale sığar ve ortalanır.
      const scale = Math.min(sprite.width / source.width, sprite.height / source.height)
      const size = { width: Math.max(1, Math.round(source.width * scale)), height: Math.max(1, Math.round(source.height * scale)) }
      const at = { x: Math.floor((sprite.width - size.width) / 2), y: Math.floor((sprite.height - size.height) / 2) }
      const layerId = sprite.nextId
      const name = opened.file.name.replace(/\.[^.]+$/, '')
      let next = insertLayer(sprite, { ...newImageLayer(layerId, name), reference: true, opacity: 128 })
      const [first, ...rest] = sprite.frames
      next = putCel(next, layerId, first.id, { image, ...at, size })
      for (const frame of rest) next = linkCel(next, layerId, first.id, frame.id)
      document.apply('command.layer.newReference', () => next)
    },
  },
  'layer.reference': {
    label: 'command.layer.reference',
    isEnabled: ({ workspace: { active } }) => active !== null && isReference(active.layer),
    async run(context, args) {
      const document = context.workspace.active!
      const { layerId, frameId, layer, sprite } = document
      const cel = getCel(sprite, layerId, frameId)
      if (!cel) return
      const image = getImage(sprite, cel.imageId)
      const change = (before: Sprite, { x, y, scale, opacity }: NonNullable<typeof args>): Sprite => {
        const size = {
          width: Math.max(1, Math.round((image.width * scale) / 100)), height: Math.max(1, Math.round((image.height * scale) / 100)),
        }
        return updateLayer(updateCel(before, layerId, frameId, { x, y, size }), layerId, { opacity: Math.round((opacity * 255) / 100) })
      }
      const position = (value: number) => ({ type: 'number', value, min: -MAX_SPRITE_SIZE, max: MAX_SPRITE_SIZE }) as const
      const values = await ask(context, args, {
        title: 'command.layer.reference',
        fields: {
          x: { ...position(cel.x), label: 'form.x' },
          y: { ...position(cel.y), label: 'form.y' },
          scale: {
            type: 'number', label: 'form.referenceScale', min: 1, max: 6400,
            value: Math.max(1, Math.round(((cel.size?.width ?? image.width) * 100) / image.width)),
          },
          opacity: { type: 'number', label: 'form.opacity', value: Math.round((layer.opacity * 100) / 255), min: 0, max: 100 },
        },
        preview: (next) => change(sprite, next),
      })
      if (values) document.apply('command.layer.reference', (before) => change(before, values))
    },
  },
  'layer.mergeDown': layerCommand(
    'command.layer.mergeDown',
    (layer, { sprite }) => {
      const below = layerBelow(sprite, layer.id)
      return below !== undefined && !isReference(layer) && !isReference(below)
    },
    (sprite, layer) => mergeDown(sprite, layer.id),
  ),
  'layer.flatten': layerCommand(
    'command.layer.flatten', (_layer, { sprite }) => sprite.layers.length > 1 || sprite.layers[0].type !== 'image',
    (sprite, _layer, { t }) => flattenLayers(sprite, t('layer.flattened')),
  ),
  'layer.group': layerCommand(
    'command.layer.group', (layer) => !isBackground(layer),
    (sprite, layer, context) => groupLayer(sprite, layer.id, nextName(context, sprite, 'layer.groupName')),
  ),
  'layer.ungroup': layerCommand(
    'command.layer.ungroup', (layer) => layer.type === 'group' && layer.children.length > 0,
    (sprite, layer) => ({
      sprite: ungroupLayer(sprite, layer.id),
      layerId: layer.type === 'group' ? layer.children[layer.children.length - 1].id : layer.id,
    }),
  ),
  'layer.toBackground': layerCommand(
    'command.layer.toBackground',
    (layer, { sprite }) => layer.type === 'image' && !layer.background && !layer.reference && !sprite.layers.some(isBackground),
    (sprite, layer, { editor }) => toBackground(sprite, layer.id, editor.get().secondary),
  ),
  'layer.fromBackground': layerCommand('command.layer.fromBackground', isBackground, (sprite, layer, context) =>
    fromBackground(sprite, layer.id, layer.name || nextName(context, sprite, 'layer.defaultName')),
  ),
  'layer.moveUp': layerCommand('command.layer.moveUp', (layer) => !isBackground(layer), (sprite, layer) => step(sprite, layer, 1)),
  'layer.moveDown': layerCommand('command.layer.moveDown', (layer) => !isBackground(layer), (sprite, layer) => step(sprite, layer, -1)),
  'layer.selectAbove': selectNeighbor('command.layer.selectAbove', 1, 'Up'),
  'layer.selectBelow': selectNeighbor('command.layer.selectBelow', -1, 'Down'),
  'layer.toggleVisible': toggle('command.layer.toggleVisible', 'visible', ['Shift+X']),
  'layer.toggleLock': toggle('command.layer.toggleLock', 'locked'),
  'layer.properties': {
    label: 'command.layer.properties',
    shortcuts: ['Shift+P', 'F2'],
    isEnabled: hasDocument,
    async run(context, args) {
      const document = context.workspace.active!
      document.commitFloating()
      const { layer, sprite } = document
      const toPatch = ({ name, opacity, blendMode }: LayerProperties) =>
        isBackground(layer) ? { name } : { name, opacity: Math.round((opacity * 255) / 100), blendMode }
      const values = await ask(context, args, {
        title: 'command.layer.properties',
        fields: {
          name: { type: 'text', label: 'form.name', value: layer.name },
          ...(!isBackground(layer) && {
            opacity: { type: 'number', label: 'form.opacity', value: Math.round((layer.opacity * 100) / 255), min: 0, max: 100 },
            blendMode: { type: 'choice', label: 'form.blendMode', value: layer.blendMode, options: choices('blend', BLEND_MODES) },
          }),
        },
        preview: (next) => updateLayer(sprite, layer.id, toPatch(next)),
      })
      if (values) document.apply('command.layer.properties', (before) => updateLayer(before, layer.id, toPatch(values)))
    },
  },
}
