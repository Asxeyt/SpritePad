import { version } from '../../package.json'
import { CommandRunner, type CommandContext, type CommandId, type CommandTable } from '../commands/registry'
import { openFiles, saveDocument, closeDocument } from '../commands/files'
import { ANIMATED_KINDS, STILL_KINDS } from '../commands/export'
import { documentName } from '../commands/names'
import type { Field } from '../commands/forms'
import { BLEND_MODES, type BlendMode } from '../core/blend'
import { Mask } from '../core/mask'
import { addTag, removeTag, updateTag } from '../core/frames'
import { parseHex } from '../core/hsv'
import type { ColorMode } from '../core/image'
import { replacePalette } from '../core/palette-ops'
import { pixelEncoder, pixelToRgba } from '../core/pixel-color'
import { celPixelReader, celBounds, colorAt } from '../core/render'
import { addSlice, removeSlices, sliceAt, updateSlice, updateSliceKey } from '../core/slices'
import {
  addFrame, celLayers, DEFAULT_FRAME_DURATION, drawOnCel, emptyPixel, findLayer, getCel, insertLayer, layerPath, MAX_FRAME_DURATION, newImageLayer,
  removeCel, removeFrames, removeLayer, setFrameDuration, spriteBounds, TAG_DIRECTIONS, updateLayer, type Layer, type LayerId, type Sprite, type TagDirection,
} from '../core/sprite'
import type { SpriteDocument } from '../core/workspace'
import { UserError } from '../i18n/user-error'
import { FORMATS, formatOf } from '../io/formats'

export interface ScriptOptions {
  /** Hata iletilerinde ve geri alma listesinde görünen ad */
  readonly name: string
  readonly code: string
  /** require ile bulunabilecek dosyalar: ad (uzantısız) → kod */
  readonly modules?: Readonly<Record<string, string>>
  readonly params?: Readonly<Record<string, string>>
  /** print'in yazdıkları */
  print(line: string): void
}

/** Lua'dan gelen, türü bilinmeyen değer. */
type Value = unknown
type Table = Record<string, Value>

const MODES: readonly ColorMode[] = ['rgb', 'grayscale', 'indexed']
/** Betikten çağrılınca anlamı olmayan veya betiği kendi içinde başlatacak komutlar. */
const isAllowed = (id: string): boolean => !/^(script|extension)\.|^file\.batch$/.test(id)

/** Betiğin süre sınırı. */
export interface Clock {
  isExpired(): boolean
  /** work bitene kadar süre işlemez. */
  pause<T>(work: Promise<T>): Promise<T>
}

/** Hızlı okuyup yazmak için bir cel'in pikselleri; değişiklikler flush ile sprite'a geçer. */
interface Draft {
  readonly document: SpriteDocument
  readonly layerId: LayerId
  readonly frameId: number
  readonly width: number
  readonly height: number
  readonly before: Uint32Array
  readonly pixels: Uint32Array
  readonly toRgba: (pixel: number) => number
  readonly toPixel: (color: number) => number
  isChanged: boolean
}

/** prelude.lua'nın çağırdığı işlevler. Beklenen hatalar { error } olarak döner, Lua'da kullanıcının satırıyla gösterilir. */
export function createHost(table: CommandTable, context: CommandContext, options: ScriptOptions, clock: Clock) {
  const { workspace, t, editor } = context
  const runner = new CommandRunner(table, context)
  const label = options.name
  const drafts = new Map<string, Draft>()
  let last: { key: string; draft: Draft } | null = null

  const documentOf = (id: Value): SpriteDocument => {
    const document = workspace.documents.find((item) => item.id === id)
    if (!document) throw new UserError('script.error.closed')
    return document
  }
  const layerOf = ({ sprite }: SpriteDocument, id: Value): Layer => {
    const layer = findLayer(sprite.layers, id as LayerId)
    if (!layer) throw new UserError('script.error.removed')
    return layer
  }
  const indexOfFrame = ({ sprite }: SpriteDocument, id: Value): number => {
    const index = sprite.frames.findIndex((frame) => frame.id === id)
    if (index < 0) throw new UserError('script.error.removed')
    return index
  }
  const found = <T>(item: T | undefined): T => {
    if (item === undefined) throw new UserError('script.error.removed')
    return item
  }

  function flush(): void {
    const changed = [...drafts.values()].filter((draft) => draft.isChanged)
    drafts.clear()
    last = null
    for (const { document, layerId, frameId, width, height, before, pixels } of changed) {
      document.apply(label, (sprite) =>
        drawOnCel(sprite, layerId, frameId, (image) => {
          for (let y = 0, i = 0; y < height; y++) {
            for (let x = 0; x < width; x++, i++) if (pixels[i] !== before[i]) image.setPixel(x, y, pixels[i])
          }
        }),
      )
    }
  }

  const apply = (document: SpriteDocument, change: (sprite: Sprite) => Sprite, go?: { layerId?: LayerId; frame?: number }): void => {
    flush()
    document.apply(label, change, go)
  }

  function draftOf(documentId: Value, layerId: Value, frameId: Value): Draft {
    const key = `${documentId}/${layerId}/${frameId}`
    if (last?.key === key) return last.draft
    const document = documentOf(documentId)
    const { sprite } = document
    const layer = layerOf(document, layerId)
    if (layer.type === 'group') throw new UserError('notice.group')
    const cel = getCel(sprite, layer.id, frameId as number)
    // Bağlı cel'ler aynı görüntüyü paylaşır; hangi kareden bakılırsa bakılsın aynı taslak kullanılır.
    const shared = cel ? `${documentId}/${layerId}/i${cel.imageId}` : key
    let draft = drafts.get(shared)
    if (!draft) {
      const { width, height } = sprite
      const pixels = new Uint32Array(width * height).fill(emptyPixel(sprite))
      if (cel) {
        const read = celPixelReader(sprite, layer, cel)
        const area = celBounds(sprite, layer, cel)
        for (let y = Math.max(0, area.y); y < Math.min(height, area.y + area.height); y++) {
          for (let x = Math.max(0, area.x); x < Math.min(width, area.x + area.width); x++) pixels[y * width + x] = read(x - cel.x, y - cel.y)
        }
      }
      draft = {
        document, layerId: layer.id, frameId: frameId as number, width, height, before: pixels.slice(), pixels,
        toRgba: pixelToRgba(sprite), toPixel: pixelEncoder(sprite), isChanged: false,
      }
      drafts.set(shared, draft)
    }
    last = { key, draft }
    return draft
  }

  const text = (value: Value, field: string): string => {
    if (typeof value !== 'string') throw new UserError('error.badValue', { field, value: String(value) })
    return value
  }
  const flag = (value: Value, field: string): boolean => {
    if (typeof value !== 'boolean') throw new UserError('error.badValue', { field, value: String(value) })
    return value
  }
  const integer = (value: Value, field: string, min: number, max: number): number => {
    if (!Number.isInteger(value) || (value as number) < min || (value as number) > max) {
      throw new UserError('error.badValue', { field, value: String(value) })
    }
    return value as number
  }
  const oneOf = <T extends string>(value: Value, field: string, values: readonly T[]): T => {
    if (!values.includes(value as T)) throw new UserError('error.badValue', { field, value: `${String(value)} (${values.join(', ')})` })
    return value as T
  }
  const color = (value: Value): number => {
    const parsed = typeof value === 'string' ? parseHex(value) : value
    if (typeof parsed !== 'number' || !Number.isInteger(parsed)) throw new UserError('script.error.color')
    return parsed >>> 0
  }
  /** Kare sırası; Lua'da 1'den başlar. */
  const frameNumber = (value: Value, field: string, sprite: Sprite): number => integer(value, field, 1, sprite.frames.length) - 1

  type Property<Item> = { get(item: Item, document: SpriteDocument): Value; set?(item: Item, value: Value, document: SpriteDocument): void }
  const kinds: Record<string, { find(document: SpriteDocument, id: Value): never; properties: Record<string, Property<never>> }> = {}
  const kind = <Item>(name: string, find: (document: SpriteDocument, id: Value) => Item, properties: Record<string, Property<Item>>): void => {
    kinds[name] = { find, properties } as never
  }

  kind('sprite', (document) => document, {
    name: { get: (document) => documentName(document, t) },
    path: { get: ({ file }) => file?.path },
    width: { get: ({ sprite }) => sprite.width },
    height: { get: ({ sprite }) => sprite.height },
    mode: { get: ({ sprite }) => sprite.colorMode },
    isModified: { get: ({ isModified }) => isModified },
    layer: { get: ({ layerId }) => layerId, set: (document, id) => document.activate({ layerId: layerOf(document, id).id }) },
    frame: {
      get: ({ frameId }) => frameId,
      set: (document, id) => document.activate({ frame: indexOfFrame(document, id) }),
    },
    layers: { get: ({ sprite }) => sprite.layers.map(({ id }) => id) },
    frames: { get: ({ sprite }) => sprite.frames.map(({ id }) => id) },
    tags: { get: ({ sprite }) => sprite.tags.map(({ id }) => id) },
    slices: { get: ({ sprite }) => sprite.slices.map(({ id }) => id) },
    palette: {
      get: ({ sprite }) => sprite.palette.filter((_, index) => index !== sprite.transparentIndex),
      set: (document, colors) => {
        if (!Array.isArray(colors)) throw new UserError('error.badValue', { field: 'palette', value: String(colors) })
        apply(document, (sprite) => replacePalette(sprite, colors.map(color)))
      },
    },
  })

  const patchLayer = (id: LayerId, document: SpriteDocument, patch: Parameters<typeof updateLayer>[2]): void =>
    apply(document, (sprite) => updateLayer(sprite, id, patch))
  kind('layer', layerOf, {
    name: { get: ({ name }) => name, set: ({ id }, value, document) => patchLayer(id, document, { name: text(value, 'name') }) },
    kind: {
      get: (layer) => (layer.type === 'image' ? (layer.background ? 'background' : layer.reference ? 'reference' : 'image') : layer.type),
    },
    isVisible: { get: ({ visible }) => visible, set: ({ id }, value, document) => patchLayer(id, document, { visible: flag(value, 'isVisible') }) },
    isLocked: { get: ({ locked }) => locked, set: ({ id }, value, document) => patchLayer(id, document, { locked: flag(value, 'isLocked') }) },
    opacity: {
      get: ({ opacity }) => Math.round((opacity * 100) / 255),
      set: ({ id }, value, document) => patchLayer(id, document, { opacity: Math.round((integer(value, 'opacity', 0, 100) * 255) / 100) }),
    },
    blend: {
      get: ({ blendMode }) => blendMode,
      set: ({ id }, value, document) => patchLayer(id, document, { blendMode: oneOf<BlendMode>(value, 'blend', BLEND_MODES) }),
    },
    layers: { get: (layer) => (layer.type === 'group' ? layer.children.map(({ id }) => id) : []) },
    parent: { get: ({ id }, { sprite }) => layerPath(sprite.layers, id).at(-2)?.id },
  })

  kind('frame', (document, id) => indexOfFrame(document, id), {
    number: { get: (index) => index + 1 },
    duration: {
      get: (index, { sprite }) => sprite.frames[index].duration,
      set: (index, value, document) => {
        const duration = integer(value, 'duration', 1, MAX_FRAME_DURATION)
        apply(document, (sprite) => setFrameDuration(sprite, index, index, duration))
      },
    },
  })

  const tagRange = (sprite: Sprite, from: Value, to: Value): { from: number; to: number } => {
    const range = { from: frameNumber(from, 'from', sprite), to: frameNumber(to, 'to', sprite) }
    if (range.from > range.to) throw new UserError('error.badValue', { field: 'from', value: String(from) })
    return range
  }
  kind('tag', ({ sprite }, id) => found(sprite.tags.find((tag) => tag.id === id)), {
    name: { get: ({ name }) => name, set: ({ id }, value, document) => apply(document, (sprite) => updateTag(sprite, id, { name: text(value, 'name') })) },
    from: { get: ({ from }) => from + 1, set: ({ id, to }, value, document) => apply(document, (sprite) => updateTag(sprite, id, tagRange(sprite, value, to + 1))) },
    to: { get: ({ to }) => to + 1, set: ({ id, from }, value, document) => apply(document, (sprite) => updateTag(sprite, id, tagRange(sprite, from + 1, value))) },
    direction: {
      get: ({ direction }) => direction,
      set: ({ id }, value, document) => apply(document, (sprite) => updateTag(sprite, id, { direction: oneOf<TagDirection>(value, 'direction', TAG_DIRECTIONS) })),
    },
  })

  const boundsProperty = (key: 'x' | 'y' | 'width' | 'height'): Property<Sprite['slices'][number]> => ({
    get: (slice, { frameIndex }) => sliceAt(slice, frameIndex)?.bounds[key],
    set: (slice, value, document) => {
      const size = integer(value, key, key === 'width' || key === 'height' ? 1 : -4096, 4096)
      const bounds = { ...(sliceAt(slice, document.frameIndex) ?? slice.keys[0]).bounds, [key]: size }
      apply(document, (sprite) => updateSliceKey(sprite, slice.id, document.frameIndex, { bounds }))
    },
  })
  kind('slice', ({ sprite }, id) => found(sprite.slices.find((slice) => slice.id === id)), {
    name: { get: ({ name }) => name, set: ({ id }, value, document) => apply(document, (sprite) => updateSlice(sprite, id, { name: text(value, 'name') })) },
    note: { get: ({ note }) => note, set: ({ id }, value, document) => apply(document, (sprite) => updateSlice(sprite, id, { note: text(value, 'note') })) },
    x: boundsProperty('x'), y: boundsProperty('y'), width: boundsProperty('width'), height: boundsProperty('height'),
  })

  const appProperties: Record<string, { get(): Value; set?(value: Value): void }> = {
    version: { get: () => version },
    language: { get: () => (t('script.language')) },
    color: { get: () => editor.get().primary, set: (value) => editor.set({ primary: color(value) }) },
    background: { get: () => editor.get().secondary, set: (value) => editor.set({ secondary: color(value) }) },
  }
  const property = <T>(properties: Record<string, T>, owner: string, key: Value): T => {
    if (!Object.hasOwn(properties, key as string)) {
      throw new UserError('script.error.property', { owner, key: String(key), known: Object.keys(properties).join(', ') })
    }
    return properties[key as string]
  }

  const add: Record<string, (document: SpriteDocument, ...args: Value[]) => number> = {
    layer(document, name) {
      flush()
      const { nextId, layers } = document.sprite
      const title = name === undefined ? t('layer.defaultName', { number: celLayers(layers).length + 1 }) : text(name, 'name')
      apply(document, (sprite) => insertLayer({ ...sprite, nextId: nextId + 1 }, newImageLayer(nextId, title), document.layerId), { layerId: nextId })
      return nextId
    },
    frame(document, duration) {
      const at = document.sprite.frames.length
      const time = duration === undefined ? DEFAULT_FRAME_DURATION : integer(duration, 'duration', 1, MAX_FRAME_DURATION)
      apply(document, (sprite) => addFrame(sprite, time).sprite, { frame: at })
      return document.sprite.frames[at].id
    },
    tag(document, values) {
      const { name, from, to, direction = 'forward' } = (values ?? {}) as Table
      const tag = { name: text(name, 'name'), direction: oneOf<TagDirection>(direction, 'direction', TAG_DIRECTIONS), repeat: 0, ...tagRange(document.sprite, from, to) }
      apply(document, (sprite) => addTag(sprite, tag))
      return document.sprite.tags.at(-1)!.id
    },
    slice(document, values) {
      const { name, x, y, width, height } = (values ?? {}) as Table
      const bounds = {
        x: integer(x, 'x', -4096, 4096), y: integer(y, 'y', -4096, 4096),
        width: integer(width, 'width', 1, 4096), height: integer(height, 'height', 1, 4096),
      }
      apply(document, (sprite) => addSlice(sprite, text(name, 'name'), bounds))
      return document.sprite.slices.at(-1)!.id
    },
  }

  const remove: Record<string, (document: SpriteDocument, id: Value) => void> = {
    layer(document, id) {
      flush()
      const layer = layerOf(document, id)
      if (celLayers(document.sprite.layers).length === celLayers([layer]).length) throw new UserError('script.error.lastOne')
      apply(document, (sprite) => removeLayer(sprite, layer.id))
    },
    frame(document, id) {
      const index = indexOfFrame(document, id)
      if (document.sprite.frames.length === 1) throw new UserError('script.error.lastOne')
      apply(document, (sprite) => removeFrames(sprite, index))
    },
    tag: (document, id) => apply(document, (sprite) => removeTag(sprite, id as number)),
    slice: (document, id) => apply(document, (sprite) => removeSlices(sprite, [id as number])),
  }

  /** Verilen dosya adını kaydetme penceresinde önerir; komut satırında doğrudan kullanır. */
  const savingTo = (path: string): CommandContext => ({
    ...context,
    files: context.files && { ...context.files, chooseSavePath: (_name, formats) => context.files!.chooseSavePath(path, formats) },
  })

  const actions = {
    async new(width: Value, height: Value, mode: Value) {
      await runner.run('file.new', {
        width: integer(width, 'width', 1, 4096), height: integer(height, 'height', 1, 4096), colorMode: oneOf(mode, 'mode', MODES),
      })
      return workspace.active!.id
    },
    async open(path: Value) {
      const { files } = context
      const before = workspace.active
      if (path !== undefined && files?.openPath) await openFiles(context, [await files.openPath(text(path, 'path'))])
      else await openFiles(context)
      return workspace.active === before ? undefined : workspace.active?.id
    },
    async save(id: Value, path: Value, given: Table) {
      const document = documentOf(id)
      if (path === undefined) return saveDocument(context, document)
      const name = text(path, 'path')
      const format = formatOf(name)
      if (format === FORMATS.aseprite) {
        const file = await context.files?.chooseSavePath(name, [FORMATS.aseprite])
        if (!file) return false
        const { sprite } = document
        await context.files!.write(file, FORMATS.aseprite.encode(sprite))
        document.markSaved(file, sprite)
        return true
      }
      const still = STILL_KINDS.find((item) => FORMATS[item] === format)
      const animated = ANIMATED_KINDS.find((item) => item !== 'sequence' && FORMATS[item] === format)
      if (!still && !animated) throw new UserError('script.error.format', { name })
      workspace.activate(document.id)
      const { allFrames, ...values } = given
      const exportKind = still ? (allFrames === true ? 'sequence' : still) : animated!
      await table['file.export'].run(savingTo(name), { ...values, kind: exportKind } as never)
      return true
    },
    async saveSheet(id: Value, path: Value, given: Table) {
      workspace.activate(documentOf(id).id)
      await table['sheet.export'].run(savingTo(text(path, 'path')), given as never)
      return true
    },
    close: (id: Value) => closeDocument(context, documentOf(id)),
    async command(name: string, args: Value) {
      if (!Object.hasOwn(table, name) || !isAllowed(name)) throw new UserError('script.error.command', { name })
      const values = args === undefined || (Array.isArray(args) && args.length === 0) ? undefined : args
      return runner.run(name as CommandId, ...([values] as unknown as [undefined]))
    },
    alert: (message: string) => context.ui?.alert(message),
    confirm: async (message: string) => (await context.ui?.confirm(message)) ?? true,
    async ask(title: Value, button: Value, list: Value) {
      const fields: Record<string, Field> = {}
      for (const item of Array.isArray(list) ? (list as Table[]) : []) fields[text(item.id, 'id')] = fieldOf(item)
      const form = { title: { text: title === undefined ? options.name : String(title) }, fields, ...(button === undefined ? {} : { confirm: { text: String(button) } }) }
      return (await context.ui?.askForm(form)) ?? undefined
    },
  }

  function fieldOf(item: Table): Field {
    const id = item.id as string
    const common = { label: { text: String(item.label ?? id) }, ...(item.hint === undefined ? {} : { hint: { text: String(item.hint) } }) }
    switch (item.type ?? typeof item.value) {
      case 'number': {
        const [min, max] = [Number(item.min ?? -99999), Number(item.max ?? 99999)]
        return { ...common, type: 'number', value: integer(item.value ?? Math.max(min, 0), id, min, max), min, max }
      }
      case 'boolean':
      case 'checkbox':
        return { ...common, type: 'checkbox', value: item.value === true }
      case 'color':
        return { ...common, type: 'color', value: color(item.value ?? editor.get().primary) }
      case 'choice': {
        const values = Array.isArray(item.options) ? item.options.map(String) : []
        if (values.length === 0) throw new UserError('error.badValue', { field: `${id}.options`, value: String(item.options) })
        return { ...common, type: 'choice', value: oneOf(String(item.value ?? values[0]), id, values), options: values.map((value) => ({ value, text: value })) }
      }
      case 'string':
      case 'text':
      case 'undefined':
        return { ...common, type: 'text', value: String(item.value ?? '') }
      default:
        throw new UserError('error.badValue', { field: `${id}.type`, value: String(item.type) })
    }
  }

  const problem = (error: unknown): { error: string } => ({
    error: error instanceof UserError ? t(error.key, error.params) : error instanceof Error ? error.message : String(error),
  })
  // wasmoon nil'i null olarak verir ama null döndürülmesini kaldıramaz; burada hep undefined kullanılır.
  const defined = <Args extends Value[]>(args: Args): Args => args.map((value) => value ?? undefined) as Args
  const guarded = <Args extends Value[]>(work: (...args: Args) => Value) => (...args: Args): Value => {
    try {
      return work(...defined(args)) ?? undefined
    } catch (error) {
      return problem(error)
    }
  }
  /** Kullanıcı bir pencereye yanıt verirken geçen süre betiğin süresinden sayılmaz. */
  const waiting = <Args extends Value[]>(work: (...args: Args) => Value) => async (...args: Args): Promise<Value> => {
    try {
      flush()
      return { value: (await clock.pause(Promise.resolve(work(...defined(args))))) ?? undefined }
    } catch (error) {
      return problem(error)
    }
  }

  const host = {
    text: (key: 'script.error.table', ...params: Value[]) => t(key, { name: String(params[0]) } as never),
    print: (line: string) => options.print(line),
    expired: () => clock.isExpired(),
    parseColor: guarded(color),
    activeSprite: guarded(() => workspace.active?.id),
    sprites: guarded(() => workspace.documents.map(({ id }) => id)),
    getApp: guarded((key: Value) => property(appProperties, 'app', key).get()),
    setApp: guarded((key: Value, value: Value) => {
      const { set } = property(appProperties, 'app', key)
      if (!set) throw new UserError('script.error.readOnly', { key: String(key) })
      set(value)
    }),
    get: guarded((name: string, documentId: Value, id: Value, key: Value) => {
      flush()
      const document = documentOf(documentId)
      return property(kinds[name].properties, name, key).get(kinds[name].find(document, id), document)
    }),
    set: guarded((name: string, documentId: Value, id: Value, key: Value, value: Value) => {
      flush()
      const document = documentOf(documentId)
      const { set } = property(kinds[name].properties, name, key)
      if (!set) throw new UserError('script.error.readOnly', { key: String(key) })
      set(kinds[name].find(document, id), value as never, document)
    }),
    frameId: guarded((documentId: Value, number: Value) => {
      const document = documentOf(documentId)
      return number === undefined ? document.frameId : document.sprite.frames[frameNumber(number, 'frame', document.sprite)].id
    }),
    getPixel: guarded((documentId: Value, layerId: Value, frameId: Value, x: number, y: number) => {
      const { width, height, pixels, toRgba } = draftOf(documentId, layerId, frameId)
      return x < 0 || y < 0 || x >= width || y >= height ? 0 : toRgba(pixels[y * width + x])
    }),
    setPixel: guarded((documentId: Value, layerId: Value, frameId: Value, x: number, y: number, value: number) => {
      const draft = draftOf(documentId, layerId, frameId)
      if (!draft.isChanged) {
        const path = layerPath(draft.document.sprite.layers, draft.layerId)
        if (path.some(({ locked }) => locked)) throw new UserError('notice.locked')
        const layer = path.at(-1)!
        if (layer.type !== 'image' || layer.reference) throw new UserError('script.error.notImage')
        draft.isChanged = true
      }
      if (x < 0 || y < 0 || x >= draft.width || y >= draft.height) return
      draft.pixels[y * draft.width + x] = draft.toPixel(value >>> 0)
    }),
    clearCel: guarded((documentId: Value, layerId: Value, frameId: Value) =>
      apply(documentOf(documentId), (sprite) => removeCel(sprite, layerId as number, frameId as number))),
    colorAt: guarded((documentId: Value, frameId: Value, x: number, y: number) => {
      flush()
      const { sprite } = documentOf(documentId)
      return x < 0 || y < 0 || x >= sprite.width || y >= sprite.height ? 0 : colorAt(sprite, frameId as number, { x, y })
    }),
    findLayer: guarded((documentId: Value, name: string) => {
      const search = (layers: readonly Layer[]): number | undefined => {
        for (const layer of layers) {
          const id = layer.name === name ? layer.id : layer.type === 'group' ? search(layer.children) : undefined
          if (id !== undefined) return id
        }
        return undefined
      }
      return search(documentOf(documentId).sprite.layers)
    }),
    add: guarded((name: string, documentId: Value, ...args: Value[]) => add[name](documentOf(documentId), ...args)),
    remove: guarded((name: string, documentId: Value, id: Value) => remove[name](documentOf(documentId), id)),
    select: guarded((documentId: Value, x?: number, y?: number, width?: number, height?: number) => {
      const document = documentOf(documentId)
      const selection = x === undefined ? null : Mask.rect({ x, y: y!, width: width!, height: height! })?.crop(spriteBounds(document.sprite)) ?? null
      apply(document, (sprite) => ({ ...sprite, selection }))
    }),
    isSelected: guarded((documentId: Value, x: number, y: number) => {
      const { selection } = documentOf(documentId).sprite
      return selection === null || selection.has(x, y)
    }),
    activate: guarded((documentId: Value) => workspace.activate(documentOf(documentId).id)),
    commands: guarded(() => Object.keys(table).filter(isAllowed).sort()),
    ...Object.fromEntries(Object.entries(actions).map(([name, work]) => [name, waiting(work as (...args: Value[]) => Value)])),
  }
  return { host, flush }
}
