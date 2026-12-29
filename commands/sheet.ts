import { strToU8 } from 'fflate'
import { flattenLayers } from '../core/compose'
import { rgba } from '../core/color'
import { PixelImage } from '../core/image'
import {
  addFrame, createSprite, emptyPixel, getCel, getImage, putCel, setFrameDuration, spriteBounds, spriteFromPixels, type Sprite,
} from '../core/sprite'
import type { SpriteDocument } from '../core/workspace'
import { UserError } from '../i18n/user-error'
import { decodeFile, FORMATS } from '../io/formats'
import {
  buildSheet, DATA_FORMATS, gridCells, sheetData, SHEET_LAYOUTS, SHEET_SPLITS, type Sheet, type SheetGrid,
  type SheetOptions, type SheetSettings,
} from '../io/sheet'
import { confirmBeside, frameChoice, frameChoices, pictureSprite } from './export'
import { baseName } from './names'
import { ask, choices, type FormValues } from './forms'
import { hasDocument, type CommandContext, type CommandGroup } from './registry'

export interface SheetExport extends SheetSettings {
  /** 'all', 'selected' veya 'tag:kimlik' */
  readonly frames: string
  /** Açık bütün sprite'lar tek resimde toplanır. */
  readonly allOpen: boolean
}

const MAX_SHEET = 16384

function makeSheet({ workspace, t }: CommandContext, options: SheetExport): Sheet {
  const active = workspace.active!
  const documents = options.allOpen ? workspace.documents : [active]
  const sources = documents.map((document) => ({
    sprite: document.sprite, name: baseName(document, t), ...(document === active && !options.allOpen && frameChoice(document, options.frames)),
  }))
  const sheet = buildSheet(sources, options, options.pattern)
  if (!sheet) throw new UserError(options.split === 'slices' ? 'error.noSlices' : 'error.emptySheet')
  const { width, height } = sheet.picture
  if (width > MAX_SHEET || height > MAX_SHEET) throw new UserError('error.tooLarge', { width, height, max: MAX_SHEET })
  return sheet
}

/** Penceredeki ayarlar değiştikçe sheet'in son hâli tuvalde görünür. */
function previewSprite(document: SpriteDocument, sheet: Sheet): Sprite {
  const { width, height, colors } = sheet.picture
  const sprite = createSprite({ width, height, colorMode: 'rgb' }, '')
  const [frame] = sprite.frames
  const placed: Sprite = {
    ...sprite, layers: [{ ...sprite.layers[0], id: document.layerId }], frames: [{ ...frame, id: document.frameId }], cels: new Map(),
  }
  return putCel(placed, document.layerId, document.frameId, {
    image: PixelImage.from(width, height, 'rgb', (x, y) => colors[y * width + x]),
  })
}

const isFramed = ({ layout }: FormValues): boolean => layout === 'rows' || layout === 'columns'

export const sheetCommands: CommandGroup<'sheet'> = {
  'sheet.export': {
    label: 'command.sheet.export',
    shortcuts: ['CmdOrCtrl+E'],
    isEnabled: (context) => context.files !== null && hasDocument(context),
    async run(context, args) {
      const { workspace, files, settings, t } = context
      const document = workspace.active!
      for (const item of workspace.documents) item.commitFloating()
      const last = settings.get().sheet
      const options = await ask(context, args, {
        title: 'command.sheet.export',
        confirm: 'export.confirm',
        fields: {
          split: {
            type: 'choice', label: 'sheet.split', value: document.sprite.slices.length === 0 && last.split === 'slices' ? 'none' : last.split,
            options: choices('sheet.split', SHEET_SPLITS),
          },
          allOpen: { type: 'checkbox', label: 'sheet.allOpen', value: false, isVisible: () => workspace.documents.length > 1 },
          frames: { type: 'choice', label: 'export.frames', value: 'all', options: frameChoices(document), isVisible: ({ allOpen }) => !allOpen },
          layout: { type: 'choice', label: 'sheet.layout', value: last.layout, options: choices('sheet.layout', SHEET_LAYOUTS) },
          perLine: { type: 'number', label: 'sheet.perLine', value: last.perLine, min: 1, max: 999, isVisible: isFramed },
          trim: { type: 'checkbox', label: 'sheet.trim', value: last.trim },
          merge: { type: 'checkbox', label: 'sheet.merge', value: last.merge },
          skipEmpty: { type: 'checkbox', label: 'sheet.skipEmpty', value: last.skipEmpty },
          powerOfTwo: { type: 'checkbox', label: 'sheet.powerOfTwo', value: last.powerOfTwo },
          extrude: { type: 'checkbox', label: 'sheet.extrude', hint: 'sheet.extrude.hint', value: last.extrude },
          border: { type: 'number', label: 'sheet.border', value: last.border, min: 0, max: 256 },
          gap: { type: 'number', label: 'sheet.gap', value: last.gap, min: 0, max: 256 },
          scale: { type: 'number', label: 'export.scale', value: last.scale, min: 1, max: 32 },
          data: { type: 'choice', label: 'sheet.data', value: last.data, options: choices('sheet.data', DATA_FORMATS) },
          pattern: { type: 'text', label: 'sheet.pattern', hint: 'sheet.pattern.hint', value: last.pattern, isVisible: ({ data }) => data !== 'none' },
        },
        preview: (values) => previewSprite(document, makeSheet(context, values)),
      })
      if (!options) return
      if (!args) {
        const { frames: _frames, allOpen: _allOpen, ...remembered } = options
        settings.set({ sheet: remembered })
      }
      const sheet = makeSheet(context, options)
      const file = await files!.chooseSavePath(`${baseName(document, t)}-sheet.png`, [FORMATS.png])
      if (!file) return
      const dataName = `${file.name.replace(/\.[^.]+$/, '')}.json`
      if (options.data !== 'none' && !(await confirmBeside(context, file, [dataName]))) return
      const image = pictureSprite(sheet.picture)
      await files!.write(file, FORMATS.png.encode(image, image.frames[0].id))
      if (options.data !== 'none') {
        const json = sheetData(sheet, options.data, file.name, 'SpritePad', '1.0', options.scale)
        await files!.writeBeside(file, dataName, strToU8(json))
      }
      context.ui?.showNotice('notice.exported')
    },
  },
  'sheet.import': {
    label: 'command.sheet.import',
    shortcuts: ['CmdOrCtrl+I'],
    isEnabled: ({ files }) => files !== null,
    async run(context) {
      const { workspace, files, t } = context
      const [opened] = await files!.open()
      if (!opened) return
      const source = decodeFile(opened.file.name, opened.bytes, t('layer.defaultName', { number: 1 }))
      const document = workspace.open(source, 'command.file.open')
      document.markUnsaved(opened.file.name.replace(/\.[^.]+$/, ''))
      const before = document.sprite
      await split(context)
      // Kullanıcı vazgeçtiyse bölünmemiş sheet açık kalmasın.
      if (document.sprite === before) workspace.close(document.id)
    },
  },
  'sheet.split': {
    label: 'command.sheet.split',
    isEnabled: hasDocument,
    run: split,
  },
}

/** Etkin sprite'ı ızgaraya göre karelere böler. */
async function split(context: CommandContext, args?: SheetGrid): Promise<void> {
  const document = context.workspace.active!
  document.commitFloating()
  const { sprite } = document
  const { width, height } = sprite
  // Tek sıralı sheet'lerde kare kenarı çoğunlukla sheet'in kısa kenarıdır.
  const side = Math.min(width, height)
  const isStrip = Math.max(width, height) % side === 0 && width !== height
  const { defaultTileWidth, defaultTileHeight } = context.settings.get()
  const number = (value: number, min: number, max: number) => ({ type: 'number', value, min, max }) as const
  const values = await ask(context, args, {
    title: 'command.sheet.split',
    fields: {
      width: { ...number(Math.min(width, isStrip ? side : defaultTileWidth), 1, width), label: 'sheet.frameWidth' },
      height: { ...number(Math.min(height, isStrip ? side : defaultTileHeight), 1, height), label: 'sheet.frameHeight' },
      x: { ...number(0, 0, width - 1), label: 'sheet.startX' },
      y: { ...number(0, 0, height - 1), label: 'sheet.startY' },
      gapX: { ...number(0, 0, width), label: 'sheet.gapX' },
      gapY: { ...number(0, 0, height), label: 'sheet.gapY' },
      order: { type: 'choice', label: 'sheet.order', value: 'rows', options: choices('sheet.order', ['rows', 'columns']) },
      skipEmpty: { type: 'checkbox', label: 'sheet.skipEmpty', value: true },
    },
    preview: (grid) => gridPreview(sprite, document, grid),
  })
  if (!values) return
  const name = context.t('layer.defaultName', { number: 1 })
  const next = splitSheet(sprite, values, name)
  document.apply('command.sheet.split', () => next, { layerId: next.layers[0].id })
  context.ui?.zoomToFit()
}

/** Bölünecek kareleri, sheet'in üzerinde dönüşümlü iki renkle gösterir. */
function gridPreview(sprite: Sprite, document: SpriteDocument, grid: SheetGrid): Sprite {
  const image = previewSprite(document, sheetOf(sprite))
  const cells = gridCells(sprite, grid)
  const colors = [rgba(255, 60, 90, 110), rgba(60, 160, 255, 110)]
  const tint = new Map<number, number>()
  cells.forEach((cell) => {
    const parity = (Math.round((cell.x - grid.x) / (grid.width + grid.gapX)) + Math.round((cell.y - grid.y) / (grid.height + grid.gapY))) & 1
    for (let y = cell.y; y < cell.y + cell.height; y++) for (let x = cell.x; x < cell.x + cell.width; x++) tint.set(y * sprite.width + x, colors[parity])
  })
  const layerId = image.nextId + sprite.nextId
  const withTint: Sprite = { ...image, layers: [...image.layers, { ...image.layers[0], id: layerId }] }
  return putCel(withTint, layerId, document.frameId, {
    image: PixelImage.from(sprite.width, sprite.height, 'rgb', (x, y) => tint.get(y * sprite.width + x) ?? 0),
  })
}

const sheetOf = (sprite: Sprite): Sheet => {
  const { width, height } = sprite
  return buildSheet([{ sprite, name: '', from: 0, to: 0 }], { ...PLAIN, layout: 'horizontal' }, '{frame}')
    ?? { picture: { width, height, colors: new Uint32Array(width * height), duration: 0 }, frames: [], tags: [], slices: [], layers: [] }
}
const PLAIN: SheetOptions = {
  layout: 'horizontal', perLine: 1, split: 'none', trim: false, merge: false, skipEmpty: false, powerOfTwo: false, border: 0, gap: 0, extrude: false, scale: 1,
}

/** Sprite'ın ilk karesini ızgaraya göre böler; renk modu ve palet korunur. */
export function splitSheet(sprite: Sprite, grid: SheetGrid, layerName: string): Sprite {
  const { sprite: flat, layerId } = flattenLayers(sprite, layerName)
  const cel = getCel(flat, layerId, flat.frames[0].id)
  const image = cel && getImage(flat, cel.imageId)
  const empty = emptyPixel(sprite)
  const pieces = gridCells(spriteBounds(sprite), grid)
    .map((cell) => PixelImage.from(cell.width, cell.height, sprite.colorMode, (x, y) =>
      image?.pixelOr(cell.x + x - cel!.x, cell.y + y - cel!.y, empty) ?? empty))
    .filter((piece) => !grid.skipEmpty || piece.contentBounds(empty) !== null)
  if (pieces.length === 0) throw new UserError('error.emptySheet')

  const { colorMode, palette, transparentIndex, pixelRatio } = sprite
  const { width, height } = grid
  let result: Sprite = {
    ...spriteFromPixels({ width, height, colorMode, palette, transparentIndex }, layerName, (x, y) => pieces[0].getPixel(x, y)), pixelRatio,
  }
  for (const piece of pieces.slice(1)) {
    const added = addFrame(result)
    result = setFrameDuration(added.sprite, 0, added.sprite.frames.length - 1, sprite.frames[0].duration)
    if (piece.contentBounds(empty)) result = putCel(result, result.layers[0].id, result.frames.at(-1)!.id, { image: piece })
  }
  return result
}
