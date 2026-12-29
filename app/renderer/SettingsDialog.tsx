import { useEffect, useMemo, useState } from 'react'
import { ASSIGNABLE, commandName, groupCommands } from '../../commands/groups'
import { presetChoices } from '../../commands/palette'
import type { CommandId } from '../../commands/registry'
import { displayShortcut } from '../../commands/shortcuts'
import { toHex } from '../../core/hsv'
import { LANGUAGES, type Language, type MessageKey } from '../../i18n'
import {
  addShortcut, DEFAULT_SETTINGS, RANGES, removeShortcut, resetShortcuts, RIGHT_BUTTON_ACTIONS,
  shortcutsOf, WHEEL_ACTIONS, type Settings,
} from '../../settings'
import { CANVAS_KEYS, DEFAULT_CANVAS_KEYS, isModifierKey, needsModifier, type CanvasKey } from '../../settings/canvas-keys'
import { HARMONY_IDS, type Harmony } from '../../core/harmony'
import { LAYOUT_KEYS } from '../../settings/layout'
import { THEME_IDS } from '../../settings/themes'
import { AutomationPage } from './AutomationPage'
import { WorkspacePage } from './WorkspacePage'
import { Checkbox, Choice, ColorField, NumberField } from './controls'
import { Dialog } from './Dialog'
import { displayKey, keyName } from './held-keys'
import { Icon } from './icons'
import { shortcutOf } from './keyboard'
import { updateSettings, useSettings, useTranslate, useUi } from './store'

/** Her bölümün ayarları; "varsayılana döndür" yalnızca bunları sıfırlar. */
const SECTIONS = {
  general: ['language', 'historyLimit', 'recoveryInterval'],
  appearance: ['theme', 'uiScale'],
  workspace: [...LAYOUT_KEYS, 'previewAtStart'],
  canvas: [
    'showPixelGrid', 'pixelGridMinZoom', 'pixelGridColor', 'pixelGridOpacity', 'showGrid', 'gridWidth',
    'gridHeight', 'gridColor', 'gridOpacity', 'checkerSize', 'checkerLight', 'checkerDark',
  ],
  animation: [
    'loopPlayback', 'rewindOnStop', 'playbackSpeed', 'showOnionSkin', 'onionBefore', 'onionAfter', 'onionOpacity', 'onionTint',
    'onionBeforeColor', 'onionAfterColor',
  ],
  palette: ['defaultPalette', 'swatchSize', 'showShades', 'shadeCount', 'shadeHueShift', 'showHarmony', 'harmonyScheme'],
  tilemap: ['defaultTileWidth', 'defaultTileHeight', 'tileThumbSize', 'showTileGrid', 'tileGridColor', 'tileGridOpacity'],
  export: ['jpgQuality', 'exportBackground', 'showSlices', 'sheet'],
  automation: ['scriptTimeout', 'scriptShortcuts', 'disabledExtensions'],
  input: ['wheel', 'rightButton', 'middleButton', 'brushPreview', 'strokeCrossesEditors', 'pressureFloor'],
  shortcuts: ['shortcuts', 'canvasKeys'],
} as const satisfies Record<string, readonly (keyof Settings)[]>

type Section = keyof typeof SECTIONS

const PAGES: Record<Section, () => React.ReactNode> = {
  general: GeneralPage,
  appearance: AppearancePage,
  workspace: WorkspacePage,
  canvas: CanvasPage,
  animation: AnimationPage,
  palette: PalettePage,
  tilemap: TilemapPage,
  export: ExportPage,
  automation: AutomationPage,
  input: InputPage,
  shortcuts: ShortcutsPage,
}

export function SettingsDialog() {
  const t = useTranslate()
  const [section, setSection] = useState<Section>('general')
  const settings = useSettings()
  const Page = PAGES[section]

  const close = (): void => useUi.setState({ isSettingsOpen: false })
  const isDefault = SECTIONS[section].every(
    (key) => JSON.stringify(settings[key]) === JSON.stringify(DEFAULT_SETTINGS[key]),
  )
  const reset = (): void =>
    updateSettings(Object.fromEntries(SECTIONS[section].map((key) => [key, DEFAULT_SETTINGS[key]])))

  return (
    <Dialog className="settings" titleId="settings-title" onCancel={close}>
      <nav aria-label={t('settings.sections')}>
        <h2 id="settings-title">{t('settings.title')}</h2>
        {(Object.keys(SECTIONS) as Section[]).map((id) => (
          <button key={id} aria-current={id === section ? 'page' : undefined} onClick={() => setSection(id)}>
            {t(`settings.${id}`)}
          </button>
        ))}
      </nav>
      <div className="settings-content">
        <header>
          <h3>{t(`settings.${section}`)}</h3>
          <button className="icon-button" aria-label={t('settings.close')} onClick={close}>
            <Icon name="close" />
          </button>
        </header>
        <div className="settings-page" key={section}>
          <Page />
        </div>
        <footer>
          <button className="button" disabled={isDefault} onClick={reset}>
            {t('settings.resetSection')}
          </button>
        </footer>
      </div>
    </Dialog>
  )
}

function GeneralPage() {
  const t = useTranslate()
  const { language, historyLimit, recoveryInterval } = useSettings()
  return (
    <>
      <section>
        <h4>{t('settings.language')}</h4>
        <Choice<Language | 'system'>
          label={t('settings.language')}
          value={language ?? 'system'}
          options={[
            { value: 'system', label: t('settings.language.system') },
            ...(Object.keys(LANGUAGES) as Language[]).map((id) => ({ value: id, label: LANGUAGES[id] })),
          ]}
          onChange={(value) => updateSettings({ language: value === 'system' ? null : value })}
        />
      </section>
      <section>
        <NumberField
          label={t('settings.historyLimit')}
          value={historyLimit}
          range={RANGES.historyLimit}
          onChange={(value) => updateSettings({ historyLimit: value })}
        />
        <p className="muted">{t('settings.historyLimit.hint')}</p>
      </section>
      <section>
        <NumberField
          label={t('settings.recovery')}
          value={recoveryInterval}
          range={RANGES.recoveryInterval}
          onChange={(value) => updateSettings({ recoveryInterval: value })}
        />
        <p className="muted">{t('settings.recovery.hint')}</p>
      </section>
    </>
  )
}

function AppearancePage() {
  const t = useTranslate()
  const { theme, uiScale } = useSettings()
  return (
    <>
      <section>
        <h4>{t('settings.theme')}</h4>
        <div className="themes" role="radiogroup" aria-label={t('settings.theme')}>
          {THEME_IDS.map((id) => (
            <label key={id} className="theme" data-theme={id}>
              <input type="radio" name="theme" checked={id === theme} onChange={() => updateSettings({ theme: id })} />
              <span className="theme-preview" aria-hidden="true">
                <i />
                <i />
                <i />
              </span>
              {t(`theme.${id}`)}
            </label>
          ))}
        </div>
      </section>
      <section>
        <NumberField label={t('settings.uiScale')} value={uiScale} range={RANGES.uiScale} onChange={(value) => updateSettings({ uiScale: value })} />
      </section>
    </>
  )
}

function ExportPage() {
  const t = useTranslate()
  const { jpgQuality, exportBackground, showSlices } = useSettings()
  return (
    <>
      <section>
        <h4>{t('settings.export.formats')}</h4>
        <NumberField label={t('export.quality')} value={jpgQuality} range={RANGES.jpgQuality} onChange={(value) => updateSettings({ jpgQuality: value })} />
        <ColorField label={t('settings.exportBackground')} value={exportBackground} onChange={(value) => updateSettings({ exportBackground: value })} />
        <p className="muted">{t('settings.exportBackground.hint')}</p>
      </section>
      <section>
        <h4>{t('settings.export.sheet')}</h4>
        <p className="muted">{t('settings.export.sheet.hint')}</p>
        <Checkbox label={t('settings.showSlices')} checked={showSlices} onChange={(value) => updateSettings({ showSlices: value })} />
      </section>
    </>
  )
}

function TilemapPage() {
  const t = useTranslate()
  const settings = useSettings()
  const number = (key: 'defaultTileWidth' | 'defaultTileHeight' | 'tileThumbSize' | 'tileGridOpacity', label: MessageKey) => (
    <NumberField label={t(label)} value={settings[key]} range={RANGES[key]} onChange={(value) => updateSettings({ [key]: value })} />
  )
  return (
    <>
      <section>
        <h4>{t('settings.tilemap.newMap')}</h4>
        {number('defaultTileWidth', 'form.tileWidth')}
        {number('defaultTileHeight', 'form.tileHeight')}
      </section>
      <section>
        <h4>{t('settings.tilemap.panel')}</h4>
        {number('tileThumbSize', 'settings.tileThumbSize')}
        <Checkbox
          label={t('settings.showTileGrid')}
          checked={settings.showTileGrid}
          onChange={(showTileGrid) => updateSettings({ showTileGrid })}
        />
        <ColorField label={t('settings.color')} value={settings.tileGridColor} onChange={(tileGridColor) => updateSettings({ tileGridColor })} />
        {number('tileGridOpacity', 'settings.opacity')}
      </section>
    </>
  )
}

function CanvasPage() {
  const t = useTranslate()
  const settings = useSettings()
  const number = (key: keyof typeof RANGES, label: MessageKey) => (
    <NumberField
      label={t(label)}
      value={settings[key]}
      range={RANGES[key]}
      onChange={(value) => updateSettings({ [key]: value })}
    />
  )
  const color = (key: 'pixelGridColor' | 'gridColor' | 'checkerLight' | 'checkerDark', label: MessageKey) => (
    <ColorField label={t(label)} value={settings[key]} onChange={(value) => updateSettings({ [key]: value })} />
  )
  return (
    <>
      <section>
        <h4>{t('settings.pixelGrid')}</h4>
        <Checkbox
          label={t('settings.pixelGrid.show')}
          checked={settings.showPixelGrid}
          onChange={(showPixelGrid) => updateSettings({ showPixelGrid })}
        />
        {number('pixelGridMinZoom', 'settings.pixelGrid.minZoom')}
        {color('pixelGridColor', 'settings.color')}
        {number('pixelGridOpacity', 'settings.opacity')}
      </section>
      <section>
        <h4>{t('settings.grid')}</h4>
        <Checkbox
          label={t('settings.grid.show')}
          checked={settings.showGrid}
          onChange={(showGrid) => updateSettings({ showGrid })}
        />
        {number('gridWidth', 'settings.grid.width')}
        {number('gridHeight', 'settings.grid.height')}
        {color('gridColor', 'settings.color')}
        {number('gridOpacity', 'settings.opacity')}
      </section>
      <section>
        <h4>{t('settings.checker')}</h4>
        {number('checkerSize', 'settings.checker.size')}
        {color('checkerLight', 'settings.checker.light')}
        {color('checkerDark', 'settings.checker.dark')}
      </section>
    </>
  )
}

function AnimationPage() {
  const t = useTranslate()
  const settings = useSettings()
  return (
    <>
      <section>
        <h4>{t('settings.playback')}</h4>
        <Checkbox
          label={t('command.animation.toggleLoop')}
          checked={settings.loopPlayback}
          onChange={(value) => updateSettings({ loopPlayback: value })}
        />
        <Checkbox
          label={t('settings.rewindOnStop')}
          checked={settings.rewindOnStop}
          onChange={(value) => updateSettings({ rewindOnStop: value })}
        />
        <NumberField
          label={t('settings.playbackSpeed')}
          value={settings.playbackSpeed}
          range={RANGES.playbackSpeed}
          onChange={(value) => updateSettings({ playbackSpeed: value })}
        />
      </section>
      <section>
        <h4>{t('command.view.toggleOnionSkin')}</h4>
        <Checkbox
          label={t('settings.onion.show')}
          checked={settings.showOnionSkin}
          onChange={(value) => updateSettings({ showOnionSkin: value })}
        />
        <NumberField
          label={t('settings.onion.before')}
          value={settings.onionBefore}
          range={RANGES.onionBefore}
          onChange={(value) => updateSettings({ onionBefore: value })}
        />
        <NumberField
          label={t('settings.onion.after')}
          value={settings.onionAfter}
          range={RANGES.onionAfter}
          onChange={(value) => updateSettings({ onionAfter: value })}
        />
        <NumberField
          label={t('settings.opacity')}
          value={settings.onionOpacity}
          range={RANGES.onionOpacity}
          onChange={(value) => updateSettings({ onionOpacity: value })}
        />
        <Checkbox
          label={t('settings.onion.tint')}
          checked={settings.onionTint}
          onChange={(value) => updateSettings({ onionTint: value })}
        />
        <ColorField
          label={t('settings.onion.beforeColor')}
          value={settings.onionBeforeColor}
          onChange={(value) => updateSettings({ onionBeforeColor: value })}
        />
        <ColorField
          label={t('settings.onion.afterColor')}
          value={settings.onionAfterColor}
          onChange={(value) => updateSettings({ onionAfterColor: value })}
        />
      </section>
    </>
  )
}

function PalettePage() {
  const t = useTranslate()
  const { defaultPalette, swatchSize, userPalettes, showShades, shadeCount, shadeHueShift, showHarmony, harmonyScheme } = useSettings()
  const presets = presetChoices({ userPalettes })
  return (
    <>
      <section>
        <label className="form-row">
          <span>{t('settings.defaultPalette')}</span>
          <select
            value={presets.some(({ value }) => value === defaultPalette) ? defaultPalette : DEFAULT_SETTINGS.defaultPalette}
            onChange={(event) => updateSettings({ defaultPalette: event.target.value })}
          >
            {presets.map(({ value, text }) => <option key={value} value={value}>{text}</option>)}
          </select>
        </label>
        <NumberField
          label={t('settings.swatchSize')}
          value={swatchSize}
          range={RANGES.swatchSize}
          onChange={(value) => updateSettings({ swatchSize: value })}
        />
      </section>
      <section>
        <h4>{t('color.shades')}</h4>
        <Checkbox label={t('settings.showShades')} checked={showShades} onChange={(value) => updateSettings({ showShades: value })} />
        <NumberField
          label={t('settings.shadeCount')} value={shadeCount} range={RANGES.shadeCount}
          onChange={(value) => updateSettings({ shadeCount: value })}
        />
        <NumberField
          label={t('settings.shadeHueShift')} value={shadeHueShift} range={RANGES.shadeHueShift}
          onChange={(value) => updateSettings({ shadeHueShift: value })}
        />
      </section>
      <section>
        <h4>{t('color.harmony')}</h4>
        <Checkbox label={t('settings.showHarmony')} checked={showHarmony} onChange={(value) => updateSettings({ showHarmony: value })} />
        <label className="form-row">
          <span>{t('form.harmony')}</span>
          <select value={harmonyScheme} onChange={(event) => updateSettings({ harmonyScheme: event.target.value as Harmony })}>
            {HARMONY_IDS.map((id) => <option key={id} value={id}>{t(`harmony.${id}`)}</option>)}
          </select>
        </label>
      </section>
      <section>
        <h4>{t('settings.userPalettes')}</h4>
        {userPalettes.length === 0 && <p className="muted">{t('settings.userPalettes.empty')}</p>}
        <ul className="user-palettes">
          {userPalettes.map((palette) => (
            <li key={palette.name}>
              <span>{palette.name}</span>
              <span className="colors" aria-hidden="true">
                {palette.colors.slice(0, 32).map((color, index) => <i key={index} style={{ background: toHex(color) }} />)}
              </span>
              <button
                className="icon-button"
                aria-label={t('settings.userPalettes.remove', { name: palette.name })}
                title={t('settings.userPalettes.remove', { name: palette.name })}
                onClick={() => updateSettings({ userPalettes: userPalettes.filter((item) => item !== palette) })}
              >
                <Icon name="trash" />
              </button>
            </li>
          ))}
        </ul>
      </section>
    </>
  )
}

function InputPage() {
  const t = useTranslate()
  const { wheel, rightButton, middleButton, canvasKeys, brushPreview, strokeCrossesEditors, pressureFloor, userBrushes } = useSettings()
  const isMac = useUi((state) => state.isMac)
  return (
    <>
      <section>
        <h4>{t('settings.rightButton')}</h4>
        <Choice
          variant="list"
          label={t('settings.rightButton')}
          value={rightButton}
          options={RIGHT_BUTTON_ACTIONS.map((id) => ({ value: id, label: t(`settings.rightButton.${id}`) }))}
          onChange={(value) => updateSettings({ rightButton: value })}
        />
      </section>
      <section>
        <h4>{t('settings.middleButton')}</h4>
        <Choice
          variant="list"
          label={t('settings.middleButton')}
          value={middleButton}
          options={RIGHT_BUTTON_ACTIONS.map((id) => ({ value: id, label: t(`settings.rightButton.${id}`) }))}
          onChange={(value) => updateSettings({ middleButton: value })}
        />
      </section>
      <section>
        <h4>{t('settings.wheel')}</h4>
        <Choice
          variant="list"
          label={t('settings.wheel')}
          value={wheel}
          options={WHEEL_ACTIONS.map((id) => ({ value: id, label: t(`settings.wheel.${id}`) }))}
          onChange={(value) => updateSettings({ wheel: value })}
        />
        <p className="muted">{t('settings.wheel.hint', { key: displayKey(canvasKeys.zoomWheel, isMac, t) })}</p>
      </section>
      <section>
        <Checkbox
          label={t('settings.brushPreview')}
          checked={brushPreview}
          onChange={(value) => updateSettings({ brushPreview: value })}
        />
        <Checkbox
          label={t('settings.strokeCrossesEditors')}
          checked={strokeCrossesEditors}
          onChange={(value) => updateSettings({ strokeCrossesEditors: value })}
        />
        <NumberField
          label={t('settings.pressureFloor')}
          value={pressureFloor}
          range={RANGES.pressureFloor}
          onChange={(value) => updateSettings({ pressureFloor: value })}
        />
      </section>
      <section>
        <h4>{t('settings.userBrushes')}</h4>
        {userBrushes.length === 0 && <p className="muted">{t('settings.userBrushes.empty')}</p>}
        <ul className="user-palettes">
          {userBrushes.map((brush) => (
            <li key={brush.name}>
              <span>{brush.name} ({brush.width}×{brush.height})</span>
              <button
                className="icon-button"
                aria-label={t('settings.userBrushes.remove', { name: brush.name })}
                title={t('settings.userBrushes.remove', { name: brush.name })}
                onClick={() => updateSettings({ userBrushes: userBrushes.filter((item) => item !== brush) })}
              >
                <Icon name="trash" />
              </button>
            </li>
          ))}
        </ul>
      </section>
    </>
  )
}

const isCanvasKey = (id: string): id is CanvasKey => Object.hasOwn(DEFAULT_CANVAS_KEYS, id)

function ShortcutsPage() {
  const t = useTranslate()
  const isMac = useUi((state) => state.isMac)
  const { shortcuts: overrides, canvasKeys } = useSettings()
  const [query, setQuery] = useState('')
  const [recording, setRecording] = useState<CommandId | CanvasKey | null>(null)
  const [notice, setNotice] = useState('')

  const nameOf = (id: CommandId): string => commandName(id, t)

  useEffect(() => {
    if (!recording) return
    const record = (event: KeyboardEvent): void => {
      event.preventDefault()
      event.stopPropagation()
      if (event.key === 'Escape') return setRecording(null)
      if (isCanvasKey(recording)) {
        const name = keyName(event)
        if (!name) return
        if (needsModifier(recording) && !isModifierKey(name)) return setNotice(t('settings.shortcuts.modifierOnly'))
        updateSettings({ canvasKeys: { ...useSettings.getState().canvasKeys, [recording]: name } })
        return setRecording(null)
      }
      const shortcut = shortcutOf(event)
      if (!shortcut) return
      const result = addShortcut(useSettings.getState().shortcuts, recording, shortcut)
      updateSettings({ shortcuts: result.overrides })
      setRecording(null)
      setNotice(
        result.takenFrom.length === 0
          ? ''
          : t('settings.shortcuts.taken', {
              shortcut: displayShortcut(shortcut, isMac),
              command: nameOf(recording),
              from: result.takenFrom.map(nameOf).join(', '),
            }),
      )
    }
    const stop = (): void => setRecording(null)
    // Esc yalnızca kaydı iptal etsin, ayarlar penceresini kapatmasın.
    window.addEventListener('keydown', record, { capture: true })
    window.addEventListener('pointerdown', stop)
    return () => {
      window.removeEventListener('keydown', record, { capture: true })
      window.removeEventListener('pointerdown', stop)
    }
  }, [recording, isMac, t])

  const visible = useMemo(() => {
    const wanted = query.trim().toLocaleLowerCase()
    return ASSIGNABLE.filter((id) =>
      [nameOf(id), ...shortcutsOf(id, overrides).map((item) => displayShortcut(item, isMac))].some((text) =>
        text.toLocaleLowerCase().includes(wanted),
      ),
    )
  }, [query, overrides, isMac, t])

  const wanted = query.trim().toLocaleLowerCase()
  const visibleKeys = CANVAS_KEYS.filter((id) =>
    [t(`canvasKey.${id}`), displayKey(canvasKeys[id], isMac, t)].some((text) => text.toLocaleLowerCase().includes(wanted)))

  const startRecording = (id: CommandId | CanvasKey): void => {
    setNotice('')
    setRecording(id)
  }

  const keyRow = (id: CanvasKey) => {
    const name = t(`canvasKey.${id}`)
    const change = (key: string): void => updateSettings({ canvasKeys: { ...canvasKeys, [id]: key } })
    return (
      <li key={id}>
        <span>{name}</span>
        <span className="keys">
          {recording === id ? <em>{t('settings.shortcuts.press')}</em> : canvasKeys[id] && (
            <button
              className="key" onClick={() => change('')}
              title={t('settings.shortcuts.remove', { command: name, shortcut: displayKey(canvasKeys[id], isMac, t) })}
              aria-label={t('settings.shortcuts.remove', { command: name, shortcut: displayKey(canvasKeys[id], isMac, t) })}
            >
              {displayKey(canvasKeys[id], isMac, t)}
              <Icon name="close" />
            </button>
          )}
          <button
            className="icon-button" aria-label={t('settings.shortcuts.change', { command: name })} title={t('settings.shortcuts.change', { command: name })}
            onClick={() => startRecording(id)}
          >
            <Icon name="pencil" />
          </button>
          <button
            className="icon-button"
            style={{ visibility: canvasKeys[id] === DEFAULT_CANVAS_KEYS[id] ? 'hidden' : 'visible' }}
            aria-label={t('settings.shortcuts.reset', { command: name })}
            title={t('settings.shortcuts.reset', { command: name })}
            onClick={() => change(DEFAULT_CANVAS_KEYS[id])}
          >
            <Icon name="reset" />
          </button>
        </span>
      </li>
    )
  }

  const row = (id: CommandId) => (
    <li key={id}>
      <span>{nameOf(id)}</span>
      <span className="keys">
        {recording === id ? (
          <em>{t('settings.shortcuts.press')}</em>
        ) : (
          shortcutsOf(id, overrides).map((shortcut) => {
            const shown = displayShortcut(shortcut, isMac)
            return (
              <button
                key={shortcut}
                className="key"
                title={t('settings.shortcuts.remove', { command: nameOf(id), shortcut: shown })}
                aria-label={t('settings.shortcuts.remove', { command: nameOf(id), shortcut: shown })}
                onClick={() => updateSettings({ shortcuts: removeShortcut(overrides, id, shortcut) })}
              >
                {shown}
                <Icon name="close" />
              </button>
            )
          })
        )}
        <button
          className="icon-button"
          aria-label={t('settings.shortcuts.add', { command: nameOf(id) })}
          title={t('settings.shortcuts.add', { command: nameOf(id) })}
          onClick={() => startRecording(id)}
        >
          <Icon name="plus" />
        </button>
        <button
          className="icon-button"
          style={{ visibility: overrides[id] ? 'visible' : 'hidden' }}
          aria-label={t('settings.shortcuts.reset', { command: nameOf(id) })}
          title={t('settings.shortcuts.reset', { command: nameOf(id) })}
          onClick={() => updateSettings({ shortcuts: resetShortcuts(overrides, id) })}
        >
          <Icon name="reset" />
        </button>
      </span>
    </li>
  )

  return (
    <>
      <input
        type="search"
        className="search"
        placeholder={t('settings.shortcuts.search')}
        aria-label={t('settings.shortcuts.search')}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      <p className="notice" role="status">{notice}</p>
      {groupCommands(visible).map(({ title, ids }) => (
        <section key={title}>
          <h4>{t(title)}</h4>
          <ul className="shortcuts">{ids.map(row)}</ul>
        </section>
      ))}
      {visible.length + visibleKeys.length === 0 && <p className="muted">{t('settings.shortcuts.empty')}</p>}
      {visibleKeys.length > 0 && (
        <section>
          <h4>{t('settings.shortcuts.held')}</h4>
          <p className="muted">{t('settings.shortcuts.held.hint')}</p>
          <ul className="shortcuts">{visibleKeys.map(keyRow)}</ul>
        </section>
      )}
    </>
  )
}
