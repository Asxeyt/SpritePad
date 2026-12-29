import type { CommandId } from '../../commands/registry'
import { shortcutFromKey } from '../../commands/shortcuts'
import { commandsFor } from '../../settings'
import type { TextAction } from '../shared/bridge'
import { scriptList, scriptShortcut, useScripts } from './scripts'
import { canRun, isModalOpen, runCommand, useSettings, useUi } from './store'

const TEXT_ACTIONS: Record<string, TextAction> = {
  'CmdOrCtrl+Z': 'undo',
  'CmdOrCtrl+Shift+Z': 'redo',
  'CmdOrCtrl+X': 'cut',
  'CmdOrCtrl+C': 'copy',
  'CmdOrCtrl+V': 'paste',
  'CmdOrCtrl+A': 'selectAll',
}

/** Tuş basılı tutulunca tekrarlanan komutlar. */
const REPEATABLE = new Set<CommandId>([
  'edit.undo', 'edit.redo', 'brush.increase', 'brush.decrease', 'color.next', 'color.previous',
  'view.zoomIn', 'view.zoomOut', 'layer.selectAbove', 'layer.selectBelow',
  'frame.previous', 'frame.next',
])

export function isTextField(target: EventTarget | null): boolean {
  if (target instanceof HTMLInputElement) {
    return !['range', 'checkbox', 'radio', 'color', 'button'].includes(target.type)
  }
  return target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement
}

export const shortcutOf = (event: KeyboardEvent): string | null =>
  shortcutFromKey(
    {
      key: event.key,
      code: event.code,
      ctrlKey: event.ctrlKey,
      metaKey: event.metaKey,
      altKey: event.altKey,
      shiftKey: event.shiftKey,
      altGraph: event.getModifierState('AltGraph'),
    },
    useUi.getState().isMac,
  )

/** Aynı tuşu paylaşan araçlarda her basış bir sonrakini seçer. */
function nextCommand(ids: CommandId[]): CommandId {
  const current: CommandId = `tool.${useSettings.getState().editor.tool}`
  return ids[(ids.indexOf(current) + 1) % ids.length]
}

function handleKeyDown(event: KeyboardEvent): void {
  if (event.defaultPrevented || event.isComposing) return
  const shortcut = shortcutOf(event)
  if (!shortcut) return

  if (isTextField(event.target)) {
    const action = TEXT_ACTIONS[shortcut]
    if (action) {
      if (!useUi.getState().isMac) return
      event.preventDefault()
      window.bridge.editText(action)
      return
    }
    if (!/^(CmdOrCtrl|Ctrl)\+/.test(shortcut)) return
  }
  if (isModalOpen(useUi.getState())) return

  // Enter, odaktaki düğmeye basar.
  if (shortcut === 'Enter' && event.target instanceof HTMLButtonElement) return

  const script = scriptList(useScripts.getState(), useSettings.getState()).find((item) => scriptShortcut(item, useSettings.getState()) === shortcut)
  if (script) {
    event.preventDefault()
    if (!event.repeat) runCommand('script.run', { id: script.id })
    return
  }

  const ids = commandsFor(shortcut, useSettings.getState().shortcuts)
  if (ids.length === 0) return
  event.preventDefault()
  const id = nextCommand(ids)
  if ((event.repeat && !REPEATABLE.has(id)) || !canRun(id)) return
  runCommand(id)
}

export function listenToKeyboard(): () => void {
  window.addEventListener('keydown', handleKeyDown)
  return () => window.removeEventListener('keydown', handleKeyDown)
}
