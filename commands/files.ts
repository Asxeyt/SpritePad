import { toBackground } from '../core/compose'
import { DEFAULT_PALETTE } from '../core/palette'
import { createSprite } from '../core/sprite'
import type { FileInfo, SpriteDocument } from '../core/workspace'
import { UserError } from '../i18n/user-error'
import { decodeFile, FORMATS, formatOf, losesContent, type FileFormat } from '../io/formats'
import { renderPictures, spriteFromImages } from '../io/pictures'
import { batchCommand } from './batch'
import { exportCommand } from './export'
import { ask } from './forms'
import { baseName } from './names'
import { presetColors } from './palette'
import { hasDocument, type Command, type CommandContext, type CommandGroup } from './registry'

/** Adları yalnızca sondaki sayıyla ayrılan dosyalar (yuru1, yuru2…) bir animasyonun kareleri olabilir. */
function isSequence(names: readonly string[]): boolean {
  const parts = names.map((name) => /^(.*?)(\d+)(\.[^.]+)$/.exec(name))
  return names.length > 1 && parts.every((part) => part && part[1] === parts[0]?.[1] && part[3] === parts[0]?.[3])
}

/** Sıralı dosyaları, kullanıcı isterse tek animasyon olarak açar. Açıldıysa true döner. */
async function openSequence(
  { workspace, ui, t }: CommandContext,
  opened: readonly { file: FileInfo; bytes: Uint8Array }[],
): Promise<boolean> {
  if (!ui || !isSequence(opened.map(({ file }) => file.name))) return false
  const sorted = opened.toSorted((a, b) => a.file.name.localeCompare(b.file.name, 'en', { numeric: true }))
  const sprites = sorted.map(({ file, bytes }) => decodeFile(file.name, bytes, ''))
  const [first] = sprites
  if (sprites.some(({ width, height, frames }) => width !== first.width || height !== first.height || frames.length > 1)) return false
  const answer = await ui.askChoice('sequence.message', 'sequence.detail', ['sequence.animation', 'sequence.separate'])
  if (answer !== 0) return false
  const pictures = sprites.flatMap((sprite) => renderPictures(sprite))
  const sprite = spriteFromImages(pictures, t('layer.defaultName', { number: 1 }), sprites.some(({ colorMode }) => colorMode !== 'indexed'))
  const name = sorted[0].file.name.replace(/[-_ ]?\d+\.[^.]+$/, '')
  workspace.open(sprite, 'command.file.open').markUnsaved(name || t('document.untitled', { number: 1 }))
  return true
}

type OpenedFile = { file: FileInfo; bytes: Uint8Array }

export async function openFiles(context: CommandContext, given?: readonly OpenedFile[]): Promise<void> {
  const { workspace, files, ui, t } = context
  const opened = given ?? (await files?.open()) ?? []
  try {
    if (await openSequence(context, opened)) return
  } catch {
    // Dosyalardan biri bozuk; aşağıda tek tek açılırken hangisi olduğu gösterilir.
  }
  for (const { file, bytes } of opened) {
    const alreadyOpen = workspace.documents.find((document) => document.file?.path === file.path)
    if (alreadyOpen) {
      workspace.activate(alreadyOpen.id)
      continue
    }
    try {
      const sprite = decodeFile(file.name, bytes, t('layer.defaultName', { number: 1 }))
      workspace.open(sprite, 'command.file.open', file)
    } catch (error) {
      // Bir dosya bozuksa diğerleri yine de açılsın.
      if (!ui) throw error
      ui.showError(error, file.name)
    }
  }
}

const SAVE_FORMATS: readonly FileFormat[] = [FORMATS.aseprite, FORMATS.png]

/** Kullanıcı vazgeçerse false döner. */
export async function saveDocument(
  context: CommandContext,
  document: SpriteDocument,
  chooseNewPath = false,
): Promise<boolean> {
  const { files, ui, t } = context
  if (!files) return false
  document.commitFloating()
  let file = chooseNewPath ? null : document.file
  const suggested = `${baseName(document, t)}.aseprite`
  file ??= await files.chooseSavePath(suggested, SAVE_FORMATS)
  let format = file && formatOf(file.name)
  if (!file || !format?.encode) return false

  // PNG'ye katmanlar sığmaz; kullanıcı bilmeden çalışmasını kaybetmesin.
  if (losesContent(document.sprite, format) && ui) {
    const answer = await ui.askChoice('flatSave.message', 'flatSave.detail', [
      'flatSave.aseprite', 'flatSave.flat', 'close.cancel',
    ])
    if (answer === 2) return false
    if (answer === 0) {
      file = await files.chooseSavePath(suggested, [FORMATS.aseprite])
      format = FORMATS.aseprite
      if (!file) return false
    }
  }
  const { sprite, frameId } = document
  await files.write(file, format.encode!(sprite, frameId))
  document.markSaved(file, sprite)
  return true
}

/** Kaydedilmemiş değişiklik varsa sorar. Belge kapandıysa true döner. */
export async function closeDocument(context: CommandContext, document: SpriteDocument): Promise<boolean> {
  const { workspace, ui } = context
  if (document.isModified && ui) {
    workspace.activate(document.id)
    const answer = await ui.askSaveBeforeClose(document)
    if (answer === 'cancel') return false
    if (answer === 'save' && !(await saveDocument(context, document))) return false
  }
  workspace.close(document.id)
  return true
}

/** Program kapanmadan önce. Kullanıcı bir belgede vazgeçerse false döner. */
export async function closeAllDocuments(context: CommandContext): Promise<boolean> {
  for (const document of context.workspace.documents) {
    if (document.isModified && !(await closeDocument(context, document))) return false
  }
  return true
}

/** Etkin sekmenin direction yönündeki komşusunun sırası; yoksa -1. */
function neighbourTab({ workspace: { documents, active } }: CommandContext, direction: 1 | -1): number {
  const next = active ? documents.indexOf(active) + direction : -1
  return next < documents.length ? next : -1
}

const moveTab = (label: 'command.file.moveLeft' | 'command.file.moveRight', direction: 1 | -1): Command<undefined> => ({
  label,
  isEnabled: (context) => neighbourTab(context, direction) >= 0,
  run(context) {
    const { workspace } = context
    workspace.move(workspace.active!.id, neighbourTab(context, direction) + (direction > 0 ? 1 : 0))
  },
})

const stepTab = (label: 'command.file.next' | 'command.file.previous', direction: 1 | -1, shortcut: string): Command<undefined> => ({
  label,
  shortcuts: [shortcut],
  isEnabled: ({ workspace }) => workspace.documents.length > 1,
  run({ workspace }) {
    const { documents, active } = workspace
    workspace.activate(documents[(documents.indexOf(active!) + direction + documents.length) % documents.length].id)
  },
})

const canWrite = (context: CommandContext): boolean => context.files !== null && hasDocument(context)

export const fileCommands: CommandGroup<'file'> = {
  'file.new': {
    label: 'command.file.new',
    shortcuts: ['CmdOrCtrl+N'],
    async run({ workspace, t, ui, settings, onAnswer }, args) {
      const options = args ?? (await ui?.askNewSprite())
      if (!options) return
      onAnswer?.(options)
      const { background, ...size } = options
      const isOpaque = background !== undefined
      const colors = presetColors(settings.get().defaultPalette, settings.get()) ?? DEFAULT_PALETTE.slice(1)
      const sprite = { ...createSprite(size, isOpaque ? t('newSprite.background') : t('layer.defaultName', { number: 1 })), palette: [0, ...colors] }
      workspace.open(isOpaque ? toBackground(sprite, sprite.layers[0].id, background) : sprite, 'command.file.new')
    },
  },
  'file.open': {
    label: 'command.file.open',
    shortcuts: ['CmdOrCtrl+O'],
    isEnabled: ({ files }) => files !== null,
    run: (context) => openFiles(context),
  },
  'file.save': {
    label: 'command.file.save',
    shortcuts: ['CmdOrCtrl+S'],
    isEnabled: canWrite,
    async run(context) {
      await saveDocument(context, context.workspace.active!)
    },
  },
  'file.saveAs': {
    label: 'command.file.saveAs',
    shortcuts: ['CmdOrCtrl+Shift+S'],
    isEnabled: canWrite,
    async run(context) {
      await saveDocument(context, context.workspace.active!, true)
    },
  },
  'file.export': exportCommand,
  'file.batch': batchCommand,
  'file.close': {
    label: 'command.file.close',
    shortcuts: ['CmdOrCtrl+W'],
    isEnabled: hasDocument,
    async run(context, args) {
      const { documents, active } = context.workspace
      const document = args ? documents.find((item) => item.id === args.documentId) : active
      if (document) await closeDocument(context, document)
    },
  },
  'file.closeOthers': {
    label: 'command.file.closeOthers',
    isEnabled: ({ workspace }) => workspace.documents.length > 1,
    async run(context) {
      const { workspace } = context
      const kept = workspace.active!
      for (const document of workspace.documents) if (document !== kept && !(await closeDocument(context, document))) return
      workspace.activate(kept.id)
    },
  },
  'file.duplicate': {
    label: 'command.file.duplicate',
    isEnabled: hasDocument,
    run({ workspace, t }) {
      const source = workspace.active!
      source.commitFloating()
      const index = workspace.documents.indexOf(source)
      const copy = workspace.open({ ...source.sprite, selection: null }, 'command.file.duplicate')
      copy.markUnsaved(t('document.copy', { name: baseName(source, t) }))
      workspace.move(copy.id, index + 1)
    },
  },
  'file.rename': {
    label: 'command.file.rename',
    isEnabled: ({ workspace: { active }, files }) => active !== null && (active.file === null || files?.rename !== undefined),
    async run(context, args) {
      const document = context.workspace.active!
      const values = await ask(context, args, {
        title: 'command.file.rename',
        fields: { name: { type: 'text', label: 'form.name', ...(document.file && { hint: 'form.renameFile' }), value: baseName(document, context.t) } },
      })
      const name = values?.name.trim()
      if (!name || name === baseName(document, context.t)) return
      if (!document.file) {
        document.suggestedName = name
        document.onChange?.()
        return
      }
      if (/[\\/:*?"<>|]/.test(name) || name.startsWith('.')) throw new UserError('error.badFileName')
      const extension = /\.[^.]+$/.exec(document.file.name)?.[0] ?? ''
      document.markRenamed(await context.files!.rename!(document.file, name + extension))
    },
  },
  'file.moveLeft': moveTab('command.file.moveLeft', -1),
  'file.moveRight': moveTab('command.file.moveRight', 1),
  'file.next': stepTab('command.file.next', 1, 'CmdOrCtrl+PageDown'),
  'file.previous': stepTab('command.file.previous', -1, 'CmdOrCtrl+PageUp'),
  'file.reopenClosed': {
    label: 'command.file.reopenClosed',
    shortcuts: ['CmdOrCtrl+Shift+T'],
    isEnabled: ({ workspace }) => workspace.closed.length > 0,
    run({ workspace }) {
      workspace.reopen()
    },
  },
}
