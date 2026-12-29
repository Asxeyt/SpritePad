import { vi } from 'vitest'
import { commands } from '../../src/commands'
import { CommandRunner, type ClipboardPiece, type CommandContext, type CommandUi, type StateAccess } from '../../src/commands/registry'
import type { EditorState } from '../../src/core/editor'
import type { Sprite } from '../../src/core/sprite'
import { renderFrame } from '../../src/core/render'
import { Workspace } from '../../src/core/workspace'
import { translator } from '../../src/i18n'
import { DEFAULT_SETTINGS, type Settings } from '../../src/settings'

/** Sprite'ı metin olarak çizer: boş piksel '.', dolu piksel '#'. */
export function picture(sprite: Sprite): string[] {
  const colors = new Uint32Array(renderFrame(sprite, sprite.frames[0].id).buffer)
  return Array.from({ length: sprite.height }, (_, y) =>
    Array.from({ length: sprite.width }, (_, x) => (colors[y * sprite.width + x] ? '#' : '.')).join(''),
  )
}

export function fakeUi(changes: Partial<CommandUi> = {}): CommandUi {
  return {
    askNewSprite: async () => null, askForm: async () => null, askChoice: async () => 0,
    askSaveBeforeClose: async () => 'cancel', showNotice: vi.fn(), showError: vi.fn(),
    alert: async () => {}, confirm: async () => true, openConsole() {}, openReference() {}, editors: null, openSettings() {}, zoomStep() {}, zoomTo() {}, zoomToFit() {}, togglePlayback() {}, ...changes,
  }
}

export function testContext(overrides: Partial<CommandContext> = {}) {
  let settings = DEFAULT_SETTINGS
  const settingsAccess: StateAccess<Settings> = {
    get: () => settings,
    set: (patch) => (settings = { ...settings, ...patch }),
  }
  const editor: StateAccess<EditorState> = {
    get: () => settings.editor,
    set: (patch) => settingsAccess.set({ editor: { ...settings.editor, ...patch } }),
  }
  const workspace = new Workspace()
  let piece: ClipboardPiece | null = null
  const clipboard = { read: async () => piece, write: async (next: ClipboardPiece) => void (piece = next), frames: null, tiles: null }
  const context: CommandContext = {
    workspace, t: translator('tr'), settings: settingsAccess, editor, clipboard, files: null, ui: null, scripts: null, ...overrides,
  }
  return { workspace, context, editor, settings: settingsAccess, runner: new CommandRunner(commands, context) }
}
