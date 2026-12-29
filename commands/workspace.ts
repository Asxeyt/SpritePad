import type { HistoryNode } from '../core/history'
import type { Sprite } from '../core/sprite'
import { dockAt, dockWith, showPanel, type PanelId } from '../settings/dock'
import { isInFront, isSameLayout, layoutOf, PANEL_FLAGS, workspaceChoices } from '../settings/layout'
import type { MessageKey } from '../i18n'
import { ask } from './forms'
import { hasDocument, type CommandContext, type CommandGroup } from './registry'

const hasEditors = (context: CommandContext): boolean => context.ui?.editors != null && hasDocument(context)
const hasSeveral = (context: CommandContext): boolean => hasEditors(context) && context.ui!.editors!.count() > 1

/** Yapılış sırasında komşu olan adım; başka bir dalda olabilir. */
function neighbour({ workspace }: CommandContext, direction: 1 | -1): number | null {
  const history = workspace.active?.history
  if (!history) return null
  let best: number | null = null
  const pending: HistoryNode<Sprite>[] = [history.root]
  for (let node = pending.pop(); node; node = pending.pop()) {
    pending.push(...node.children)
    const isBeyond = (node.id - history.current.id) * direction > 0
    if (isBeyond && (best === null || (best - node.id) * direction > 0)) best = node.id
  }
  return best
}

export const historyCommands: Pick<CommandGroup<'edit'>, 'edit.older' | 'edit.newer' | 'edit.goTo'> = {
  'edit.older': {
    label: 'command.edit.older',
    shortcuts: ['CmdOrCtrl+Alt+Z'],
    isEnabled: (context) => neighbour(context, -1) !== null,
    run: (context) => void context.workspace.active!.goTo(neighbour(context, -1)!),
  },
  'edit.newer': {
    label: 'command.edit.newer',
    shortcuts: ['CmdOrCtrl+Alt+Shift+Z'],
    isEnabled: (context) => neighbour(context, 1) !== null,
    run: (context) => void context.workspace.active!.goTo(neighbour(context, 1)!),
  },
  'edit.goTo': {
    label: 'command.edit.goTo',
    isEnabled: hasDocument,
    run: ({ workspace }, { step }) => void workspace.active!.goTo(step),
  },
}

/** Başka bir sekmenin arkasında kalan panel kapanmaz, öne gelir. */
const panel = (id: Exclude<PanelId, 'tileset'>, label: MessageKey, shortcut?: string) => ({
  label,
  ...(shortcut && { shortcuts: [shortcut] }),
  run({ settings }: CommandContext) {
    const current = settings.get()
    const isShown = isInFront(current, id)
    settings.set({ [PANEL_FLAGS[id]]: !isShown, ...(!isShown && { dock: showPanel(current.dock, id), hidePanels: false }) })
  },
})

const bar = (key: 'showToolOptions' | 'showStatusBar') => ({
  label: `command.view.${key.replace('show', 'toggle')}` as 'command.view.toggleToolbar',
  run: ({ settings }: CommandContext) => settings.set({ [key]: !settings.get()[key] }),
})

export const workspaceCommands: Pick<
  CommandGroup<'view' | 'app'>,
  | 'view.splitRight' | 'view.splitDown' | 'view.closeEditor' | 'view.placeBeside' | 'view.tileDocuments' | 'view.singleEditor' | 'view.nextEditor' | 'view.togglePanels' | 'view.toggleToolbar' | 'view.toggleToolOptions'
  | 'view.toggleColorPanel' | 'view.toggleHistory' | 'view.toggleTimeline' | 'view.dockPanel' | 'view.closePanel' | 'view.toggleStatusBar' | 'app.setWorkspace' | 'app.nextWorkspace' | 'app.saveWorkspace' | 'app.quickReference'
> = {
  'view.splitRight': {
    label: 'command.view.splitRight',
    shortcuts: ['CmdOrCtrl+Alt+Right'],
    isEnabled: hasEditors,
    run: ({ ui }) => ui!.editors!.split('row'),
  },
  'view.splitDown': {
    label: 'command.view.splitDown',
    shortcuts: ['CmdOrCtrl+Alt+Down'],
    isEnabled: hasEditors,
    run: ({ ui }) => ui!.editors!.split('column'),
  },
  'view.placeBeside': {
    label: 'command.view.placeBeside',
    isEnabled: hasEditors,
    run: ({ ui }, { side }) => ui!.editors!.place(side),
  },
  'view.tileDocuments': {
    label: 'command.view.tileDocuments',
    isEnabled: (context) => hasEditors(context) && context.workspace.documents.length > 1,
    run: ({ ui }) => ui!.editors!.tile(),
  },
  'view.singleEditor': {
    label: 'command.view.singleEditor',
    isEnabled: hasSeveral,
    run: ({ ui }) => ui!.editors!.single(),
  },
  'view.closeEditor': {
    label: 'command.view.closeEditor',
    shortcuts: ['CmdOrCtrl+Alt+W'],
    isEnabled: hasSeveral,
    run: ({ ui }) => ui!.editors!.close(),
  },
  'view.nextEditor': {
    label: 'command.view.nextEditor',
    shortcuts: ['CmdOrCtrl+Alt+E'],
    isEnabled: hasSeveral,
    run: ({ ui }) => ui!.editors!.next(),
  },
  'view.togglePanels': {
    label: 'command.view.togglePanels',
    shortcuts: ['CmdOrCtrl+F'],
    isEnabled: hasDocument,
    run({ settings, ui }) {
      const hidePanels = !settings.get().hidePanels
      settings.set({ hidePanels })
      if (hidePanels) ui?.showNotice('notice.panelsHidden')
    },
  },
  'view.toggleToolbar': panel('tools', 'command.view.toggleToolbar'),
  'view.toggleToolOptions': bar('showToolOptions'),
  'view.toggleColorPanel': panel('color', 'command.view.toggleColorPanel'),
  'view.toggleHistory': panel('history', 'command.view.toggleHistory', 'F8'),
  'view.toggleTimeline': panel('timeline', 'command.view.toggleTimeline', 'Tab'),
  'view.toggleStatusBar': bar('showStatusBar'),
  'view.dockPanel': {
    label: 'command.view.dockPanel',
    run({ settings }, { panel: id, side, with: other }) {
      const { dock } = settings.get()
      // Kapalı panelin yerini seçmek onu açar da.
      settings.set({
        dock: other ? dockWith(dock, id, other) : side ? dockAt(dock, id, side) : dock, hidePanels: false,
        ...(id !== 'tileset' && { [PANEL_FLAGS[id]]: true }),
      })
    },
  },
  'view.closePanel': {
    label: 'command.view.closePanel',
    run({ settings, ui }, { panel: id }) {
      settings.set({ [PANEL_FLAGS[id]]: false })
      ui?.showNotice('notice.panelClosed')
    },
  },
  'app.setWorkspace': {
    label: 'command.app.setWorkspace',
    run({ settings }, { id }) {
      const found = workspaceChoices(settings.get().workspaces).find((choice) => choice.id === id)
      if (found) settings.set({ ...found.layout, hidePanels: false })
    },
  },
  'app.nextWorkspace': {
    label: 'command.app.nextWorkspace',
    run({ settings }) {
      const current = settings.get()
      const choices = workspaceChoices(current.workspaces)
      const index = choices.findIndex(({ layout }) => isSameLayout(layout, current))
      settings.set({ ...choices[(index + 1) % choices.length].layout, hidePanels: false })
    },
  },
  'app.saveWorkspace': {
    label: 'command.app.saveWorkspace',
    async run(context, args) {
      const { settings, ui, t } = context
      const current = settings.get()
      const active = current.workspaces.find(({ layout }) => isSameLayout(layout, current))
      const values = await ask(context, args, {
        title: 'command.app.saveWorkspace',
        confirm: 'close.save',
        fields: { name: { type: 'text', label: 'form.name', hint: 'workspace.save.hint', value: active?.name ?? t('workspace.mine') } },
      })
      const name = values?.name.trim()
      if (!name) return
      const { workspaces } = settings.get()
      settings.set({ workspaces: [...workspaces.filter((item) => item.name !== name), { name, layout: layoutOf(settings.get()) }] })
      ui?.showNotice('notice.workspaceSaved')
    },
  },
  'app.quickReference': {
    label: 'command.app.quickReference',
    shortcuts: ['F1'],
    isEnabled: ({ ui }) => ui !== null,
    run: ({ ui }) => ui?.openReference(),
  },
}
