import { intersect, type Rect } from '../core/geometry'
import { addSlice, removeSlices, sliceAt, updateSlice, updateSliceKey } from '../core/slices'
import { MAX_SPRITE_SIZE, spriteBounds, type Slice, type Sprite } from '../core/sprite'
import type { SpriteDocument } from '../core/workspace'
import { FORMATS } from '../io/formats'
import { buildSheet, DEFAULT_SHEET } from '../io/sheet'
import { confirmBeside, frameChoice, frameChoices, pictureSprite } from './export'
import { baseName } from './names'
import { ask } from './forms'
import { TAG_COLORS } from './frames'
import { hasDocument, type CommandContext, type CommandGroup, type SliceProperties } from './registry'

const hasSlice = ({ workspace }: CommandContext): boolean => workspace.active?.slice != null
const hasSlices = ({ workspace }: CommandContext): boolean => (workspace.active?.sprite.slices.length ?? 0) > 0

export const nextSliceName = ({ t }: Pick<CommandContext, 't'>, { slices }: Sprite): string => {
  for (let number = slices.length + 1; ; number++) {
    const name = t('slice.defaultName', { number })
    if (!slices.some((slice) => slice.name === name)) return name
  }
}

export const sliceColor = ({ id, color }: Slice): number => color ?? TAG_COLORS[id % TAG_COLORS.length]

const position = (value: number) => ({ type: 'number', value, min: -MAX_SPRITE_SIZE, max: MAX_SPRITE_SIZE }) as const
const length = (value: number) => ({ type: 'number', value, min: 0, max: MAX_SPRITE_SIZE }) as const

/** Yeni slice'ı ekler ve seçer. */
function create(document: SpriteDocument, name: string, bounds: Rect): void {
  const id = document.sprite.nextId
  document.apply('command.slice.new', (sprite) => addSlice(sprite, name, bounds))
  document.sliceId = id
}

function changeSlice(sprite: Sprite, id: number, frame: number, values: SliceProperties): Sprite {
  const { name, x, y, width, height, hasCenter, left, top, right, bottom, hasPivot, pivotX, pivotY, color, note, fromFrame } = values
  const bounds = { x, y, width, height }
  const [w, h] = [Math.max(1, width - left - right), Math.max(1, height - top - bottom)]
  const named = updateSlice(sprite, id, { name, color, note })
  return updateSliceKey(named, id, frame, {
    bounds,
    center: hasCenter ? { x: Math.min(left, width - 1), y: Math.min(top, height - 1), width: w, height: h } : undefined,
    pivot: hasPivot ? { x: pivotX, y: pivotY } : undefined,
  }, fromFrame)
}

export const sliceCommands: CommandGroup<'slice'> = {
  'slice.new': {
    label: 'command.slice.new',
    isEnabled: hasDocument,
    run(context, args) {
      const document = context.workspace.active!
      const { sprite } = document
      // Seçim varsa slice onun yerini alır.
      const bounds = args?.bounds ?? intersect(sprite.selection?.bounds ?? spriteBounds(sprite), spriteBounds(sprite))
      create(document, args?.name ?? nextSliceName(context, sprite), bounds)
      context.editor.set({ tool: 'slice' })
    },
  },
  'slice.grid': {
    label: 'command.slice.grid',
    isEnabled: hasDocument,
    async run(context, args) {
      const document = context.workspace.active!
      document.commitFloating()
      const { sprite } = document
      const { gridWidth, gridHeight } = context.settings.get()
      const area = sprite.selection?.bounds ?? spriteBounds(sprite)
      const values = await ask(context, args, {
        title: 'command.slice.grid',
        fields: {
          width: { type: 'number', label: 'newSprite.width', value: Math.min(gridWidth, area.width), min: 1, max: area.width },
          height: { type: 'number', label: 'newSprite.height', value: Math.min(gridHeight, area.height), min: 1, max: area.height },
          skipEmpty: { type: 'checkbox', label: 'slice.skipEmpty', value: true },
        },
      })
      if (!values) return
      const { width, height, skipEmpty } = values
      document.apply('command.slice.grid', (before) => {
        let next = before
        for (let y = area.y; y + height <= area.y + area.height; y += height) {
          for (let x = area.x; x + width <= area.x + area.width; x += width) {
            const bounds = { x, y, width, height }
            const added = addSlice(next, nextSliceName(context, next), bounds)
            const isEmpty = skipEmpty && !buildSheet(
              [{ sprite: { ...added, slices: added.slices.slice(-1) }, name: '' }], { ...DEFAULT_SHEET, split: 'slices', skipEmpty: true }, '{frame}',
            )
            if (!isEmpty) next = added
          }
        }
        return next
      })
      context.editor.set({ tool: 'slice' })
    },
  },
  'slice.properties': {
    label: 'command.slice.properties',
    isEnabled: hasSlice,
    async run(context, args) {
      const document = context.workspace.active!
      const slice = document.slice!
      const { frameIndex, sprite } = document
      const { bounds, center, pivot } = sliceAt(slice, frameIndex) ?? slice.keys[0]
      const isCentered = ({ hasCenter }: { hasCenter?: unknown }): boolean => hasCenter === true
      const isPivoted = ({ hasPivot }: { hasPivot?: unknown }): boolean => hasPivot === true
      // Yeni açılan 9 parçada kenarlar üçte birer başlar.
      const [thirdX, thirdY] = [Math.floor(bounds.width / 3), Math.floor(bounds.height / 3)]
      const values = await ask(context, args, {
        title: 'command.slice.properties',
        fields: {
          name: { type: 'text', label: 'form.name', value: slice.name },
          x: { ...position(bounds.x), label: 'form.x' },
          y: { ...position(bounds.y), label: 'form.y' },
          width: { ...length(bounds.width), label: 'newSprite.width', min: 1 },
          height: { ...length(bounds.height), label: 'newSprite.height', min: 1 },
          hasCenter: { type: 'checkbox', label: 'slice.center', hint: 'slice.center.hint', value: center !== undefined },
          left: { ...length(center?.x ?? thirdX), label: 'form.left', isVisible: isCentered },
          top: { ...length(center?.y ?? thirdY), label: 'form.top', isVisible: isCentered },
          right: { ...length(center ? bounds.width - center.x - center.width : thirdX), label: 'form.right', isVisible: isCentered },
          bottom: { ...length(center ? bounds.height - center.y - center.height : thirdY), label: 'form.bottom', isVisible: isCentered },
          hasPivot: { type: 'checkbox', label: 'slice.pivot', hint: 'slice.pivot.hint', value: pivot !== undefined },
          pivotX: { ...position(pivot?.x ?? Math.floor(bounds.width / 2)), label: 'slice.pivotX', isVisible: isPivoted },
          pivotY: { ...position(pivot?.y ?? bounds.height), label: 'slice.pivotY', isVisible: isPivoted },
          color: { type: 'color', label: 'settings.color', value: sliceColor(slice) },
          note: { type: 'text', label: 'slice.note', hint: 'slice.note.hint', value: slice.note ?? '' },
          fromFrame: { type: 'checkbox', label: 'slice.fromFrame', hint: 'slice.fromFrame.hint', value: false, isVisible: () => sprite.frames.length > 1 && frameIndex > 0 },
        },
        preview: (next) => changeSlice(sprite, slice.id, frameIndex, next),
      })
      if (values) document.apply('command.slice.properties', (before) => changeSlice(before, slice.id, frameIndex, values))
    },
  },
  'slice.delete': {
    label: 'command.slice.delete',
    isEnabled: hasSlice,
    run({ workspace }) {
      const document = workspace.active!
      const { id } = document.slice!
      document.apply('command.slice.delete', (sprite) => removeSlices(sprite, [id]))
    },
  },
  'slice.deleteAll': {
    label: 'command.slice.deleteAll',
    isEnabled: hasSlices,
    run({ workspace }) {
      workspace.active!.apply('command.slice.deleteAll', (sprite) => ({ ...sprite, slices: [] }))
    },
  },
  'slice.export': {
    label: 'command.slice.export',
    isEnabled: (context) => context.files !== null && hasSlices(context),
    async run(context, args) {
      const { workspace, files, t } = context
      const document = workspace.active!
      document.commitFloating()
      const { slice, sprite } = document
      const isAnimated = sprite.frames.length > 1
      const values = await ask(context, args, {
        title: 'command.slice.export',
        confirm: 'export.confirm',
        fields: {
          onlySelected: { type: 'checkbox', label: 'slice.onlySelected', value: false, isVisible: () => slice !== null },
          frames: {
            type: 'choice', label: 'export.frames', value: 'current',
            options: [{ value: 'current', label: 'export.frames.current' }, ...frameChoices(document)], isVisible: () => isAnimated,
          },
          trim: { type: 'checkbox', label: 'sheet.trim', value: false },
          scale: { type: 'number', label: 'export.scale', value: 1, min: 1, max: 32 },
        },
      })
      if (!values) return
      const { frameIndex } = document
      const range = values.frames === 'current' ? { from: frameIndex, to: frameIndex } : frameChoice(document, values.frames)
      const isSingle = !isAnimated || (range.from !== undefined && range.from === range.to)
      const slices = values.onlySelected && slice ? [slice] : sprite.slices
      const file = await files!.chooseSavePath(`${baseName(document, t)}.png`, [FORMATS.png])
      if (!file) return
      const stem = file.name.replace(/\.[^.]+$/, '')
      const pieces = slices.flatMap((item) => {
        const sheet = buildSheet(
          [{ sprite: { ...sprite, slices: [item] }, name: stem, ...range }],
          { ...DEFAULT_SHEET, layout: 'horizontal', split: 'slices', merge: false, trim: values.trim, scale: values.scale },
          isSingle ? '{name}-{slice}' : '{name}-{slice}-{frame}',
        )
        return sheet ? sheet.frames.map(({ name, frame }) => ({ name, frame, picture: sheet.picture })) : []
      })
      const used = new Set<string>()
      const named = pieces.map((piece) => {
        // Dosya adında bulunamayacak karakterler tireye döner.
        const base = piece.name.replace(/[\\/:*?"<>|]/g, '-')
        let name = `${base}.png`
        for (let i = 2; used.has(name.toLowerCase()); i++) name = `${base}-${i}.png`
        used.add(name.toLowerCase())
        return { ...piece, name }
      })
      if (!(await confirmBeside(context, file, named.map(({ name }) => name)))) return
      for (const { name, frame, picture } of named) {
        const colors = Uint32Array.from({ length: frame.width * frame.height }, (_, i) =>
          picture.colors[(frame.y + Math.floor(i / frame.width)) * picture.width + frame.x + (i % frame.width)])
        const image = pictureSprite({ ...picture, width: frame.width, height: frame.height, colors })
        await files!.writeBeside(file, name, FORMATS.png.encode(image, image.frames[0].id))
      }
      context.ui?.showNotice('notice.exported')
    },
  },
}
