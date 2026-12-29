import wasmUrl from 'wasmoon/dist/glue.wasm?url'
import { create } from 'zustand'
import { commands } from '../../commands'
import { setExtensionPalettes } from '../../commands/palette'
import type { CommandContext, RecordedStep, ScriptAccess, ScriptInfo } from '../../commands/registry'
import { isRecordable } from '../../commands/workflow'
import type { MessageKey } from '../../i18n'
import { UserError } from '../../i18n/user-error'
import { readExtension, unpackExtension, type Extension } from '../../script/extension'
import type { ScriptOptions } from '../../script/host'
import { commandsFor, type Settings } from '../../settings'

interface UserScript {
  readonly name: string
  readonly code: string
}

interface ScriptState {
  scripts: readonly UserScript[]
  extensions: readonly Extension[]
  /** Okunamayan eklentiler: klasör adı ve nedeni */
  broken: readonly { readonly id: string; readonly error: UserError }[]
  recording: readonly RecordedStep[] | null
  isRunning: boolean
  /** null: konsol kapalı */
  console: { readonly code: string; readonly output: string } | null
}

export const useScripts = create<ScriptState>(() => ({
  scripts: [], extensions: [], broken: [], recording: null, isRunning: false, console: null,
}))

/** Arayüzün betiklere sağladıkları; döngüsel bağımlılık olmasın diye store.ts verir. */
interface Host {
  readonly settings: () => Settings
  readonly t: (key: MessageKey) => string
  readonly context: () => CommandContext
  showNotice(key: MessageKey): void
}

export const isEnabled = ({ id }: Extension, { disabledExtensions }: Pick<Settings, 'disabledExtensions'>): boolean => !disabledExtensions.includes(id)

export const extensionScriptId = (extension: Extension, file: string): string => `ext:${extension.id}/${file}`

/** Menüde görünen betikler: önce kullanıcınınkiler. */
export function scriptList({ scripts, extensions }: ScriptState, settings: Settings): (ScriptInfo & { readonly group: string | null })[] {
  return [
    ...scripts.map(({ name }) => ({ id: `user:${name}`, title: name.slice(0, -4), group: null })),
    ...extensions.filter((extension) => isEnabled(extension, settings)).flatMap((extension) =>
      extension.scripts.map(({ file, title, shortcut }) => ({ id: extensionScriptId(extension, file), title, shortcut, group: extension.title }))),
  ]
}

/** Kullanıcının verdiği, yoksa eklentinin önerdiği kısayol. Öneri, programın kendi kısayolunu ezmez. */
export function scriptShortcut({ id, shortcut }: ScriptInfo, { scriptShortcuts, shortcuts }: Settings): string | undefined {
  const own = scriptShortcuts[id]
  if (own !== undefined) return own || undefined
  return shortcut && commandsFor(shortcut, shortcuts).length === 0 ? shortcut : undefined
}

let engine: Promise<(options: ScriptOptions, context: CommandContext, seconds: number) => Promise<void>> | null = null
/** Lua, ilk betik çalışana kadar yüklenmez. */
const loadEngine = () => (engine ??= import('../../script/engine').then(({ scriptRunner }) => scriptRunner(commands, new URL(wasmUrl, document.baseURI).href)))

export function createScripts(host: Host): ScriptAccess & {
  runCode(name: string, code: string, modules: Record<string, string>, context: CommandContext, print: (line: string) => void): Promise<void>
  removeScript(name: string): Promise<void>
  removeExtension(id: string): Promise<void>
} {
  const userModules = (): Record<string, string> =>
    Object.fromEntries(useScripts.getState().scripts.map(({ name, code }) => [name.slice(0, -4), code]))

  const runCode = async (
    name: string, code: string, modules: Record<string, string>, context: CommandContext, print: (line: string) => void,
  ): Promise<void> => {
    if (useScripts.getState().isRunning) return
    useScripts.setState({ isRunning: true })
    try {
      const run = await loadEngine()
      await run({ name, code, modules, print }, context, host.settings().scriptTimeout)
    } finally {
      useScripts.setState({ isRunning: false })
    }
  }

  /** Menüden çalışan betik bir şey yazdırdıysa sonunda konsolda gösterilir. */
  const runAndShow = async (name: string, code: string, modules: Record<string, string>, context: CommandContext): Promise<void> => {
    const lines: string[] = []
    try {
      await runCode(name, code, modules, context, (line) => void lines.push(line))
    } finally {
      if (lines.length > 0) useScripts.setState({ console: { code, output: lines.join('\n') } })
    }
  }

  const reload = async (): Promise<void> => {
    const { scripts, extensions } = await window.bridge.listAutomation()
    const read: Extension[] = []
    const broken: { id: string; error: UserError }[] = []
    for (const { id, files } of extensions) {
      try {
        read.push({ ...readExtension(files), id })
      } catch (error) {
        broken.push({ id, error: error instanceof UserError ? error : new UserError('error.extension', { reason: String(error) }) })
      }
    }
    useScripts.setState({ scripts, extensions: read, broken })
    refreshPalettes()
  }

  const refreshPalettes = (): void =>
    setExtensionPalettes(
      useScripts.getState().extensions.filter((extension) => isEnabled(extension, host.settings())).flatMap(({ id, palettes }) =>
        palettes.map(({ name, colors }) => ({ id: `ext:${id}/${name}`, name, colors }))),
    )

  return {
    runCode,
    list: () => scriptList(useScripts.getState(), host.settings()),
    async run(id, context) {
      const { scripts, extensions } = useScripts.getState()
      const script = scripts.find(({ name }) => `user:${name}` === id)
      if (script) return runAndShow(script.name, script.code, userModules(), context)
      for (const extension of extensions) {
        const found = extension.scripts.find(({ file }) => extensionScriptId(extension, file) === id)
        if (found) return runAndShow(found.file, extension.modules[found.file.slice(0, -4)], extension.modules, context)
      }
    },
    async runFile() {
      const [opened] = await window.bridge.openFiles([{ name: 'Lua', extensions: ['lua'] }])
      if (!opened) return
      await runAndShow(opened.file.name, new TextDecoder().decode(opened.bytes), userModules(), host.context())
    },
    async save(name, code) {
      await window.bridge.saveScript(name, code)
      await reload()
    },
    reload,
    openFolder: () => void window.bridge.openScriptFolder(),
    async installExtension() {
      const [opened] = await window.bridge.openFiles([{ name: host.t('files.extension'), extensions: ['zip', 'spritepad-extension'] }])
      if (!opened) return
      const files = unpackExtension(opened.bytes)
      const { id } = readExtension(files)
      await window.bridge.installExtension(id, { ...files })
      await reload()
      host.showNotice('notice.extensionInstalled')
    },
    recording: () => useScripts.getState().recording,
    setRecording: (isOn) => useScripts.setState({ recording: isOn ? [] : null }),
    async removeScript(name) {
      await window.bridge.removeScript(name)
      await reload()
    },
    async removeExtension(id) {
      await window.bridge.removeExtension(id)
      await reload()
    },
  }
}

export function recordStep(id: RecordedStep['id'], args: unknown): void {
  const { recording } = useScripts.getState()
  if (recording && isRecordable(id)) useScripts.setState({ recording: [...recording, { id, args }] })
}
