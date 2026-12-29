import { commands } from '../../commands'
import { ZOOM_PRESETS, type CommandId } from '../../commands/registry'
import { menuAccelerator } from '../../commands/shortcuts'
import { TOOLS } from '../../core/editor'
import { LANGUAGES, type Language, type Translate } from '../../i18n'
import { shortcutsOf, type Settings } from '../../settings'
import { DOCK_SIDES, findPanel, PANELS } from '../../settings/dock'
import { isSameLayout, workspaceChoices } from '../../settings/layout'
import { THEME_IDS } from '../../settings/themes'
import { APP_NAME, type MenuItem, type MenuRole } from '../shared/bridge'
import { PANEL_NAMES } from './DockArea'
import { scriptList, scriptShortcut, useScripts } from './scripts'
import { canRun, workspace } from './store'

type Mark = { kind: 'radio' | 'checkbox'; checked: boolean }

const separator: MenuItem = { type: 'separator' }

/** Katmanlar menüsündeki onay işaretleri için etkin katman. */
const activeLayer = () => workspace.active?.layer

/** Kullanıcının betikleri doğrudan, eklentilerinkiler kendi alt menülerinde. */
function scriptItems(settings: Settings, isMac: boolean): MenuItem[] {
  const list = scriptList(useScripts.getState(), settings)
  const item = (script: (typeof list)[number]): MenuItem => ({
    type: 'command', command: 'script.run', args: { id: script.id }, label: script.title, enabled: canRun('script.run'),
    accelerator: menuAccelerator(scriptShortcut(script, settings), isMac),
  })
  const groups = [...new Set(list.map(({ group }) => group))].filter((group) => group !== null)
  const items: MenuItem[] = [
    ...list.filter(({ group }) => group === null).map(item),
    ...groups.map((group): MenuItem => ({ type: 'submenu', label: group, items: list.filter((script) => script.group === group).map(item) })),
  ]
  return items.length > 0 ? [...items, separator] : []
}

export function buildMenu(t: Translate, language: Language, settings: Settings, isMac: boolean): MenuItem[] {
  const app = { app: APP_NAME }
  const role = (name: MenuRole, label: string): MenuItem => ({ type: 'role', role: name, label })
  const submenu = (label: string, items: MenuItem[]): MenuItem => ({ type: 'submenu', label, items })
  const command = (id: CommandId, mark?: Mark): MenuItem => ({
    type: 'command',
    command: id,
    label: t(commands[id].label, commands[id].labelParams),
    accelerator: menuAccelerator(shortcutsOf(id, settings.shortcuts)[0], isMac),
    enabled: canRun(id),
    mark,
  })
  const toggle = (id: CommandId, checked: boolean): MenuItem => command(id, { kind: 'checkbox', checked })
  const choice = (id: CommandId, label: string, args: unknown, checked: boolean): MenuItem => ({
    type: 'command', command: id, args, label, enabled: canRun(id), mark: { kind: 'radio', checked },
  })

  const quit = role('quit', t('menu.quit', app))
  const appMenu = submenu(APP_NAME, [
    role('about', t('menu.about', app)),
    separator,
    command('app.settings'),
    separator,
    role('hide', t('menu.hide', app)),
    role('hideOthers', t('menu.hideOthers')),
    role('unhide', t('menu.showAll')),
    separator,
    quit,
  ])

  return [
    ...(isMac ? [appMenu] : []),
    submenu(t('menu.file'), [
      command('file.new'),
      command('file.open'),
      separator,
      command('file.save'),
      command('file.saveAs'),
      submenu(t('menu.export'), [
        command('file.export'),
        command('sheet.export'),
        command('slice.export'),
      ]),
      command('sheet.import'),
      command('file.batch'),
      separator,
      command('file.rename'),
      command('file.duplicate'),
      separator,
      command('file.close'),
      command('file.closeOthers'),
      command('file.reopenClosed'),
      ...(isMac ? [] : [separator, quit]),
    ]),
    submenu(t('menu.edit'), [
      command('edit.undo'),
      command('edit.redo'),
      command('edit.older'),
      command('edit.newer'),
      separator,
      command('edit.cut'),
      command('edit.copy'),
      command('edit.paste'),
      command('edit.delete'),
      separator,
      command('edit.fill'),
      command('edit.stroke'),
      command('edit.outline'),
      submenu(t('menu.transform'), [
        command('edit.flipHorizontal'),
        command('edit.flipVertical'),
        separator,
        command('edit.rotateRight'),
        command('edit.rotateLeft'),
        command('edit.rotate180'),
      ]),
      separator,
      command('color.swap'),
      command('color.reset'),
      command('color.next'),
      command('color.previous'),
      ...(isMac ? [] : [separator, command('app.settings')]),
    ]),
    submenu(t('menu.select'), [
      command('select.all'),
      command('select.none'),
      command('select.invert'),
      separator,
      command('select.grow'),
      command('select.shrink'),
      command('select.border'),
    ]),
    submenu(t('menu.sprite'), [
      command('sprite.colorMode'),
      command('sprite.replaceColor'),
      command('sprite.harmony'),
      submenu(t('menu.palette'), [
        command('palette.preset'),
        command('palette.savePreset'),
        command('palette.load'),
        command('palette.save'),
        command('palette.fromSprite'),
        separator,
        command('palette.add'),
        command('palette.remove'),
        command('palette.sort'),
        command('palette.ramp'),
        command('palette.cycle'),
      ]),
      separator,
      command('sprite.size'),
      command('sprite.canvasSize'),
      command('sprite.pixelRatio'),
      separator,
      command('sheet.split'),
      submenu(t('menu.slices'), [
        command('slice.new'),
        command('slice.grid'),
        command('slice.properties'),
        separator,
        command('slice.delete'),
        command('slice.deleteAll'),
        separator,
        command('slice.export'),
      ]),
      separator,
      command('sprite.crop'),
      command('sprite.trim'),
      command('sprite.center'),
      separator,
      command('sprite.rotateRight'),
      command('sprite.rotateLeft'),
      command('sprite.rotate180'),
      command('sprite.flipHorizontal'),
      command('sprite.flipVertical'),
    ]),
    submenu(t('menu.layer'), [
      command('layer.new'),
      command('layer.newGroup'),
      command('tilemap.new'),
      command('layer.newReference'),
      command('layer.reference'),
      command('layer.duplicate'),
      command('layer.delete'),
      command('layer.properties'),
      separator,
      toggle('layer.toggleVisible', activeLayer()?.visible ?? false),
      toggle('layer.toggleLock', activeLayer()?.locked ?? false),
      separator,
      command('layer.group'),
      command('layer.ungroup'),
      command('layer.moveUp'),
      command('layer.moveDown'),
      command('layer.selectAbove'),
      command('layer.selectBelow'),
      separator,
      command('layer.mergeDown'),
      command('layer.flatten'),
      submenu(t('settings.tilemap'), [
        command('tilemap.fromLayer'),
        command('tilemap.toImage'),
        command('tilemap.toggleMode'),
        separator,
        command('tile.previous'),
        command('tile.next'),
        command('tile.flipX'),
        command('tile.flipY'),
        command('tile.rotate'),
        separator,
        command('tile.add'),
        command('tile.duplicate'),
        command('tile.remove'),
        command('tileset.removeUnused'),
        separator,
        command('tileset.import'),
        command('tileset.export'),
        command('tileset.properties'),
      ]),
      separator,
      command('layer.toBackground'),
      command('layer.fromBackground'),
    ]),
    submenu(t('menu.frame'), [
      command('animation.play'),
      toggle('animation.toggleLoop', settings.loopPlayback),
      separator,
      command('frame.duplicate'),
      command('frame.duplicateLinked'),
      command('frame.newEmpty'),
      command('frame.delete'),
      command('frame.copy'),
      command('frame.paste'),
      command('frame.duration'),
      separator,
      command('frame.reverse'),
      command('frame.moveLeft'),
      command('frame.moveRight'),
      separator,
      command('frame.first'),
      command('frame.previous'),
      command('frame.next'),
      command('frame.last'),
      separator,
      submenu(t('menu.cel'), [
        command('cel.properties'),
        command('cel.link'),
        command('cel.unlink'),
        command('cel.clear'),
      ]),
      submenu(t('menu.tag'), [
        command('tag.new'),
        command('tag.edit'),
        command('tag.delete'),
      ]),
    ]),
    submenu(t('menu.tools'), [
      ...TOOLS.map((tool) =>
        command(`tool.${tool}`, { kind: 'radio', checked: settings.editor.tool === tool }),
      ),
      separator,
      command('brush.increase'),
      command('brush.decrease'),
      toggle('brush.togglePixelPerfect', settings.editor.pixelPerfect),
      command('brush.fromSelection'),
      command('brush.save'),
      separator,
      toggle('symmetry.toggleX', settings.editor.symmetryX),
      toggle('symmetry.toggleY', settings.editor.symmetryY),
      command('symmetry.center'),
    ]),
    submenu(t('menu.scripts'), [
      ...scriptItems(settings, isMac),
      command('script.runFile'),
      command('script.console'),
      command('script.record', { kind: 'checkbox', checked: useScripts.getState().recording !== null }),
      separator,
      command('script.openFolder'),
      command('script.reload'),
      command('extension.install'),
    ]),
    submenu(t('menu.view'), [
      command('view.zoomIn'),
      command('view.zoomOut'),
      command('view.fit'),
      submenu(t('menu.zoom'), ZOOM_PRESETS.map((zoom) => command(`view.zoom.${zoom}`))),
      separator,
      toggle('view.toggleGrid', settings.showGrid),
      toggle('view.togglePixelGrid', settings.showPixelGrid),
      toggle('view.toggleTileGrid', settings.showTileGrid),
      toggle('view.toggleSlices', settings.showSlices),
      toggle('view.toggleTiledX', settings.editor.tiledX),
      toggle('view.toggleTiledY', settings.editor.tiledY),
      separator,
      toggle('view.toggleOnionSkin', settings.showOnionSkin),
      separator,
      submenu(t('menu.panels'), [
        toggle('view.toggleTimeline', settings.showTimeline),
        toggle('view.togglePreview', settings.showPreview),
        toggle('view.toggleHistory', settings.showHistory),
        toggle('view.toggleColorPanel', settings.showColorPanel),
        toggle('view.toggleToolbar', settings.showToolbar),
        toggle('view.toggleToolOptions', settings.showToolOptions),
        toggle('view.toggleStatusBar', settings.showStatusBar),
        separator,
        submenu(t('menu.panelPlaces'), PANELS.map((panel) => submenu(t(PANEL_NAMES[panel]), DOCK_SIDES.map((side) =>
          choice('view.dockPanel', t(`side.${side}`), { panel, side }, findPanel(settings.dock, panel)?.side === side))))),
        toggle('view.togglePanels', settings.hidePanels),
      ]),
      submenu(t('menu.workspace'), [
        ...workspaceChoices(settings.workspaces).map(({ id, name, layout }) =>
          choice('app.setWorkspace', 'key' in name ? t(name.key) : name.text, { id }, isSameLayout(layout, settings))),
        separator,
        command('app.nextWorkspace'),
        command('app.saveWorkspace'),
      ]),
      submenu(t('menu.editors'), [
        command('view.tileDocuments'),
        command('view.singleEditor'),
        separator,
        command('view.splitRight'),
        command('view.splitDown'),
        separator,
        command('view.nextEditor'),
        command('view.closeEditor'),
      ]),
      separator,
      submenu(
        t('menu.theme'),
        [...THEME_IDS.map((theme) => choice('app.setTheme', t(`theme.${theme}`), { theme }, theme === settings.theme)), separator, command('app.nextTheme')],
      ),
      submenu(
        t('menu.language'),
        (Object.keys(LANGUAGES) as Language[]).map((id) =>
          choice('app.setLanguage', LANGUAGES[id], { language: id }, id === language),
        ),
      ),
      separator,
      role('togglefullscreen', t('menu.fullscreen')),
    ]),
    submenu(t('menu.window'), [
      command('file.next'),
      command('file.previous'),
      command('file.moveLeft'),
      command('file.moveRight'),
      separator,
      role('minimize', t('menu.minimize')),
      ...(isMac ? [role('zoom', t('menu.zoomWindow'))] : []),
    ]),
    submenu(t('menu.help'), [
      command('app.quickReference'),
      ...(isMac ? [] : [separator, role('about', t('menu.about', app))]),
    ]),
  ]
}
