import { useEffect, useState } from 'react'
import { displayShortcut } from '../../commands/shortcuts'
import { commandsFor, RANGES, removeShortcut } from '../../settings'
import { Checkbox, NumberField } from './controls'
import { Icon } from './icons'
import { shortcutOf } from './keyboard'
import { isEnabled, scriptList, scriptShortcut, useScripts } from './scripts'
import { runner, scripts, showError, updateSettings, useSettings, useTranslate, useUi } from './store'

export function AutomationPage() {
  const t = useTranslate()
  const isMac = useUi((state) => state.isMac)
  const settings = useSettings()
  const state = useScripts()
  const [recording, setRecording] = useState<string | null>(null)
  const list = scriptList(state, settings)
  const { scriptShortcuts, disabledExtensions, scriptTimeout } = settings
  const attempt = (work: Promise<unknown>): void => void work.catch(showError)

  useEffect(() => {
    if (!recording) return
    const record = (event: KeyboardEvent): void => {
      event.preventDefault()
      event.stopPropagation()
      if (event.key === 'Escape') return setRecording(null)
      const shortcut = shortcutOf(event)
      if (!shortcut) return
      const current = useSettings.getState()
      // Aynı tuş iki iş yapmasın: başka betikten ve komuttan alınır.
      const others = Object.fromEntries(
        scriptList(useScripts.getState(), current).filter((item) => scriptShortcut(item, current) === shortcut).map(({ id }) => [id, '']),
      )
      updateSettings({
        scriptShortcuts: { ...current.scriptShortcuts, ...others, [recording]: shortcut },
        shortcuts: commandsFor(shortcut, current.shortcuts).reduce((before, id) => removeShortcut(before, id, shortcut), current.shortcuts),
      })
      setRecording(null)
    }
    const stop = (): void => setRecording(null)
    window.addEventListener('keydown', record, { capture: true })
    window.addEventListener('pointerdown', stop)
    return () => {
      window.removeEventListener('keydown', record, { capture: true })
      window.removeEventListener('pointerdown', stop)
    }
  }, [recording])

  const shortcutKeys = (id: string, title: string, shortcut: string | undefined) => (
    <span className="keys">
      {recording === id ? <em>{t('settings.shortcuts.press')}</em> : shortcut && (
        <button
          className="key"
          aria-label={t('settings.shortcuts.remove', { command: title, shortcut: displayShortcut(shortcut, isMac) })}
          onClick={() => updateSettings({ scriptShortcuts: { ...scriptShortcuts, [id]: '' } })}
        >
          {displayShortcut(shortcut, isMac)}
          <Icon name="close" />
        </button>
      )}
      <button className="icon-button" aria-label={t('settings.shortcuts.add', { command: title })} title={t('settings.shortcuts.add', { command: title })} onClick={() => setRecording(id)}>
        <Icon name="plus" />
      </button>
    </span>
  )

  return (
    <>
      <section>
        <h4>{t('settings.scripts')}</h4>
        {list.length === 0 && <p className="muted">{t('settings.scripts.empty')}</p>}
        <ul className="shortcuts">
          {list.map((item) => (
            <li key={item.id}>
              <span>{item.title}{item.group && <small className="muted"> {item.group}</small>}</span>
              {shortcutKeys(item.id, item.title, scriptShortcut(item, settings))}
              {item.group === null && (
                <button
                  className="icon-button" aria-label={t('settings.scripts.remove', { name: item.title })} title={t('settings.scripts.remove', { name: item.title })}
                  onClick={() => attempt(scripts.removeScript(item.id.slice('user:'.length)))}
                >
                  <Icon name="trash" />
                </button>
              )}
            </li>
          ))}
        </ul>
        <div className="settings-buttons">
          <button className="button" onClick={() => scripts.openFolder()}>{t('command.script.openFolder')}</button>
          <button className="button" onClick={() => attempt(scripts.reload())}>{t('command.script.reload')}</button>
        </div>
        <NumberField label={t('settings.scriptTimeout')} value={scriptTimeout} range={RANGES.scriptTimeout} onChange={(value) => updateSettings({ scriptTimeout: value })} />
        <p className="muted">{t('settings.scriptTimeout.hint')}</p>
      </section>
      <section>
        <h4>{t('settings.extensions')}</h4>
        {state.extensions.length + state.broken.length === 0 && <p className="muted">{t('settings.extensions.empty')}</p>}
        <ul className="extensions">
          {state.extensions.map((extension) => (
            <li key={extension.id}>
              <div>
                <Checkbox
                  label={extension.title}
                  checked={isEnabled(extension, settings)}
                  onChange={(isOn) => {
                    updateSettings({ disabledExtensions: isOn ? disabledExtensions.filter((id) => id !== extension.id) : [...disabledExtensions, extension.id] })
                    attempt(scripts.reload())
                  }}
                />
                <p className="muted">{[extension.version, extension.author, extension.description].filter(Boolean).join(' · ')}</p>
              </div>
              <RemoveExtension title={extension.title} onRemove={() => attempt(scripts.removeExtension(extension.id))} />
            </li>
          ))}
          {state.broken.map(({ id, error }) => (
            <li key={id}>
              <div>
                <strong>{id}</strong>
                <p className="muted">{t(error.key, error.params)}</p>
              </div>
              <RemoveExtension title={id} onRemove={() => attempt(scripts.removeExtension(id))} />
            </li>
          ))}
        </ul>
        <div className="settings-buttons">
          <button className="button" onClick={() => attempt(runner.run('extension.install'))}>{t('command.extension.install')}</button>
        </div>
        <p className="muted">{t('settings.extensions.hint')}</p>
      </section>
    </>
  )
}

function RemoveExtension({ title, onRemove }: { title: string; onRemove: () => void }) {
  const t = useTranslate()
  const name = t('settings.extensions.remove', { name: title })
  return (
    <button className="icon-button" aria-label={name} title={name} onClick={onRemove}>
      <Icon name="trash" />
    </button>
  )
}
