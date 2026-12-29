import { DEFAULT_COLORS, TOOLS, type Tool } from '../core/editor'
import { THEME_IDS } from '../settings/themes'
import { brushCommands } from './brush'
import { editCommands } from './edit'
import { fileCommands } from './files'
import { frameCommands } from './frames'
import { layerCommands } from './layers'
import { hasDocument, ZOOM_PRESETS, type Command, type CommandContext, type CommandTable } from './registry'
import { colorCommands, paletteCommands } from './palette'
import { scriptCommands } from './scripts'
import { sheetCommands } from './sheet'
import { sliceCommands } from './slices'
import { spriteCommands } from './sprite'
import { tilemapCommands } from './tilemap'
import { historyCommands, workspaceCommands } from './workspace'

const hasUiDocument = (context: CommandContext): boolean => context.ui !== null && hasDocument(context)

/** Varsayılanlar pixel art programlarında yerleşmiş tuşları izler. Hepsi ayarlardan değişir. */
const TOOL_SHORTCUTS: Record<Tool, string> = {
  marquee: 'M',
  ellipseMarquee: 'Shift+M',
  lasso: 'Q',
  polygonLasso: 'Shift+Q',
  magicWand: 'W',
  move: 'V',
  pencil: 'B',
  eraser: 'E',
  eyedropper: 'I',
  bucket: 'G',
  gradient: 'Shift+G',
  curve: 'Shift+L',
  contour: 'Shift+D',
  polygon: 'Shift+D',
  spray: 'Shift+B',
  shade: 'Shift+K',
  blur: 'R',
  smudge: 'R',
  jumble: 'R',
  slice: 'Shift+C',
  replaceColor: 'K',
  line: 'L',
  rectangle: 'U',
  filledRectangle: 'U',
  ellipse: 'Shift+U',
  filledEllipse: 'Shift+U',
  hand: 'H',
}

const toolCommands = Object.fromEntries(
  TOOLS.map((tool): [string, Command<undefined>] => [
    `tool.${tool}`,
    {
      label: `tool.${tool}`,
      shortcuts: [TOOL_SHORTCUTS[tool]],
      run: ({ editor }) => editor.set({ tool }),
    },
  ]),
) as Pick<CommandTable, `tool.${Tool}`>

const zoomCommands = Object.fromEntries(
  ZOOM_PRESETS.map((zoom, index): [string, Command<undefined>] => [
    `view.zoom.${zoom}`,
    {
      label: 'command.view.zoomPreset',
      labelParams: { percent: zoom * 100 },
      shortcuts: [String(index + 1)],
      isEnabled: hasUiDocument,
      run: ({ ui }) => ui?.zoomTo(zoom),
    },
  ]),
) as Pick<CommandTable, `view.zoom.${(typeof ZOOM_PRESETS)[number]}`>

/** Paletteki sonraki veya önceki rengi seçer; saydam sırayı atlar. */
function stepPaletteColor({ workspace, editor }: CommandContext, direction: 1 | -1): void {
  const sprite = workspace.active?.sprite
  if (!sprite) return
  const colors = sprite.palette.filter((_, index) => index !== sprite.transparentIndex)
  const current = colors.indexOf(editor.get().primary)
  const next = current < 0 ? (direction > 0 ? 0 : colors.length - 1) : current + direction
  editor.set({ primary: colors[(next + colors.length) % colors.length] })
}

export const commands: CommandTable = {
  ...fileCommands,
  ...editCommands,
  ...spriteCommands,
  ...layerCommands,
  ...frameCommands,
  ...paletteCommands,
  ...colorCommands,
  ...toolCommands,
  ...brushCommands,
  ...tilemapCommands,
  ...sheetCommands,
  ...scriptCommands,
  ...sliceCommands,
  ...historyCommands,
  ...workspaceCommands,
  'color.swap': {
    label: 'command.color.swap',
    shortcuts: ['X'],
    run({ editor }) {
      const { primary, secondary } = editor.get()
      editor.set({ primary: secondary, secondary: primary })
    },
  },
  'color.reset': {
    label: 'command.color.reset',
    shortcuts: ['D'],
    run: ({ editor }) => editor.set(DEFAULT_COLORS),
  },
  'color.next': {
    label: 'command.color.next',
    shortcuts: [']'],
    isEnabled: hasDocument,
    run: (context) => stepPaletteColor(context, 1),
  },
  'color.previous': {
    label: 'command.color.previous',
    shortcuts: ['['],
    isEnabled: hasDocument,
    run: (context) => stepPaletteColor(context, -1),
  },
  'view.zoomIn': {
    label: 'command.view.zoomIn',
    shortcuts: ['CmdOrCtrl+Plus', 'CmdOrCtrl+='],
    isEnabled: hasUiDocument,
    run: ({ ui }) => ui?.zoomStep(1),
  },
  'view.zoomOut': {
    label: 'command.view.zoomOut',
    shortcuts: ['CmdOrCtrl+-'],
    isEnabled: hasUiDocument,
    run: ({ ui }) => ui?.zoomStep(-1),
  },
  'view.fit': {
    label: 'command.view.fit',
    shortcuts: ['CmdOrCtrl+0'],
    isEnabled: hasUiDocument,
    run: ({ ui }) => ui?.zoomToFit(),
  },
  ...zoomCommands,
  'view.toggleGrid': {
    label: 'command.view.toggleGrid',
    shortcuts: ["CmdOrCtrl+'"],
    run: ({ settings }) => settings.set({ showGrid: !settings.get().showGrid }),
  },
  'view.togglePixelGrid': {
    label: 'command.view.togglePixelGrid',
    shortcuts: ['CmdOrCtrl+"'],
    run: ({ settings }) => settings.set({ showPixelGrid: !settings.get().showPixelGrid }),
  },
  'view.toggleOnionSkin': {
    label: 'command.view.toggleOnionSkin',
    shortcuts: ['F3'],
    run: ({ settings }) => settings.set({ showOnionSkin: !settings.get().showOnionSkin }),
  },
  'view.togglePreview': {
    label: 'command.view.togglePreview',
    shortcuts: ['F7'],
    run: ({ settings }) => settings.set({ showPreview: !settings.get().showPreview }),
  },
  'view.toggleTileGrid': {
    label: 'command.view.toggleTileGrid',
    run: ({ settings }) => settings.set({ showTileGrid: !settings.get().showTileGrid }),
  },
  'view.toggleSlices': {
    label: 'command.view.toggleSlices',
    run: ({ settings }) => settings.set({ showSlices: !settings.get().showSlices }),
  },
  'view.toggleTiledX': {
    label: 'command.view.toggleTiledX',
    run: ({ editor }) => editor.set({ tiledX: !editor.get().tiledX }),
  },
  'view.toggleTiledY': {
    label: 'command.view.toggleTiledY',
    run: ({ editor }) => editor.set({ tiledY: !editor.get().tiledY }),
  },
  'animation.play': {
    label: 'command.animation.play',
    shortcuts: ['Enter'],
    isEnabled: (context) => hasUiDocument(context) && context.workspace.active!.sprite.frames.length > 1,
    run: ({ ui }) => ui?.togglePlayback(),
  },
  'animation.toggleLoop': {
    label: 'command.animation.toggleLoop',
    run: ({ settings }) => settings.set({ loopPlayback: !settings.get().loopPlayback }),
  },
  'app.settings': {
    label: 'command.app.settings',
    shortcuts: ['CmdOrCtrl+,', 'CmdOrCtrl+K'],
    isEnabled: ({ ui }) => ui !== null,
    run: ({ ui }) => ui?.openSettings(),
  },
  'app.nextTheme': {
    label: 'command.app.nextTheme',
    run: ({ settings }) => settings.set({ theme: THEME_IDS[(THEME_IDS.indexOf(settings.get().theme) + 1) % THEME_IDS.length] }),
  },
  'app.setLanguage': {
    label: 'command.app.setLanguage',
    run: ({ settings }, { language }) => settings.set({ language }),
  },
  'app.setTheme': {
    label: 'command.app.setTheme',
    run: ({ settings }, { theme }) => settings.set({ theme }),
  },
}
