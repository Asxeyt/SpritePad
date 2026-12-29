import { UserError } from '../i18n/user-error'

/** Dosyalara yazıldıkları sırayla uygulanan işler. */
export type Step =
  | { readonly type: 'script'; readonly path: string }
  | { readonly type: 'command'; readonly id: string; readonly args: Record<string, unknown> | undefined }
  | { readonly type: 'palette'; readonly path: string }

export interface CliOptions {
  readonly files: readonly string[]
  readonly steps: readonly Step[]
  readonly params: Readonly<Record<string, string>>
  readonly layers: readonly string[]
  readonly hiddenLayers: readonly string[]
  /** 1'den başlar, iki uç dahil */
  readonly frames: { readonly from: number; readonly to: number } | null
  readonly tag: string | null
  readonly saves: readonly string[]
  readonly sheet: string | null
  readonly slices: string | null
  /** file.export ve sheet.export komutlarına geçen değerler */
  readonly exportValues: Record<string, unknown>
  readonly sheetValues: Record<string, unknown>
  readonly timeout: number
  readonly language: string | null
  readonly info: boolean
  readonly help: boolean
  readonly version: boolean
}

const fail = (option: string, value: string): never => {
  throw new UserError('cli.badValue', { option, value })
}

/** "true", "12" gibi yazıları değerine çevirir. */
function valueOf(text: string): unknown {
  if (text === 'true' || text === 'false') return text === 'true'
  return /^-?\d+$/.test(text) ? Number(text) : text
}

/** 'edit.outline color=#000 corners="round"' */
export function parseCommand(text: string): Step {
  const words = [...text.matchAll(/(?:[^\s"']|"[^"]*"|'[^']*')+/g)].map(([word]) => word)
  const [id, ...rest] = words
  if (!id) return fail('--command', text)
  const args = rest.map((word): [string, unknown] => {
    const at = word.indexOf('=')
    if (at < 1) return fail('--command', word)
    const value = word.slice(at + 1)
    const quoted = /^(["'])(.*)\1$/.exec(value)
    return [word.slice(0, at), quoted ? quoted[2] : valueOf(value)]
  })
  return { type: 'command', id, args: args.length > 0 ? Object.fromEntries(args) : undefined }
}

const integers = (option: string, text: string, pattern: RegExp): number[] => {
  const match = pattern.exec(text)
  return match ? match.slice(1).filter((part) => part !== undefined).map(Number) : fail(option, text)
}

export function parseArguments(words: readonly string[]): CliOptions {
  const files: string[] = []
  const steps: Step[] = []
  const params: Record<string, string> = {}
  const layers: string[] = []
  const hiddenLayers: string[] = []
  const saves: string[] = []
  const exportValues: Record<string, unknown> = {}
  const sheetValues: Record<string, unknown> = {}
  const single: { -readonly [Key in 'frames' | 'tag' | 'sheet' | 'slices' | 'language' | 'timeout' | 'info' | 'help' | 'version']: CliOptions[Key] } = {
    frames: null, tag: null, sheet: null, slices: null, language: null, timeout: 300, info: false, help: false, version: false,
  }
  const command = (id: string, args?: Record<string, unknown>): void => void steps.push({ type: 'command', id, args })

  const withValue: Record<string, (value: string, option: string) => void> = {
    '--script': (path) => void steps.push({ type: 'script', path }),
    '--command': (text) => void steps.push(parseCommand(text)),
    '--palette': (path) => void steps.push({ type: 'palette', path }),
    '--param': (text, option) => {
      const at = text.indexOf('=')
      if (at < 1) fail(option, text)
      params[text.slice(0, at)] = text.slice(at + 1)
    },
    '--resize': (text, option) => {
      const [width, height] = integers(option, text, /^(\d+)x(\d+)$/)
      command('sprite.size', { width, height })
    },
    '--crop': (text, option) => {
      const [x, y, width, height] = integers(option, text, /^(-?\d+),(-?\d+),(\d+),(\d+)$/)
      command('sprite.canvasSize', { x, y, width, height })
    },
    '--color-mode': (mode, option) => {
      if (!['rgb', 'indexed', 'grayscale'].includes(mode)) fail(option, mode)
      command('sprite.colorMode', { mode })
    },
    '--layer': (name) => void layers.push(name),
    '--hide-layer': (name) => void hiddenLayers.push(name),
    '--frames': (text, option) => {
      const [from, to = from] = integers(option, text, /^(\d+)(?:-(\d+))?$/)
      single.frames = { from, to }
    },
    '--tag': (name) => void (single.tag = name),
    '--save': (path) => void saves.push(path),
    '--sheet': (path) => void (single.sheet = path),
    '--slices': (path) => void (single.slices = path),
    '--scale': (text, option) => {
      const [scale] = integers(option, text, /^(\d+)$/)
      exportValues.scale = sheetValues.scale = scale
    },
    '--quality': (text, option) => void ([exportValues.quality] = integers(option, text, /^(\d+)$/)),
    '--background': (text) => void (exportValues.background = text),
    '--layout': (text) => void (sheetValues.layout = text),
    '--split': (text) => void (sheetValues.split = text),
    '--data': (text) => void (sheetValues.data = text === 'json' ? 'hash' : text === 'json-list' ? 'array' : text),
    '--pattern': (text) => void (sheetValues.pattern = text),
    '--per-line': (text, option) => void ([sheetValues.perLine] = integers(option, text, /^(\d+)$/)),
    '--gap': (text, option) => void ([sheetValues.gap] = integers(option, text, /^(\d+)$/)),
    '--border': (text, option) => void ([sheetValues.border] = integers(option, text, /^(\d+)$/)),
    '--timeout': (text, option) => void ([single.timeout] = integers(option, text, /^([1-9]\d*)$/)),
    '--lang': (language) => void (single.language = language),
  }
  const alone: Record<string, () => void> = {
    '--batch': () => {},
    '--trim': () => command('sprite.trim'),
    '--no-loop': () => void (exportValues.loops = false),
    '--sheet-trim': () => void (sheetValues.trim = true),
    '--extrude': () => void (sheetValues.extrude = true),
    '--power-of-two': () => void (sheetValues.powerOfTwo = true),
    '--skip-empty': () => void (sheetValues.skipEmpty = true),
    '--no-merge': () => void (sheetValues.merge = false),
    '--info': () => void (single.info = true),
    '--help': () => void (single.help = true),
    '-h': () => void (single.help = true),
    '--version': () => void (single.version = true),
  }

  for (let i = 0; i < words.length; i++) {
    const word = words[i]
    if (word === '--') {
      files.push(...words.slice(i + 1))
      break
    }
    if (!word.startsWith('-') || word === '-') {
      files.push(word)
      continue
    }
    const equals = word.startsWith('--') ? word.indexOf('=') : -1
    const option = equals < 0 ? word : word.slice(0, equals)
    if (Object.hasOwn(alone, option) && equals < 0) alone[option]()
    else if (Object.hasOwn(withValue, option)) {
      const value = equals < 0 ? words[++i] : word.slice(equals + 1)
      if (value === undefined) throw new UserError('cli.missingValue', { option })
      withValue[option](value, option)
    } else throw new UserError('cli.unknownOption', { option })
  }
  return { ...single, files, steps, params, layers, hiddenLayers, saves, exportValues, sheetValues }
}
