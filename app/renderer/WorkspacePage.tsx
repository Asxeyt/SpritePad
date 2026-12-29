import type { MessageKey } from '../../i18n'
import { RANGES } from '../../settings'
import { dockAt, DOCK_SIDES, findPanel, LINE_RANGE, PANELS, resizeLine } from '../../settings/dock'
import { isSameLayout, PANEL_FLAGS, workspaceChoices, type Layout } from '../../settings/layout'
import { Checkbox, Choice, NumberField } from './controls'
import { PANEL_NAMES } from './DockArea'
import { Icon } from './icons'
import { runner, showError, updateSettings, useSettings, useTranslate, useUi } from './store'

const SHOWN: readonly (readonly [keyof Layout, MessageKey])[] = [
  ['showToolbar', 'command.view.toggleToolbar'],
  ['showToolOptions', 'command.view.toggleToolOptions'],
  ['showColorPanel', 'command.view.toggleColorPanel'],
  ['showHistory', 'command.view.toggleHistory'],
  ['showTimeline', 'command.view.toggleTimeline'],
  ['showPreview', 'command.view.togglePreview'],
  ['showStatusBar', 'command.view.toggleStatusBar'],
]

export function WorkspacePage() {
  const t = useTranslate()
  const settings = useSettings()
  const { workspaces, dock, previewAtStart } = settings
  const choices = workspaceChoices(workspaces)
  const current = choices.find(({ layout }) => isSameLayout(layout, settings))
  const number = (key: 'toolbarColumns' | 'previewSize', label: MessageKey) => (
    <NumberField label={t(label)} value={settings[key]} range={RANGES[key]} onChange={(value) => updateSettings({ [key]: value })} />
  )
  const sides = DOCK_SIDES.map((side) => ({ value: side, label: t(`side.${side}`) }))
  return (
    <>
      <section>
        <h4>{t('settings.workspace.presets')}</h4>
        <ul className="workspaces">
          {choices.map(({ id, name }) => {
            const text = 'key' in name ? t(name.key) : name.text
            return (
              <li key={id}>
                <button className="button compact" aria-pressed={current?.id === id} onClick={() => void runner.run('app.setWorkspace', { id }).catch(showError)}>{text}</button>
                {'text' in name && (
                  <button
                    className="icon-button small" aria-label={t('settings.workspace.remove', { name: text })} title={t('settings.workspace.remove', { name: text })}
                    onClick={() => updateSettings({ workspaces: workspaces.filter((item) => item.name !== name.text) })}
                  >
                    <Icon name="trash" />
                  </button>
                )}
              </li>
            )
          })}
        </ul>
        <button
          className="button compact"
          onClick={() => {
            // Ad sorulurken arkada ayarlar penceresi kalmasın.
            useUi.setState({ isSettingsOpen: false })
            void runner.run('app.saveWorkspace', undefined).catch(showError)
          }}
        >
          {t('settings.workspace.save')}
        </button>
      </section>
      <section>
        <h4>{t('settings.workspace.positions')}</h4>
        <p className="muted">{t('settings.workspace.positions.hint')}</p>
        {PANELS.map((panel) => {
          const name = t(PANEL_NAMES[panel])
          const { side, line } = findPanel(dock, panel)!
          return (
            <div key={panel} className="panel-place">
              <span>{name}</span>
              <Choice label={name} value={side} options={sides} onChange={(value) => updateSettings({ dock: dockAt(dock, panel, value), ...(panel !== 'tileset' && { [PANEL_FLAGS[panel]]: true }) })} />
              <NumberField
                hideLabel label={t('settings.workspace.size', { name })} value={dock[side][line].size} range={LINE_RANGE}
                onChange={(size) => updateSettings({ dock: resizeLine(dock, side, line, size) })}
              />
            </div>
          )
        })}
        {number('toolbarColumns', 'settings.workspace.toolbarColumns')}
        {number('previewSize', 'settings.previewSize')}
      </section>
      <section>
        <h4>{t('settings.workspace.visible')}</h4>
        {SHOWN.map(([key, label]) => (
          <Checkbox key={key} label={t(label)} checked={settings[key] as boolean} onChange={(value) => updateSettings({ [key]: value })} />
        ))}
        <Checkbox label={t('settings.workspace.previewAtStart')} checked={previewAtStart} onChange={(value) => updateSettings({ previewAtStart: value })} />
      </section>
    </>
  )
}
