import { useMemo, useState } from 'react'
import { ASSIGNABLE, commandName, groupCommands } from '../../commands/groups'
import { displayShortcut } from '../../commands/shortcuts'
import type { Translate } from '../../i18n'
import { shortcutsOf, type RightButtonAction } from '../../settings'
import { CANVAS_KEYS } from '../../settings/canvas-keys'
import { Dialog } from './Dialog'
import { displayKey } from './held-keys'
import { Icon } from './icons'
import { useSettings, useTranslate, useUi } from './store'

/** Bütün tuşlar tek pencerede; kullanıcının değiştirdikleriyle birlikte. */
export function QuickReference() {
  const t = useTranslate()
  const isMac = useUi((state) => state.isMac)
  const { shortcuts, rightButton, middleButton, canvasKeys } = useSettings()
  const [query, setQuery] = useState('')
  const close = (): void => useUi.setState({ isReferenceOpen: false })

  const groups = useMemo(() => {
    const row = (name: string, keys: string[]) => ({ name, keys })
    return [
      ...groupCommands(ASSIGNABLE).map(({ title, ids }) => ({
        title: t(title), rows: ids.map((id) => row(commandName(id, t), shortcutsOf(id, shortcuts).map((item) => displayShortcut(item, isMac)))),
      })),
      { title: t('settings.shortcuts.held'), rows: CANVAS_KEYS.map((id) => row(t(`canvasKey.${id}`), canvasKeys[id] ? [displayKey(canvasKeys[id], isMac, t)] : [])) },
      { title: t('reference.mouse'), rows: mouseRows(t, rightButton, middleButton).map(([key, name]) => row(name, [key])) },
    ]
  }, [t, isMac, shortcuts, rightButton, middleButton, canvasKeys])

  const wanted = query.trim().toLocaleLowerCase()
  const visible = groups
    // Arama yokken yalnızca tuşu olanlar; ararken menüden ulaşılanlar da çıkar.
    .map(({ title, rows }) => ({
      title, rows: rows.filter(({ name, keys }) => (wanted ? [name, ...keys].some((text) => text.toLocaleLowerCase().includes(wanted)) : keys.length > 0)),
    }))
    .filter(({ rows }) => rows.length > 0)

  return (
    <Dialog className="reference" titleId="reference-title" onCancel={close}>
      <header>
        <h2 id="reference-title">{t('command.app.quickReference')}</h2>
        <input type="search" autoFocus placeholder={t('reference.search')} aria-label={t('reference.search')} value={query} onChange={(event) => setQuery(event.target.value)} />
        <button className="icon-button" aria-label={t('settings.close')} onClick={close}><Icon name="close" /></button>
      </header>
      <div className="reference-groups">
        {visible.map(({ title, rows }) => (
          <section key={title}>
            <h3>{title}</h3>
            <dl>
              {rows.map(({ name, keys }) => (
                <div key={name}>
                  <dt>{name}</dt>
                  <dd>{keys.map((key) => <kbd key={key}>{key}</kbd>)}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
        {visible.length === 0 && <p className="muted">{t('settings.shortcuts.empty')}</p>}
      </div>
      <p className="muted">{t('reference.hint')}</p>
    </Dialog>
  )
}

const mouseRows = (t: Translate, right: RightButtonAction, middle: RightButtonAction): [string, string][] => [
  [t('reference.wheel'), t('reference.mouse.wheel')],
  [t('reference.middle'), t(`settings.rightButton.${middle}`)],
  [t('reference.mouse.right'), t(`settings.rightButton.${right}`)],
]
