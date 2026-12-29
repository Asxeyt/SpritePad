import { MAX_BRUSH_SIZE, type BrushImage } from '../core/brush'
import { alpha } from '../core/color'
import { copyPixels } from '../core/floating'
import { UserError } from '../i18n/user-error'
import { pixelToRgba } from '../core/pixel-color'
import { MAX_SPRITE_SIZE } from '../core/sprite'
import { baseName } from './names'
import { ask } from './forms'
import { activeLens } from './lens'
import { drawableDocument, hasDocument, hasSelection, type CommandContext, type CommandGroup } from './registry'

function resize({ editor }: CommandContext, change: 1 | -1): void {
  const { brush } = editor.get()
  const size = Math.min(MAX_BRUSH_SIZE, Math.max(1, brush.size + change))
  editor.set({ brush: { ...brush, size } })
}

export const brushCommands: CommandGroup<'brush' | 'symmetry'> = {
  'brush.increase': {
    label: 'command.brush.increase',
    shortcuts: ['Plus', '='],
    run: (context) => resize(context, 1),
  },
  'brush.decrease': {
    label: 'command.brush.decrease',
    shortcuts: ['-'],
    run: (context) => resize(context, -1),
  },
  'brush.togglePixelPerfect': {
    label: 'command.brush.togglePixelPerfect',
    run: ({ editor }) => editor.set({ pixelPerfect: !editor.get().pixelPerfect }),
  },
  'brush.fromSelection': {
    label: 'command.brush.fromSelection',
    shortcuts: ['CmdOrCtrl+B'],
    isEnabled: hasSelection,
    run(context) {
      const document = drawableDocument(context)
      if (!document) return
      document.commitFloating()
      const lens = activeLens(context, document)
      const { sprite, layerId, frameId } = lens?.target ?? document.target
      if (!sprite.selection) return
      const { width, height } = sprite.selection.bounds
      if (width > MAX_BRUSH_SIZE || height > MAX_BRUSH_SIZE) throw new UserError('error.brushTooLarge', { max: MAX_BRUSH_SIZE })
      const { pixels } = copyPixels(sprite, layerId, frameId, sprite.selection)
      const toRgba = pixelToRgba(sprite)
      const image: BrushImage = {
        width, height,
        pixels: Array.from({ length: width * height }, (_, i) => toRgba(pixels.getPixel(i % width, Math.floor(i / width)))),
      }
      if (image.pixels.every((color) => alpha(color) === 0)) return context.ui?.showNotice('notice.emptyBrush')
      const brush = { ...context.editor.get().brush, shape: 'custom' } as const
      if (lens?.mode === 'tiles') document.tileBrush = image
      context.editor.set({ brush, tool: 'pencil', ...(lens?.mode !== 'tiles' && { customBrush: image }) })
      document.apply('command.select.none', (before) => ({ ...before, selection: null }))
    },
  },
  'brush.save': {
    label: 'command.brush.save',
    isEnabled: ({ editor }) => editor.get().customBrush !== null,
    async run(context, args) {
      const image = context.editor.get().customBrush!
      const document = context.workspace.active
      const values = await ask(context, args, {
        title: 'command.brush.save',
        confirm: 'close.save',
        fields: { name: { type: 'text', label: 'form.name', value: document ? baseName(document, context.t) : '' } },
      })
      const name = values?.name.trim()
      if (!name) return
      const { userBrushes } = context.settings.get()
      context.settings.set({ userBrushes: [...userBrushes.filter((item) => item.name !== name), { name, ...image }] })
    },
  },
  'symmetry.toggleX': {
    label: 'command.symmetry.toggleX',
    run: ({ editor }) => editor.set({ symmetryX: !editor.get().symmetryX }),
  },
  'symmetry.toggleY': {
    label: 'command.symmetry.toggleY',
    run: ({ editor }) => editor.set({ symmetryY: !editor.get().symmetryY }),
  },
  'symmetry.center': {
    label: 'command.symmetry.center',
    isEnabled: hasDocument,
    async run(context, args) {
      const document = context.workspace.active!
      const { width, height } = document.sprite
      const current = document.symmetryCenter ?? { x: width / 2, y: height / 2 }
      // Yarım pikseller de seçilebilsin diye değerler iki katıyla sorulur: eksen bir pikselin ortasından geçebilir.
      const half = (value: number) => ({ type: 'number', value: value * 2, min: 0, max: MAX_SPRITE_SIZE * 2 }) as const
      const values = await ask(context, args, {
        title: 'command.symmetry.center',
        fields: {
          x: { ...half(current.x), label: 'form.symmetryX', hint: 'form.symmetry.hint' },
          y: { ...half(current.y), label: 'form.symmetryY' },
        },
      })
      if (!values) return
      const isCenter = values.x === width && values.y === height
      document.symmetryCenter = isCenter ? null : { x: values.x / 2, y: values.y / 2 }
    },
  },
}
