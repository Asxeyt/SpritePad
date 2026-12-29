import { visibleContentBounds } from '../core/compose'
import type { FlipAxis, QuarterTurns } from '../core/resample'
import { flipSprite, resizeCanvas, rotateSprite, scaleSprite } from '../core/sprite-ops'
import { mapCels, MAX_SPRITE_SIZE, spriteBounds, type Sprite } from '../core/sprite'
import { ask, choices } from './forms'
import { hasDocument, hasSelection, type Command, type CommandContext, type CommandGroup } from './registry'

const spriteCommand = (
  label: Command<undefined>['label'],
  change: (sprite: Sprite, context: CommandContext) => Sprite,
  isEnabled = hasDocument,
): Command<undefined> => ({
  label,
  isEnabled,
  run(context) {
    context.workspace.active?.apply(label, (sprite) => change(sprite, context))
    context.ui?.zoomToFit()
  },
})

const flip = (label: Command<undefined>['label'], axis: FlipAxis) =>
  spriteCommand(label, (sprite) => flipSprite(sprite, axis))
const rotate = (label: Command<undefined>['label'], turns: QuarterTurns) =>
  spriteCommand(label, (sprite) => rotateSprite(sprite, turns))

const size = (value: number) => ({ type: 'number', value, min: 1, max: MAX_SPRITE_SIZE }) as const
const offset = (value: number) => ({ type: 'number', value, min: -MAX_SPRITE_SIZE, max: MAX_SPRITE_SIZE }) as const

export const spriteCommands: Omit<CommandGroup<'sprite'>, 'sprite.colorMode' | 'sprite.replaceColor' | 'sprite.harmony'> = {
  'sprite.size': {
    label: 'command.sprite.size',
    shortcuts: ['CmdOrCtrl+Alt+I'],
    isEnabled: hasDocument,
    async run(context, args) {
      const document = context.workspace.active!
      document.commitFloating()
      const { width, height } = document.sprite
      const values = await ask(context, args, {
        title: 'command.sprite.size',
        fields: {
          width: { ...size(width), label: 'newSprite.width' },
          height: { ...size(height), label: 'newSprite.height' },
          method: { type: 'choice', label: 'form.scaleMethod', value: 'nearest', options: choices('scale', ['nearest', 'smooth']) },
        },
      })
      if (!values) return
      document.apply('command.sprite.size', (sprite) =>
        values.width === sprite.width && values.height === sprite.height
          ? sprite
          : scaleSprite(sprite, values.width, values.height, values.method),
      )
      context.ui?.zoomToFit()
    },
  },
  'sprite.pixelRatio': {
    label: 'command.sprite.pixelRatio',
    isEnabled: hasDocument,
    async run(context, args) {
      const document = context.workspace.active!
      const { pixelRatio } = document.sprite
      const change = (sprite: Sprite, ratio: string): Sprite => {
        const [width, height] = ratio.split(':').map(Number)
        return sprite.pixelRatio.width === width && sprite.pixelRatio.height === height ? sprite : { ...sprite, pixelRatio: { width, height } }
      }
      const values = await ask(context, args, {
        title: 'command.sprite.pixelRatio',
        fields: {
          ratio: {
            type: 'choice', label: 'form.pixelRatio', hint: 'form.pixelRatio.hint', value: `${pixelRatio.width}:${pixelRatio.height}`,
            options: choices('pixelRatio', ['1:1', '2:1', '1:2']),
          },
        },
      })
      if (values && document.apply('command.sprite.pixelRatio', (sprite) => change(sprite, values.ratio))) context.ui?.zoomToFit()
    },
  },
  'sprite.canvasSize': {
    label: 'command.sprite.canvasSize',
    shortcuts: ['CmdOrCtrl+Alt+C'],
    isEnabled: hasDocument,
    async run(context, args) {
      const document = context.workspace.active!
      document.commitFloating()
      const { width, height } = document.sprite
      const values = await ask(context, args, {
        title: 'command.sprite.canvasSize',
        fields: {
          width: { ...size(width), label: 'newSprite.width' },
          height: { ...size(height), label: 'newSprite.height' },
          x: { ...offset(0), label: 'form.cropLeft', hint: 'form.cropHint' },
          y: { ...offset(0), label: 'form.cropTop' },
        },
      })
      if (!values) return
      const isSame = values.width === width && values.height === height && values.x === 0 && values.y === 0
      if (isSame) return
      document.apply('command.sprite.canvasSize', (sprite) => resizeCanvas(sprite, values, context.editor.get().secondary))
      context.ui?.zoomToFit()
    },
  },
  'sprite.crop': spriteCommand(
    'command.sprite.crop',
    (sprite, { editor }) =>
      sprite.selection ? { ...resizeCanvas(sprite, sprite.selection.bounds, editor.get().secondary), selection: null } : sprite,
    hasSelection,
  ),
  'sprite.trim': spriteCommand('command.sprite.trim', (sprite, { editor }) => {
    const content = visibleContentBounds(sprite)
    const isTight = !content || (content.width === sprite.width && content.height === sprite.height)
    return isTight ? sprite : resizeCanvas(sprite, content, editor.get().secondary)
  }),
  'sprite.center': spriteCommand('command.sprite.center', (sprite) => {
    const content = visibleContentBounds(sprite)
    if (!content) return sprite
    const { width, height } = spriteBounds(sprite)
    const dx = Math.floor((width - content.width) / 2) - content.x
    const dy = Math.floor((height - content.height) / 2) - content.y
    if (dx === 0 && dy === 0) return sprite
    return mapCels(
      sprite, (_image, cel) => ({ x: cel.x + dx, y: cel.y + dy }),
      (layer) => layer.type !== 'image' || !layer.background,
    )
  }),
  'sprite.rotateRight': rotate('command.sprite.rotateRight', 1),
  'sprite.rotateLeft': rotate('command.sprite.rotateLeft', 3),
  'sprite.rotate180': rotate('command.sprite.rotate180', 2),
  'sprite.flipHorizontal': flip('command.sprite.flipHorizontal', 'horizontal'),
  'sprite.flipVertical': flip('command.sprite.flipVertical', 'vertical'),
}
