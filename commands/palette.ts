import { MAX_FRAME_DURATION, type Sprite } from '../core/sprite'
import type { Palette } from '../core/palette'
import {
  addPaletteColors, convertColorMode, cycleColors, movePaletteColor, paletteFromSprite, PALETTE_SORTS, rampPalette, removePaletteColors,
  replaceColor, replacePalette, setPaletteColor, sortPalette,
} from '../core/palette-ops'
import { dominantColor, harmonize, HARMONY_IDS } from '../core/harmony'
import { rgbToHsv } from '../core/hsv'
import { PALETTE_PRESETS, PRESET_IDS } from '../core/presets'
import type { SpriteDocument } from '../core/workspace'
import { decodePalette, encodePalette, PALETTE_EXTENSIONS, PALETTE_FORMATS } from '../io/palettes'
import type { Settings } from '../settings'
import { baseName } from './names'
import { ask, choices } from './forms'
import { hasDocument, type Command, type CommandContext, type CommandGroup } from './registry'

const opaqueColors = ({ palette, transparentIndex }: Sprite): Palette => palette.filter((_, index) => index !== transparentIndex)

/** Kurulu eklentilerin paletleri; arayüz eklentiler değişince günceller. */
let extensionPalettes: readonly { readonly id: string; readonly name: string; readonly colors: Palette }[] = []
export const setExtensionPalettes = (palettes: typeof extensionPalettes): void => void (extensionPalettes = palettes)

/** Hazır ve kullanıcının kaydettiği paletler. */
export function presetColors(id: string, { userPalettes }: Pick<Settings, 'userPalettes'>): Palette | undefined {
  if (Object.hasOwn(PALETTE_PRESETS, id)) return PALETTE_PRESETS[id as keyof typeof PALETTE_PRESETS].colors
  return userPalettes.find(({ name }) => `user:${name}` === id)?.colors ?? extensionPalettes.find((palette) => palette.id === id)?.colors
}

export const presetChoices = ({ userPalettes }: Pick<Settings, 'userPalettes'>) => [
  ...userPalettes.map(({ name }) => ({ value: `user:${name}`, text: name })),
  ...extensionPalettes.map(({ id, name }) => ({ value: id, text: name })),
  ...PRESET_IDS.map((id) => ({ value: id, text: PALETTE_PRESETS[id].name })),
]

/** Paletteki seçili renkler; seçim yoksa boş. */
function selectedColors({ sprite, paletteRange }: SpriteDocument): Palette {
  if (!paletteRange) return []
  return sprite.palette.slice(paletteRange.from, paletteRange.to + 1).filter((_, i) => paletteRange.from + i !== sprite.transparentIndex)
}

const hasSelected = (count: number) => ({ workspace: { active } }: CommandContext): boolean =>
  active !== null && selectedColors(active).length >= count

const paletteCommand = (
  label: Command<undefined>['label'],
  isEnabled: (context: CommandContext) => boolean,
  change: (sprite: Sprite, range: { from: number; to: number }) => Sprite,
): Command<undefined> => ({
  label,
  isEnabled,
  run({ workspace }) {
    const document = workspace.active!
    const range = document.paletteRange!
    document.apply(label, (sprite) => change(sprite, range))
  },
})

export const paletteCommands: CommandGroup<'palette'> = {
  'palette.add': {
    label: 'command.palette.add',
    isEnabled: hasDocument,
    run({ workspace, editor }) {
      const document = workspace.active!
      const color = editor.get().primary
      document.apply('command.palette.add', (sprite) => addPaletteColors(sprite, [color]))
      const index = document.sprite.palette.indexOf(color)
      if (index >= 0) document.selectColors(index)
    },
  },
  'palette.remove': paletteCommand('command.palette.remove', hasSelected(1), (sprite, { from, to }) =>
    removePaletteColors(sprite, Array.from({ length: to - from + 1 }, (_, i) => from + i))),
  'palette.addColors': {
    label: 'command.palette.addColors',
    isEnabled: hasDocument,
    run({ workspace }, { colors }) {
      workspace.active!.apply('command.palette.addColors', (sprite) => addPaletteColors(sprite, colors.map((color) => (color | 0xff000000) >>> 0)))
    },
  },
  'palette.set': {
    label: 'command.palette.set',
    isEnabled: hasDocument,
    run({ workspace }, { index, color }) {
      workspace.active!.apply('command.palette.set', (sprite) => setPaletteColor(sprite, index, color), { merge: `palette:${index}` })
    },
  },
  'palette.move': {
    label: 'command.palette.move',
    isEnabled: hasDocument,
    run({ workspace }, { from, target }) {
      const document = workspace.active!
      if (document.apply('command.palette.move', (sprite) => movePaletteColor(sprite, from, target))) {
        document.selectColors(target > from ? target - 1 : target)
      }
    },
  },
  'palette.sort': {
    label: 'command.palette.sort',
    isEnabled: hasDocument,
    async run(context, args) {
      const document = context.workspace.active!
      const { sprite } = document
      const values = await ask(context, args, {
        title: 'command.palette.sort',
        fields: { by: { type: 'choice', label: 'form.sortBy', value: 'hue', options: choices('paletteSort', PALETTE_SORTS) } },
        preview: ({ by }) => sortPalette(sprite, by),
      })
      if (values) document.apply('command.palette.sort', (before) => sortPalette(before, values.by))
    },
  },
  'palette.ramp': paletteCommand('command.palette.ramp', hasSelected(3), (sprite, { from, to }) => rampPalette(sprite, from, to)),
  'palette.preset': {
    label: 'command.palette.preset',
    isEnabled: hasDocument,
    async run(context, args) {
      const document = context.workspace.active!
      const settings = context.settings.get()
      const { sprite } = document
      const change = (before: Sprite, id: string): Sprite => replacePalette(before, presetColors(id, settings) ?? [])
      const values = await ask(context, args, {
        title: 'command.palette.preset',
        fields: { id: { type: 'choice', label: 'form.palette', value: settings.defaultPalette, options: presetChoices(settings) } },
        preview: ({ id }) => change(sprite, id),
      })
      if (values) document.apply('command.palette.preset', (before) => change(before, values.id))
    },
  },
  'palette.savePreset': {
    label: 'command.palette.savePreset',
    isEnabled: hasDocument,
    async run(context, args) {
      const document = context.workspace.active!
      const values = await ask(context, args, {
        title: 'command.palette.savePreset',
        confirm: 'close.save',
        fields: { name: { type: 'text', label: 'form.name', value: baseName(document, context.t) } },
      })
      const name = values?.name.trim()
      if (!name) return
      const { userPalettes } = context.settings.get()
      context.settings.set({
        userPalettes: [...userPalettes.filter((item) => item.name !== name), { name, colors: opaqueColors(document.sprite) }],
      })
      context.ui?.showNotice('notice.paletteSaved')
    },
  },
  'palette.load': {
    label: 'command.palette.load',
    isEnabled: (context) => context.files !== null && hasDocument(context),
    async run({ workspace, files }) {
      const document = workspace.active!
      const [opened] = await files!.open(PALETTE_EXTENSIONS)
      if (!opened) return
      const colors = decodePalette(opened.file.name, opened.bytes)
      document.apply('command.palette.load', (sprite) => replacePalette(sprite, colors))
    },
  },
  'palette.save': {
    label: 'command.palette.save',
    isEnabled: (context) => context.files !== null && hasDocument(context),
    async run({ workspace, files, t }) {
      const document = workspace.active!
      const name = baseName(document, t)
      const file = await files!.chooseSavePath(`${name}.gpl`, Object.values(PALETTE_FORMATS))
      if (file) await files!.write(file, encodePalette(file.name, opaqueColors(document.sprite), name))
    },
  },
  'palette.fromSprite': {
    label: 'command.palette.fromSprite',
    isEnabled: hasDocument,
    async run(context, args) {
      const document = context.workspace.active!
      document.commitFloating()
      const values = await ask(context, args, {
        title: 'command.palette.fromSprite',
        fields: { size: { type: 'number', label: 'form.colorCount', hint: 'form.colorCount.hint', value: 32, min: 1, max: 255 } },
      })
      if (values) document.apply('command.palette.fromSprite', (sprite) => replacePalette(sprite, paletteFromSprite(sprite, values.size)))
    },
  },
  'palette.cycle': {
    label: 'command.palette.cycle',
    isEnabled: hasSelected(2),
    async run(context, args) {
      const document = context.workspace.active!
      const values = await ask(context, args, {
        title: 'command.palette.cycle',
        fields: {
          direction: { type: 'choice', label: 'form.direction', hint: 'form.cycle.hint', value: 'forward', options: choices('direction', ['forward', 'reverse']) },
          duration: { type: 'number', label: 'form.duration', value: 100, min: 1, max: MAX_FRAME_DURATION },
        },
      })
      if (!values) return
      const { frameIndex } = document
      const colors = [...new Set(selectedColors(document))]
      const isChanged = document.apply('command.palette.cycle', (sprite) =>
        cycleColors(sprite, frameIndex, colors, values.direction === 'forward' ? 1 : -1, values.duration))
      if (isChanged) document.selectFrames(frameIndex, frameIndex + colors.length - 1)
    },
  },
}

export const colorCommands: Pick<CommandGroup<'sprite'>, 'sprite.colorMode' | 'sprite.replaceColor' | 'sprite.harmony'> = {
  'sprite.harmony': {
    label: 'command.sprite.harmony',
    shortcuts: ['Shift+Y'],
    isEnabled: ({ workspace: { active } }) => active !== null && active.sprite.colorMode !== 'grayscale',
    async run(context, args) {
      const document = context.workspace.active!
      document.commitFloating()
      const { sprite, layerId, frameId } = document
      const { primary } = context.editor.get()
      const { harmonyScheme } = context.settings.get()
      const change = (before: Sprite, { scope, ...options }: NonNullable<typeof args>): Sprite =>
        harmonize(before, options, scope === 'cel' ? { layerId, frameId } : undefined)
      const values = await ask(context, args, {
        title: 'command.sprite.harmony',
        fields: {
          harmony: { type: 'choice', label: 'form.harmony', value: harmonyScheme, options: choices('harmony', HARMONY_IDS) },
          base: {
            type: 'color', label: 'form.harmony.base', hint: 'form.harmony.base.hint',
            // Seçili renk griyse tonu yoktur; çizimin baskın rengi alınır.
            value: rgbToHsv(primary).s > 0.1 && rgbToHsv(primary).v > 0.1 ? primary : (dominantColor(sprite) ?? 0xff3060e0),
          },
          strength: { type: 'number', label: 'options.strength', hint: 'form.harmony.strength.hint', value: 85, min: 1, max: 100 },
          scope: { type: 'choice', label: 'form.scope', value: 'all', options: choices('form.harmony.scope', ['all', 'cel']) },
        },
        preview: (next) => change(sprite, next),
      })
      if (!values) return
      if (!args) context.settings.set({ harmonyScheme: values.harmony })
      document.apply('command.sprite.harmony', (before) => change(before, values))
    },
  },
  'sprite.colorMode': {
    label: 'command.sprite.colorMode',
    isEnabled: hasDocument,
    async run(context, args) {
      const document = context.workspace.active!
      document.commitFloating()
      const { sprite } = document
      const change = (before: Sprite, { mode, palette, size, dither }: NonNullable<typeof args>): Sprite =>
        convertColorMode(
          mode === 'indexed' && before.colorMode !== 'indexed' && palette === 'best' ? replacePalette(before, paletteFromSprite(before, size)) : before,
          mode, dither,
        )
      const toIndexed = ({ mode }: Record<string, unknown>): boolean => mode === 'indexed' && sprite.colorMode !== 'indexed'
      const values = await ask(context, args, {
        title: 'command.sprite.colorMode',
        fields: {
          mode: {
            type: 'choice', label: 'newSprite.colorMode', value: sprite.colorMode,
            options: choices('colorMode', ['rgb', 'indexed', 'grayscale']),
          },
          palette: { type: 'choice', label: 'form.palette', value: 'best', options: choices('form.palette', ['best', 'current']), isVisible: toIndexed },
          size: {
            type: 'number', label: 'form.colorCount', value: 32, min: 2, max: 255,
            isVisible: (current) => toIndexed(current) && current.palette === 'best',
          },
          dither: {
            type: 'choice', label: 'form.dither', value: 'none', isVisible: toIndexed,
            options: choices('dither', ['none', 'bayer2', 'bayer4', 'bayer8', 'diffusion']),
          },
        },
        preview: (next) => change(sprite, next),
      })
      if (values) document.apply('command.sprite.colorMode', (before) => change(before, values))
    },
  },
  'sprite.replaceColor': {
    label: 'command.sprite.replaceColor',
    shortcuts: ['Shift+R'],
    isEnabled: hasDocument,
    async run(context, args) {
      const document = context.workspace.active!
      document.commitFloating()
      const { sprite, layerId, frameId } = document
      const { primary, secondary } = context.editor.get()
      const change = (before: Sprite, { from, to, tolerance, scope }: NonNullable<typeof args>): Sprite =>
        replaceColor(before, from, to, tolerance, scope === 'all' ? undefined : (layer, frame) => layer.id === layerId && frame === frameId)
      const values = await ask(context, args, {
        title: 'command.sprite.replaceColor',
        fields: {
          from: { type: 'color', label: 'form.fromColor', value: primary },
          to: { type: 'color', label: 'form.toColor', value: secondary },
          tolerance: { type: 'number', label: 'options.tolerance', value: 0, min: 0, max: 255 },
          scope: { type: 'choice', label: 'form.scope', value: 'all', options: choices('form.scope', ['all', 'cel']) },
        },
        preview: (next) => change(sprite, next),
      })
      if (values) document.apply('command.sprite.replaceColor', (before) => change(before, values))
    },
  },
}
