import type { MessageKey, Translate } from '../i18n'
import { commands } from './index'
import type { CommandId } from './registry'

/** Değer isteyen komutlar tek tuşa bağlanamaz. */
const NEEDS_VALUES: readonly CommandId[] = [
  'app.setLanguage', 'app.setTheme', 'view.dockPanel', 'view.closePanel', 'view.placeBeside', 'palette.addColors', 'app.setWorkspace', 'palette.set', 'palette.move', 'edit.goTo', 'script.run', 'tile.select', 'tile.move',
]

export const ASSIGNABLE = (Object.keys(commands) as CommandId[]).filter((id) => !NEEDS_VALUES.includes(id))

/** Komut listelerinin başlıkları; komut adının ilk parçasına göre. */
const GROUPS: readonly (readonly [prefixes: readonly string[], title: MessageKey])[] = [
  [['tool', 'brush', 'symmetry'], 'menu.tools'],
  [['file', 'app', 'sheet'], 'menu.file'],
  [['edit', 'color'], 'menu.edit'],
  [['select'], 'menu.select'],
  [['view'], 'menu.view'],
  [['sprite'], 'menu.sprite'],
  [['palette'], 'menu.palette'],
  [['slice'], 'menu.slices'],
  [['layer'], 'menu.layer'],
  [['tilemap', 'tile', 'tileset'], 'settings.tilemap'],
  [['frame', 'cel', 'tag', 'animation'], 'menu.frame'],
  [['script', 'extension'], 'menu.scripts'],
]

export const groupCommands = (ids: readonly CommandId[]): { title: MessageKey; ids: CommandId[] }[] =>
  GROUPS.map(([prefixes, title]) => ({ title, ids: ids.filter((id) => prefixes.includes(id.split('.')[0])) })).filter(({ ids: list }) => list.length > 0)

/** Komutun menü dışında tek başına anlaşılan adı. */
export const commandName = (id: CommandId, t: Translate): string =>
  id.startsWith('view.zoom.') ? `${t('menu.zoom')} ${t(commands[id].label, commands[id].labelParams)}` : t(commands[id].label).replace('…', '')
