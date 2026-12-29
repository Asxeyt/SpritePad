import { rgba } from '../core/color'
import { addTag, linkCels, moveCels, pasteFrames, removeTag, updateTag, type TagValues } from '../core/frames'
import { tagAt } from '../core/playback'
import {
  addFrame, celLayers, duplicateFrames, getCel, isLinked, MAX_FRAME_DURATION, moveFrames, removeCel, removeFrames, reverseFrames,
  setFrameDuration, TAG_DIRECTIONS, unlinkCel, updateCel, type FrameId, type Sprite, type Tag,
} from '../core/sprite'
import type { SpriteDocument } from '../core/workspace'
import type { MessageKey } from '../i18n'
import { ask, choices } from './forms'
import {
  hasDocument, type CelProperties, type Command, type CommandContext, type CommandGroup, type TagProperties,
} from './registry'

type Enabled = (document: SpriteDocument) => boolean

const enabledWhen = (isAvailable: Enabled) => ({ workspace: { active } }: CommandContext): boolean =>
  active !== null && isAvailable(active)

const hasFrames: Enabled = ({ sprite }) => sprite.frames.length > 1

/** Seçili karelere uygulanan komut; sonunda select ile verilen aralık seçilir. */
function frameCommand(
  label: MessageKey,
  isAvailable: Enabled,
  change: (sprite: Sprite, from: number, to: number) => Sprite,
  select: (from: number, to: number) => readonly [number, number],
  shortcuts?: string[],
): Command<undefined> {
  return {
    label,
    shortcuts,
    isEnabled: enabledWhen(isAvailable),
    run({ workspace }) {
      const document = workspace.active!
      const { from, to } = document.frameRange
      if (document.apply(label, (sprite) => change(sprite, from, to))) document.selectFrames(...select(from, to))
    },
  }
}

const goTo = (label: MessageKey, shortcut: string, target: (frame: number, last: number) => number): Command<undefined> => ({
  label,
  shortcuts: [shortcut],
  isEnabled: hasDocument,
  run({ workspace }) {
    const document = workspace.active!
    const last = document.sprite.frames.length - 1
    // Uçlardan öteki uca geçer.
    document.activate({ frame: (target(document.frameIndex, last) + last + 1) % (last + 1) })
  },
})

/** Etkin katmanın seçili karelerindeki dolu cel'ler. */
function selectedCels({ sprite, layerId, frameRange: { from, to } }: SpriteDocument): FrameId[] {
  return sprite.frames.slice(from, to + 1).map(({ id }) => id).filter((id) => getCel(sprite, layerId, id))
}

const canEditCels = (document: SpriteDocument): boolean => document.layer.type !== 'group'

/** Kilitli katmanın cel'leri değişmez. */
const isLocked = ({ drawingObstacle }: SpriteDocument, { ui }: CommandContext): boolean => {
  if (drawingObstacle !== 'notice.locked') return false
  ui?.showNotice('notice.locked')
  return true
}

function celCommand(
  label: MessageKey,
  isAvailable: Enabled,
  change: (sprite: Sprite, document: SpriteDocument) => Sprite,
  shortcuts?: string[],
): Command<undefined> {
  return {
    label,
    shortcuts,
    isEnabled: enabledWhen((document) => canEditCels(document) && isAvailable(document)),
    run(context) {
      const document = context.workspace.active!
      if (!isLocked(document, context)) document.apply(label, (sprite) => change(sprite, document))
    },
  }
}

export const TAG_COLORS = [0x5b9bff, 0x5fc36b, 0xf0a040, 0xe0607a, 0xa978e8, 0x40b8b8].map((color) =>
  rgba(color >> 16, (color >> 8) & 0xff, color & 0xff),
)

export const tagColor = ({ color, id }: Tag): number => color ?? TAG_COLORS[id % TAG_COLORS.length]

async function askTag(
  context: CommandContext,
  title: MessageKey,
  args: TagProperties | undefined,
  { name, from, to, direction, repeat, color }: TagValues & { color: number },
): Promise<TagValues | null> {
  const last = context.workspace.active!.sprite.frames.length
  const values = await ask(context, args, {
    title,
    fields: {
      name: { type: 'text', label: 'form.name', value: name },
      from: { type: 'number', label: 'form.fromFrame', value: from + 1, min: 1, max: last },
      to: { type: 'number', label: 'form.toFrame', value: to + 1, min: 1, max: last },
      direction: { type: 'choice', label: 'form.direction', value: direction, options: choices('direction', TAG_DIRECTIONS) },
      repeat: { type: 'number', label: 'form.repeat', hint: 'form.repeat.hint', value: repeat, min: 0, max: 65535 },
      color: { type: 'color', label: 'form.color', value: color },
    },
  })
  if (!values) return null
  return { ...values, from: Math.min(values.from, values.to) - 1, to: Math.max(values.from, values.to) - 1 }
}

/** Düzenlenecek etiket: verilen, yoksa etkin karenin içinde olduğu. */
const targetTag = ({ sprite, frameIndex }: SpriteDocument, id?: number): Tag | undefined =>
  id === undefined ? tagAt(sprite, frameIndex) : sprite.tags.find((tag) => tag.id === id)

export const frameCommands: CommandGroup<'frame' | 'cel' | 'tag'> = {
  'frame.duplicate': frameCommand(
    'command.frame.duplicate', () => true, (sprite, from, to) => duplicateFrames(sprite, from, to),
    (from, to) => [to + 1, to + 1 + to - from], ['Alt+N'],
  ),
  'frame.duplicateLinked': frameCommand(
    'command.frame.duplicateLinked', () => true, (sprite, from, to) => duplicateFrames(sprite, from, to, true),
    (from, to) => [to + 1, to + 1 + to - from], ['Alt+M'],
  ),
  'frame.newEmpty': frameCommand(
    'command.frame.newEmpty', () => true, (sprite, _from, to) => addFrame(sprite, sprite.frames[to].duration, to + 1).sprite,
    (_from, to) => [to + 1, to + 1], ['Alt+B'],
  ),
  'frame.delete': {
    label: 'command.frame.delete',
    shortcuts: ['Alt+C'],
    isEnabled: enabledWhen(hasFrames),
    run({ workspace, ui }) {
      const document = workspace.active!
      const { from, to } = document.frameRange
      if (to - from + 1 >= document.sprite.frames.length) return ui?.showNotice('notice.lastFrame')
      document.apply('command.frame.delete', (sprite) => removeFrames(sprite, from, to))
      document.activate({ frame: Math.max(0, from - 1) })
    },
  },
  'frame.reverse': {
    label: 'command.frame.reverse',
    isEnabled: enabledWhen(hasFrames),
    run({ workspace }) {
      const document = workspace.active!
      // Tek kare seçiliyse etiketin, yoksa bütün animasyonun yönü ters döner.
      const { from, to } = document.frameRange
      const range = from < to ? { from, to } : (tagAt(document.sprite, from) ?? { from: 0, to: document.sprite.frames.length - 1 })
      document.apply('command.frame.reverse', (sprite) => reverseFrames(sprite, range.from, range.to))
    },
  },
  'frame.moveLeft': frameCommand(
    'command.frame.moveLeft', ({ frameRange }) => frameRange.from > 0,
    (sprite, from, to) => moveFrames(sprite, from, to, from - 1), (from, to) => [from - 1, to - 1],
  ),
  'frame.moveRight': frameCommand(
    'command.frame.moveRight', ({ frameRange, sprite }) => frameRange.to < sprite.frames.length - 1,
    (sprite, from, to) => moveFrames(sprite, from, to, to + 2), (from, to) => [from + 1, to + 1],
  ),
  'frame.move': {
    label: 'command.frame.move',
    isEnabled: hasDocument,
    run({ workspace }, { target }) {
      const document = workspace.active!
      const { from, to } = document.frameRange
      if (!document.apply('command.frame.move', (sprite) => moveFrames(sprite, from, to, target))) return
      const start = target > to ? target - (to - from + 1) : target
      document.selectFrames(start, start + to - from)
    },
  },
  'frame.copy': {
    label: 'command.frame.copy',
    shortcuts: ['CmdOrCtrl+Shift+C'],
    isEnabled: hasDocument,
    run({ workspace, clipboard }) {
      const document = workspace.active!
      document.commitFloating()
      clipboard.frames = { sprite: document.sprite, ...document.frameRange }
    },
  },
  'frame.paste': {
    label: 'command.frame.paste',
    shortcuts: ['CmdOrCtrl+Shift+V'],
    isEnabled: (context) => hasDocument(context) && context.clipboard.frames !== null,
    run({ workspace, clipboard }) {
      const document = workspace.active!
      const clip = clipboard.frames!
      const at = document.frameRange.to + 1
      document.apply('command.frame.paste', (sprite) => pasteFrames(sprite, clip, at))
      document.selectFrames(at, at + clip.to - clip.from)
    },
  },
  'frame.duration': {
    label: 'command.frame.duration',
    shortcuts: ['P'],
    isEnabled: hasDocument,
    async run(context, args) {
      const document = context.workspace.active!
      const values = await ask(context, args, {
        title: 'command.frame.duration',
        fields: {
          duration: {
            type: 'number', label: 'form.duration', hint: 'form.duration.hint', value: document.sprite.frames[document.frameIndex].duration,
            min: 1, max: MAX_FRAME_DURATION,
          },
        },
      })
      if (!values) return
      const { from, to } = document.frameRange
      document.apply('command.frame.duration', (sprite) => setFrameDuration(sprite, from, to, values.duration))
    },
  },
  'frame.first': goTo('command.frame.first', 'Home', () => 0),
  'frame.previous': goTo('command.frame.previous', 'Left', (frame) => frame - 1),
  'frame.next': goTo('command.frame.next', 'Right', (frame) => frame + 1),
  'frame.last': goTo('command.frame.last', 'End', (_frame, last) => last),

  'cel.clear': celCommand(
    'command.cel.clear', (document) => selectedCels(document).length > 0,
    (sprite, document) => selectedCels(document).reduce((next, id) => removeCel(next, document.layerId, id), sprite),
  ),
  'cel.link': celCommand(
    'command.cel.link', (document) => document.frameRange.from < document.frameRange.to && selectedCels(document).length > 0,
    (sprite, { layerId, frameRange }) => linkCels(sprite, layerId, frameRange.from, frameRange.to),
  ),
  'cel.unlink': celCommand(
    'command.cel.unlink',
    (document) => selectedCels(document).some((id) => isLinked(document.sprite, document.layerId, id)),
    (sprite, document) => selectedCels(document).reduce((next, id) => unlinkCel(next, document.layerId, id), sprite),
  ),
  'cel.move': {
    label: 'command.cel.move',
    isEnabled: hasDocument,
    run(context, { layerId, frame, copy = false }) {
      const document = context.workspace.active!
      if (isLocked(document, context)) return
      const { from, to } = document.frameRange
      const source = document.layerId
      const isMoved = document.apply(copy ? 'command.cel.copy' : 'command.cel.move', (sprite) =>
        moveCels(sprite, source, from, to, layerId, frame, copy), { layerId })
      if (isMoved) document.selectFrames(frame, Math.min(frame + to - from, document.sprite.frames.length - 1))
    },
  },
  'cel.properties': {
    label: 'command.cel.properties',
    isEnabled: enabledWhen((document) => canEditCels(document) && selectedCels(document).length > 0),
    async run(context, args) {
      const document = context.workspace.active!
      if (isLocked(document, context)) return
      document.commitFloating()
      const { sprite, layerId } = document
      const frames = selectedCels(document)
      const cel = getCel(sprite, layerId, frames.includes(document.frameId) ? document.frameId : frames[0])!
      const layers = celLayers(sprite.layers).length
      const change = (before: Sprite, { opacity, zIndex }: CelProperties): Sprite =>
        frames.reduce((next, id) => updateCel(next, layerId, id, { opacity: Math.round((opacity * 255) / 100), zIndex }), before)
      const values = await ask(context, args, {
        title: 'command.cel.properties',
        fields: {
          opacity: { type: 'number', label: 'form.opacity', value: Math.round((cel.opacity * 100) / 255), min: 0, max: 100 },
          zIndex: { type: 'number', label: 'form.zIndex', hint: 'form.zIndex.hint', value: cel.zIndex, min: -layers, max: layers },
        },
        preview: (next) => change(sprite, next),
      })
      if (values) document.apply('command.cel.properties', (before) => change(before, values))
    },
  },

  'tag.new': {
    label: 'command.tag.new',
    shortcuts: ['F6'],
    isEnabled: hasDocument,
    async run(context, args) {
      const document = context.workspace.active!
      const { tags, nextId } = document.sprite
      const values = await askTag(context, 'command.tag.new', args, {
        name: context.t('tag.defaultName', { number: tags.length + 1 }),
        ...document.frameRange, direction: 'forward', repeat: 0, color: TAG_COLORS[nextId % TAG_COLORS.length],
      })
      if (values) document.apply('command.tag.new', (sprite) => addTag(sprite, values))
    },
  },
  'tag.edit': {
    label: 'command.tag.edit',
    isEnabled: enabledWhen(({ sprite }) => sprite.tags.length > 0),
    async run(context, args) {
      const document = context.workspace.active!
      const tag = targetTag(document, args?.id)
      if (!tag) return context.ui?.showNotice('notice.noTag')
      const values = await askTag(context, 'command.tag.edit', args?.values, { ...tag, color: tagColor(tag) })
      if (values) document.apply('command.tag.edit', (sprite) => updateTag(sprite, tag.id, values))
    },
  },
  'tag.delete': {
    label: 'command.tag.delete',
    isEnabled: enabledWhen(({ sprite }) => sprite.tags.length > 0),
    run({ workspace, ui }, args) {
      const document = workspace.active!
      const tag = targetTag(document, args?.id)
      if (!tag) return ui?.showNotice('notice.noTag')
      document.apply('command.tag.delete', (sprite) => removeTag(sprite, tag.id))
    },
  },
}

