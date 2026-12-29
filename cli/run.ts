import { strFromU8 } from 'fflate'
import { commands } from '../commands'
import { ANIMATED_KINDS, STILL_KINDS } from '../commands/export'
import { quietUi } from '../commands/quiet'
import { CommandRunner, type CommandContext, type CommandId, type FileAccess } from '../commands/registry'
import { replacePalette } from '../core/palette-ops'
import { updateLayer, type Layer, type Sprite } from '../core/sprite'
import { Workspace, type SpriteDocument } from '../core/workspace'
import { isLanguage, languageFromLocale, translator, type Language } from '../i18n'
import { UserError } from '../i18n/user-error'
import { decodeFile, FORMATS, formatOf } from '../io/formats'
import { decodePalette } from '../io/palettes'
import type { ScriptRunner } from '../script/engine'
import { DEFAULT_SETTINGS, type Settings } from '../settings'
import { parseArguments, type CliOptions } from './args'
import { HELP } from './help'

/** Komut satırının bilgisayardan istedikleri. */
export interface Terminal {
  readonly locale: string
  readonly version: string
  read(path: string): Promise<Uint8Array>
  /** Klasör yoksa açar. */
  write(path: string, bytes: Uint8Array): Promise<void>
  resolve(...parts: string[]): string
  /** Klasör ve kalıpları içlerindeki dosyalara çevirir. */
  expand(paths: readonly string[]): Promise<string[]>
  print(text: string): void
  printError(text: string): void
  readonly runScript: ScriptRunner
}

const nameOf = (path: string): string => path.split(/[\\/]/).at(-1)!
const stemOf = (path: string): string => nameOf(path).replace(/\.[^.]+$/, '')

/** İşlem kodunu döndürür: 0 sorunsuz, 1 bazı dosyalar yapılamadı, 2 komut yanlış yazıldı. */
export async function runCli(words: readonly string[], terminal: Terminal): Promise<number> {
  let language: Language = languageFromLocale(terminal.locale)
  const message = (error: unknown): string =>
    error instanceof UserError ? translator(language)(error.key, error.params) : error instanceof Error ? error.message : String(error)
  try {
    const options = parseArguments(words)
    if (options.language !== null) {
      if (!isLanguage(options.language)) throw new UserError('cli.badValue', { option: '--lang', value: options.language })
      language = options.language
    }
    if (options.version) {
      terminal.print(terminal.version)
      return 0
    }
    if (options.help || words.length === 0) {
      terminal.print(HELP[language])
      return 0
    }
    return await new Batch(options, terminal, language, message).run()
  } catch (error) {
    terminal.printError(message(error))
    return 2
  }
}

class Batch {
  readonly #workspace = new Workspace()
  readonly #context: CommandContext
  readonly #runner: CommandRunner
  readonly #texts = new Map<string, string>()
  #hasFailed = false

  constructor(
    readonly options: CliOptions, readonly terminal: Terminal, language: Language, readonly message: (error: unknown) => string,
  ) {
    let settings: Settings = DEFAULT_SETTINGS
    const access = { get: () => settings, set: (patch: Partial<Settings>) => void (settings = { ...settings, ...patch }) }
    const write = async (path: string, bytes: Uint8Array): Promise<void> => {
      await terminal.write(path, bytes)
      terminal.printError(path)
    }
    const files: FileAccess = {
      open: async () => [],
      openPath: async (path) => ({ file: { path: terminal.resolve(path), name: nameOf(path) }, bytes: await terminal.read(terminal.resolve(path)) }),
      chooseSavePath: async (name) => ({ path: terminal.resolve(name), name: nameOf(name) }),
      write: (file, bytes) => write(file.path, bytes),
      existing: async () => [],
      writeBeside: (file, name, bytes) => write(terminal.resolve(file.path, '..', name), bytes),
    }
    this.#context = {
      workspace: this.#workspace,
      t: translator(language),
      settings: access,
      editor: { get: () => settings.editor, set: (patch) => access.set({ editor: { ...settings.editor, ...patch } }) },
      clipboard: { read: async () => null, write: async () => {}, frames: null, tiles: null },
      files,
      ui: quietUi({ alert: (text) => terminal.print(text), error: (error) => this.#report(error) }),
      scripts: null,
    }
    this.#runner = new CommandRunner(commands, this.#context)
  }

  #report(error: unknown, path?: string): void {
    this.#hasFailed = true
    this.terminal.printError(path ? `${path}: ${this.message(error)}` : this.message(error))
  }

  async run(): Promise<number> {
    const { options, terminal } = this
    const paths = await terminal.expand(options.files)
    const outputs = [...options.saves, options.sheet, options.slices].filter((path) => path !== null)
    if (paths.length === 0) {
      // Betik, dosya verilmeden de yeni çizimler oluşturabilir.
      if (options.steps.length === 0) throw new UserError('cli.noFiles')
      await this.#applySteps(null)
      return this.#hasFailed ? 1 : 0
    }
    if (outputs.length === 0 && !options.info && options.steps.length === 0) throw new UserError('cli.nothingToDo')
    for (const path of outputs) {
      if (path !== options.sheet && paths.length > 1 && !path.includes('{name}')) throw new UserError('cli.sameName', { path })
    }
    for (const path of options.saves) if (!formatOf(path)) throw new UserError('script.error.format', { name: path })

    const infos: unknown[] = []
    const finished: SpriteDocument[] = []
    for (const path of paths) {
      try {
        const document = this.#open(path, await terminal.read(terminal.resolve(path)))
        await this.#applySteps(document)
        this.#workspace.activate(document.id)
        this.#selectFrames(document)
        for (const target of options.saves) await this.#save(document, target, stemOf(path))
        if (options.slices !== null && document.sprite.slices.length > 0) {
          await this.#runTo(options.slices.replaceAll('{name}', stemOf(path)), 'slice.export', {
            frames: this.#frames(document), ...(options.exportValues.scale !== undefined && { scale: options.exportValues.scale }),
          })
        }
        if (options.sheet?.includes('{name}')) await this.#sheet(options.sheet.replaceAll('{name}', stemOf(path)), this.#frames(document), false)
        if (options.info) infos.push(describe(path, document.sprite))
        finished.push(document)
      } catch (error) {
        // Bir dosya bozuksa diğerleri yine de yapılsın.
        this.#report(error, path)
      }
      // Ortak atlas dışında açık kalmalarına gerek yok.
      if (!options.sheet || options.sheet.includes('{name}')) for (const { id } of this.#workspace.documents) this.#workspace.close(id)
    }
    if (options.sheet && !options.sheet.includes('{name}') && finished.length > 0) {
      for (const { id } of this.#workspace.documents.filter((document) => !finished.includes(document))) this.#workspace.close(id)
      this.#workspace.activate(finished[0].id)
      await this.#sheet(options.sheet, finished.length === 1 ? this.#frames(finished[0]) : 'all', finished.length > 1)
    }
    if (options.info) terminal.print(JSON.stringify(infos, null, 2))
    return this.#hasFailed ? 1 : 0
  }

  #open(path: string, bytes: Uint8Array): SpriteDocument {
    const { t } = this.#context
    const sprite = decodeFile(nameOf(path), bytes, t('layer.defaultName', { number: 1 }))
    const { layers, hiddenLayers } = this.options
    const isShown = (layer: Layer): boolean =>
      layers.length === 0 || layers.includes(layer.name) || (layer.type === 'group' && layer.children.some(isShown))
    let next = sprite
    const visit = (list: readonly Layer[], isParentNamed: boolean): void => {
      for (const layer of list) {
        const isNamed = isParentNamed || layers.includes(layer.name)
        const visible = hiddenLayers.includes(layer.name) ? false : layers.length === 0 ? layer.visible : isNamed || isShown(layer)
        if (visible !== layer.visible) next = updateLayer(next, layer.id, { visible })
        if (layer.type === 'group') visit(layer.children, isNamed)
      }
    }
    for (const name of [...layers, ...hiddenLayers]) if (!hasLayer(sprite.layers, name)) throw new UserError('cli.noLayer', { name })
    visit(sprite.layers, false)
    return this.#workspace.open(next, 'command.file.open', { path: this.terminal.resolve(path), name: nameOf(path) })
  }

  async #applySteps(document: SpriteDocument | null): Promise<void> {
    const { options, terminal } = this
    for (const step of options.steps) {
      if (document) this.#workspace.activate(document.id)
      if (step.type === 'script') {
        const code = await this.#text(step.path)
        await terminal.runScript(
          { name: nameOf(step.path), code, params: options.params, print: (line) => terminal.print(line) }, this.#context, options.timeout,
        )
      } else if (step.type === 'command') {
        if (!Object.hasOwn(commands, step.id) || /^(script|extension|app)\.|^file\.batch$/.test(step.id)) {
          throw new UserError('script.error.command', { name: step.id })
        }
        await this.#runner.run(step.id as CommandId, step.args as never)
      } else if (document) {
        const colors = decodePalette(nameOf(step.path), await terminal.read(terminal.resolve(step.path)))
        document.apply('command.palette.load', (sprite) => replacePalette(sprite, colors))
      }
    }
  }

  async #text(path: string): Promise<string> {
    const known = this.#texts.get(path)
    if (known !== undefined) return known
    // Dosyanın başındaki görünmez BOM işaretini Lua anlamaz.
    const text = strFromU8(await this.terminal.read(this.terminal.resolve(path))).replace(/^\uFEFF/, '')
    this.#texts.set(path, text)
    return text
  }

  #selectFrames(document: SpriteDocument): void {
    const { frames, tag } = this.options
    const { sprite } = document
    if (tag !== null && !sprite.tags.some(({ name }) => name === tag)) throw new UserError('cli.noTag', { name: tag })
    if (!frames) return
    if (frames.from < 1 || frames.from > frames.to || frames.to > sprite.frames.length) {
      throw new UserError('cli.badValue', { option: '--frames', value: `${frames.from}-${frames.to}` })
    }
    document.selectFrames(frames.from - 1, frames.to - 1)
  }

  #frames({ sprite }: SpriteDocument): string {
    const tag = sprite.tags.find(({ name }) => name === this.options.tag)
    return tag ? `tag:${tag.id}` : this.options.frames ? 'selected' : 'all'
  }

  /** Komutu, sonucunu verilen dosyaya yazacak biçimde çalıştırır. */
  async #runTo(path: string, id: 'file.export' | 'sheet.export' | 'slice.export', args: Record<string, unknown>): Promise<void> {
    const files: FileAccess = { ...this.#context.files!, chooseSavePath: (_name, formats) => this.#context.files!.chooseSavePath(path, formats) }
    await new CommandRunner(commands, { ...this.#context, files }).run(id, args as never)
  }

  #sheet(path: string, frames: string, allOpen: boolean): Promise<void> {
    return this.#runTo(path, 'sheet.export', { ...this.options.sheetValues, allOpen, frames })
  }

  async #save(document: SpriteDocument, target: string, name: string): Promise<void> {
    const path = target.replaceAll('{name}', name)
    if (path.includes('{layer}')) {
      const { sprite } = document
      for (const layer of sprite.layers.filter(({ visible }) => visible)) {
        const only = sprite.layers.reduce((before, { id }) => updateLayer(before, id, { visible: id === layer.id }), sprite)
        document.apply('command.file.export', () => only)
        await this.#save(document, path.replaceAll('{layer}', fileName(layer.name)), name)
      }
      document.apply('command.file.export', () => sprite)
      return
    }
    if (path.includes('{tag}')) {
      const tags = document.sprite.tags.filter((tag) => this.options.tag === null || tag.name === this.options.tag)
      if (tags.length === 0) throw new UserError('cli.noTags')
      for (const tag of tags) await this.#write(document, path.replaceAll('{tag}', fileName(tag.name)), `tag:${tag.id}`)
      return
    }
    await this.#write(document, path, this.#frames(document))
  }

  async #write(document: SpriteDocument, path: string, frames: string): Promise<void> {
    const { sprite } = document
    const format = formatOf(path)
    if (format === FORMATS.aseprite) {
      const file = await this.#context.files!.chooseSavePath(path, [format])
      await this.#context.files!.write(file!, FORMATS.aseprite.encode(sprite))
      return
    }
    const range = frames === 'all' ? { from: 0, to: sprite.frames.length - 1 }
      : frames === 'selected' ? document.frameRange
      : sprite.tags.find(({ id }) => frames === `tag:${id}`)!
    const kind = ANIMATED_KINDS.find((id) => id !== 'sequence' && FORMATS[id as 'gif'] === format)
      ?? (range.from === range.to ? STILL_KINDS.find((id) => FORMATS[id] === format)! : 'sequence')
    if (range.from === range.to) document.activate({ frame: range.from })
    // Bir etiket seçiliyse dizideki numaralar 1'den başlar; sıra çizimdeki gibidir.
    await this.#runTo(path, 'file.export', { ...this.options.exportValues, kind, frames: range.from === range.to ? 'selected' : frames })
  }
}

const hasLayer = (layers: readonly Layer[], name: string): boolean =>
  layers.some((layer) => layer.name === name || (layer.type === 'group' && hasLayer(layer.children, name)))

const fileName = (name: string): string => name.replace(/[\\/:*?"<>|]/g, '-')

/** --info çıktısı. Kareler, komut satırındaki gibi 1'den başlar. */
function describe(path: string, sprite: Sprite) {
  const layer = (item: Layer): unknown => ({
    name: item.name, type: item.type, visible: item.visible, ...(item.type === 'group' && { layers: item.children.map(layer) }),
  })
  return {
    file: path, width: sprite.width, height: sprite.height, colorMode: sprite.colorMode,
    frames: sprite.frames.map(({ duration }) => ({ duration })),
    layers: sprite.layers.map(layer),
    tags: sprite.tags.map(({ name, from, to, direction }) => ({ name, from: from + 1, to: to + 1, direction })),
    slices: sprite.slices.map(({ name, keys }) => ({ name, ...keys[0].bounds })),
  }
}
