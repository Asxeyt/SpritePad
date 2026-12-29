import { spriteFromPixels, type Sprite } from '../core/sprite'
import type { SpriteDocument } from '../core/workspace'
import { parseHex } from '../core/hsv'
import { encodeBmp } from '../io/bmp'
import { encodeFlc } from '../io/flc'
import { extensionOf, FORMATS, formatOf, paletteOf } from '../io/formats'
import { encodeGif } from '../io/gif'
import { encodeJpg } from '../io/jpg'
import { encodePcx } from '../io/pcx'
import { encodeTga } from '../io/tga'
import { flattenOnto, renderPictures, type Picture, type PictureOptions } from '../io/pictures'
import { baseName } from './names'
import { ask, choices } from './forms'
import { EXPORT_KINDS, hasDocument, type Command, type CommandContext, type ExportKind, type ExportOptions } from './registry'

/** "Kareler" seçimini kare aralığına çevirir. Etiketin oynatma yönü de geçerli olur. */
export function frameChoice({ sprite, frameRange }: SpriteDocument, frames: string): PictureOptions {
  if (frames === 'selected') return frameRange
  return sprite.tags.find(({ id }) => frames === `tag:${id}`) ?? {}
}

export const frameChoices = ({ sprite }: SpriteDocument) => [
  ...choices('export.frames', ['all', 'selected']),
  ...sprite.tags.map(({ id, name }) => ({ value: `tag:${id}`, text: name })),
]

/** Büyütülmüş kareyi yazmak için tek katmanlı bir sprite'a çevirir. */
export function pictureSprite({ width, height, colors }: Picture): Sprite {
  return spriteFromPixels({ width, height, colorMode: 'rgb' }, '', (x, y) => colors[y * width + x])
}

/** Tek kareyi yazar. PNG'de boyut değişmiyorsa sprite'ın kendi renk modu ve paleti korunur. */
function encodeFrame(kind: StillKind, sprite: Sprite, frame: number, options: StillOptions): Uint8Array {
  const { scale } = options
  if (kind !== 'png') return encodeStill(kind, renderPictures(sprite, { from: frame, to: frame, scale })[0], sprite, options)
  if (scale === 1) return FORMATS.png.encode(sprite, sprite.frames[frame].id)
  const enlarged = pictureSprite(renderPictures(sprite, { from: frame, to: frame, scale })[0])
  return FORMATS.png.encode(enlarged, enlarged.frames[0].id)
}

/** Aynı adla dosya varsa sorar; yazılabilecekse true döner. */
export async function confirmBeside(
  { files, ui }: CommandContext, file: { path: string; name: string }, names: readonly string[],
): Promise<boolean> {
  const existing = await files!.existing(file, names)
  if (existing.length === 0 || !ui) return true
  return (await ui.askChoice('export.overwrite', 'export.overwrite.detail', ['export.overwrite.confirm', 'form.cancel'])) === 0
}

export const STILL_KINDS = ['png', 'jpg', 'bmp', 'tga', 'pcx'] as const
type StillKind = (typeof STILL_KINDS)[number]
type StillOptions = { readonly scale: number; readonly quality: number; readonly background: number }

export const ANIMATED_KINDS: readonly ExportKind[] = ['sequence', 'gif', 'flc']
export const OPAQUE_KINDS: readonly ExportKind[] = ['jpg', 'pcx', 'flc']

function encodeStill(
  kind: Exclude<StillKind, 'png'>, picture: Picture, sprite: Sprite, { quality, background }: StillOptions,
): Uint8Array {
  switch (kind) {
    case 'jpg':
      return encodeJpg(flattenOnto(picture, background), quality)
    case 'bmp':
      return encodeBmp(picture, paletteOf(sprite))
    case 'tga':
      return encodeTga(picture)
    case 'pcx':
      return encodePcx(flattenOnto(picture, background), paletteOf(sprite))
  }
}

export const exportCommand: Command<ExportOptions | undefined> = {
  label: 'command.file.export',
  shortcuts: ['CmdOrCtrl+Alt+Shift+S'],
  isEnabled: (context) => context.files !== null && hasDocument(context),
  async run(context, args) {
    const { workspace, files, settings, t } = context
    const document = workspace.active!
    document.commitFloating()
    const { sprite, frameIndex } = document
    const isAnimated = sprite.frames.length > 1
    const options = await ask(context, args, {
      title: 'command.file.export',
      confirm: 'export.confirm',
      fields: {
        kind: { type: 'choice', label: 'export.kind', value: isAnimated ? 'gif' : 'png', options: choices('export.kind', EXPORT_KINDS) },
        frames: { type: 'choice', label: 'export.frames', hint: 'export.frames.hint', value: 'all', options: frameChoices(document), isVisible: ({ kind }) => ANIMATED_KINDS.includes(kind as ExportKind) },
        scale: { type: 'number', label: 'export.scale', value: 1, min: 1, max: 32 },
        quality: { type: 'number', label: 'export.quality', value: settings.get().jpgQuality, min: 1, max: 100, isVisible: ({ kind }) => kind === 'jpg' },
        background: {
          type: 'color', label: 'export.background', value: parseHex(settings.get().exportBackground)!, isVisible: ({ kind }) => OPAQUE_KINDS.includes(kind as ExportKind),
        },
        loops: { type: 'checkbox', label: 'export.loops', value: true, isVisible: ({ kind }) => kind === 'gif' },
      },
    })
    if (!options) return
    const { kind, scale, loops } = options
    const { quality = settings.get().jpgQuality, background = parseHex(settings.get().exportBackground)! } = options
    const range = frameChoice(document, options.frames)
    const formats = kind === 'sequence' ? STILL_KINDS.map((id) => FORMATS[id]) : [FORMATS[kind]]
    const file = await files!.chooseSavePath(`${baseName(document, t)}.${formats[0].extensions[0]}`, formats)
    if (!file) return
    if (kind === 'gif') {
      await files!.write(file, encodeGif(renderPictures(sprite, { ...range, scale }), { loops }))
    } else if (kind === 'flc') {
      await files!.write(file, encodeFlc(renderPictures(sprite, { ...range, scale }).map((picture) => flattenOnto(picture, background))))
    } else if (kind !== 'sequence') {
      await files!.write(file, encodeFrame(kind, sprite, frameIndex, { scale, quality, background }))
    } else {
      const extension = extensionOf(file.name)
      const still = STILL_KINDS.find((id) => FORMATS[id] === formatOf(file.name)) ?? 'png'
      const { from = 0, to = sprite.frames.length - 1 } = range
      const stem = file.name.replace(/\.[^.]+$/, '')
      const digits = String(to - from + 1).length
      const names = Array.from({ length: to - from + 1 }, (_, i) => `${stem}${String(i + 1).padStart(digits, '0')}.${extension}`)
      if (!(await confirmBeside(context, file, names))) return
      for (const [i, name] of names.entries()) {
        await files!.writeBeside(file, name, encodeFrame(still, sprite, from + i, { scale, quality, background }))
      }
    }
    context.ui?.showNotice('notice.exported')
  },
}
