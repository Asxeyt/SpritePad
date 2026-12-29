import { parseHex } from '../core/hsv'
import { Workspace, type FileInfo } from '../core/workspace'
import { decodeFile, FORMATS } from '../io/formats'
import { confirmBeside, exportCommand, OPAQUE_KINDS } from './export'
import { ask, choices } from './forms'
import { quietUi } from './quiet'
import { EXPORT_KINDS, type BatchOptions, type Command, type CommandContext, type ExportKind } from './registry'

type Output = { name: string; bytes: Uint8Array }

/** Dosyayı ayrı bir çalışma alanında açar, betiği çalıştırır ve diske yazılacakları döndürür. */
async function convert(
  context: CommandContext, { file, bytes }: { file: FileInfo; bytes: Uint8Array }, { script, kind, ...options }: BatchOptions, name: string,
): Promise<Output[]> {
  const { t, files } = context
  const outputs: Output[] = []
  const workspace = new Workspace()
  const own: CommandContext = {
    ...context,
    workspace,
    ui: quietUi(),
    files: {
      ...files!,
      chooseSavePath: async () => ({ path: '', name }),
      write: async (target, data) => void outputs.push({ name: target.name, bytes: data }),
      writeBeside: async (_target, beside, data) => void outputs.push({ name: beside, bytes: data }),
      existing: async () => [],
    },
  }
  const document = workspace.open(decodeFile(file.name, bytes, t('layer.defaultName', { number: 1 })), 'command.file.open', file)
  if (script) await context.scripts!.run(script, own)
  if (kind === 'aseprite') outputs.push({ name, bytes: FORMATS.aseprite.encode(document.sprite) })
  else {
    workspace.activate(document.id)
    await exportCommand.run(own, { ...options, kind, frames: 'all' })
  }
  return outputs
}

export const batchCommand: Command<BatchOptions | undefined> = {
  label: 'command.file.batch',
  isEnabled: ({ files }) => files !== null,
  async run(context, args) {
    const { files, scripts, settings, ui } = context
    const opened = await files!.open()
    if (opened.length === 0) return
    const list = scripts?.list() ?? []
    const isKind = (...kinds: readonly string[]) => ({ kind }: Record<string, unknown>) => kinds.includes(kind as string)
    const options = await ask(context, args, {
      title: 'command.file.batch',
      confirm: 'batch.confirm',
      fields: {
        kind: {
          type: 'choice', label: 'batch.kind', value: 'png',
          options: [{ value: 'aseprite', label: 'files.aseprite' }, ...choices('export.kind', EXPORT_KINDS)],
        },
        script: {
          type: 'choice', label: 'batch.script', hint: 'batch.script.hint', value: '', isVisible: () => list.length > 0,
          options: [{ value: '', label: 'batch.script.none' }, ...list.map(({ id, title }) => ({ value: id, text: title }))],
        },
        scale: { type: 'number', label: 'export.scale', value: 1, min: 1, max: 32, isVisible: (values) => !isKind('aseprite')(values) },
        quality: { type: 'number', label: 'export.quality', value: settings.get().jpgQuality, min: 1, max: 100, isVisible: isKind('jpg') },
        background: { type: 'color', label: 'export.background', value: parseHex(settings.get().exportBackground)!, isVisible: isKind(...OPAQUE_KINDS) },
        loops: { type: 'checkbox', label: 'export.loops', value: true, isVisible: isKind('gif') },
      },
    })
    if (!options) return
    const format = options.kind === 'sequence' ? FORMATS.png : FORMATS[options.kind as Exclude<ExportKind, 'sequence'> | 'aseprite']
    const nameOf = (name: string): string => `${name.replace(/\.[^.]+$/, '')}.${format.extensions[0]}`

    const outputs: Output[] = []
    for (const item of opened) {
      try {
        outputs.push(...(await convert(context, item, options, nameOf(item.file.name))))
      } catch (error) {
        // Bir dosya bozuksa diğerleri yine de dönüştürülsün.
        if (!ui) throw error
        ui.showError(error, item.file.name)
      }
    }
    if (outputs.length === 0) return
    // Klasörü seçtirmek için ilk dosyanın yeri sorulur; diğerleri yanına yazılır.
    const chosen = await files!.chooseSavePath(outputs[0].name, [format])
    if (!chosen) return
    const rest = outputs.slice(1).map((output) => ({ ...output, name: output.name === chosen.name ? outputs[0].name : output.name }))
    if (!(await confirmBeside(context, chosen, rest.map(({ name }) => name)))) return
    await files!.write(chosen, outputs[0].bytes)
    for (const { name, bytes } of rest) await files!.writeBeside(chosen, name, bytes)
    ui?.showNotice('notice.exported')
  },
}

