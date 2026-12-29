import { useState } from 'react'
import { scriptFileName } from '../../commands/scripts'
import { UserError } from '../../i18n/user-error'
import { Dialog } from './Dialog'
import { useScripts } from './scripts'
import { runner, scripts, showError, useTranslate } from './store'

/** Lua yazıp denemek için küçük pencere; menüden çalışan betiklerin yazdıkları da burada görünür. */
export function ScriptConsole({ initial }: { initial: { code: string; output: string } }) {
  const t = useTranslate()
  const [code, setCode] = useState(initial.code || `-- ${t('console.example')}\nlocal sprite = app.sprite\nif sprite then\n  print(sprite.name, sprite.width, sprite.height)\nend\n`)
  const [output, setOutput] = useState(initial.output)
  const [name, setName] = useState<string | null>(null)
  const isRunning = useScripts((state) => state.isRunning)
  const close = (): void => useScripts.setState({ console: null })

  const run = async (): Promise<void> => {
    const lines: string[] = []
    try {
      await scripts.runCode('konsol.lua', code, {}, runner.context, (line) => void lines.push(line))
      if (lines.length === 0) lines.push(t('console.done'))
    } catch (error) {
      lines.push(error instanceof UserError ? t(error.key, error.params) : String(error))
    }
    setOutput(lines.join('\n'))
  }
  const save = async (): Promise<void> => {
    if (!name?.trim()) return
    try {
      await scripts.save(scriptFileName(name), code)
      setName(null)
      setOutput(t('notice.scriptSaved'))
    } catch (error) {
      showError(error)
    }
  }

  return (
    <Dialog className="script-console" titleId="console-title" onCancel={close}>
      <h2 id="console-title">{t('command.script.console').replace('…', '')}</h2>
      <textarea
        aria-label={t('console.code')}
        value={code}
        spellCheck={false}
        autoCapitalize="off"
        onChange={(event) => setCode(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
            event.preventDefault()
            void run()
          } else if (event.key === 'Tab' && !event.shiftKey) {
            event.preventDefault()
            const { selectionStart, selectionEnd } = event.currentTarget
            event.currentTarget.setRangeText('  ', selectionStart, selectionEnd, 'end')
            setCode(event.currentTarget.value)
          }
        }}
      />
      <pre role="log" aria-label={t('console.output')}>{output}</pre>
      <div className="actions">
        {name === null ? (
          <>
            <button className="button" onClick={() => setName('')}>{t('console.save')}</button>
            <button className="button" onClick={close}>{t('console.close')}</button>
            <button className="button primary" disabled={isRunning} onClick={() => void run()}>{t('console.run')}</button>
          </>
        ) : (
          <form onSubmit={(event) => { event.preventDefault(); void save() }}>
            <input type="text" autoFocus aria-label={t('form.name')} placeholder={t('form.name')} value={name} onChange={(event) => setName(event.target.value)} />
            <button type="button" className="button" onClick={() => setName(null)}>{t('form.cancel')}</button>
            <button type="submit" className="button primary" disabled={!name.trim()}>{t('script.save')}</button>
          </form>
        )}
      </div>
    </Dialog>
  )
}
