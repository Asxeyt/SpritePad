import { useLayoutEffect, useRef, type KeyboardEvent } from 'react'
import { commandName } from '../../commands/groups'
import type { CommandId } from '../../commands/registry'
import { displayShortcut } from '../../commands/shortcuts'
import { shortcutsOf } from '../../settings'
import { canRun, runCommand, useSettings, useTranslate, useUi } from './store'

export type ContextItem = 'separator' | { readonly id: CommandId; readonly args?: unknown; readonly label?: string; readonly isChecked?: boolean }

export interface ContextMenuState {
  readonly x: number
  readonly y: number
  readonly items: readonly ContextItem[]
}

export function openContextMenu(event: { preventDefault(): void; clientX: number; clientY: number }, items: readonly ContextItem[]): void {
  event.preventDefault()
  useUi.setState({ contextMenu: { x: event.clientX, y: event.clientY, items } })
}

/** Sağ tıklanan yerde açılan komut listesi. */
export function ContextMenu({ menu: { x, y, items } }: { menu: ContextMenuState }) {
  const t = useTranslate()
  const isMac = useUi((state) => state.isMac)
  const shortcuts = useSettings((settings) => settings.shortcuts)
  const list = useRef<HTMLDivElement>(null)
  const close = (): void => useUi.setState({ contextMenu: null })

  useLayoutEffect(() => {
    const element = list.current!
    const { offsetWidth, offsetHeight } = element
    element.style.left = `${Math.max(4, Math.min(x, innerWidth - offsetWidth - 4))}px`
    element.style.top = `${Math.max(4, Math.min(y, innerHeight - offsetHeight - 4))}px`
    const previous = document.activeElement
    element.focus()
    const controller = new AbortController()
    const { signal } = controller
    window.addEventListener('pointerdown', (event) => {
      if (!element.contains(event.target as Node)) close()
    }, { signal, capture: true })
    window.addEventListener('blur', close, { signal })
    window.addEventListener('resize', close, { signal })
    return () => {
      controller.abort()
      if (previous instanceof HTMLElement && element.contains(document.activeElement)) previous.focus()
    }
  }, [x, y, items])

  const moveFocus = (event: KeyboardEvent): void => {
    event.stopPropagation()
    if (event.key === 'Escape' || event.key === 'Tab') {
      event.preventDefault()
      return close()
    }
    const buttons = [...list.current!.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')]
    const current = buttons.indexOf(document.activeElement as HTMLButtonElement)
    const next = {
      ArrowDown: (current + 1) % buttons.length, ArrowUp: (current <= 0 ? buttons.length : current) - 1, Home: 0, End: buttons.length - 1,
    }[event.key]
    if (next === undefined) return
    event.preventDefault()
    buttons[next]?.focus()
  }

  return (
    <div ref={list} className="context-menu" role="menu" tabIndex={-1} onKeyDown={moveFocus} onContextMenu={(event) => event.preventDefault()}>
      {items.map((item, index) => {
        if (item === 'separator') return <hr key={index} />
        const [shortcut] = shortcutsOf(item.id, shortcuts)
        return (
          <button
            key={index}
            role={item.isChecked === undefined ? 'menuitem' : 'menuitemcheckbox'}
            aria-checked={item.isChecked}
            disabled={!canRun(item.id)}
            onClick={() => {
              close()
              runCommand(item.id, item.args)
            }}
          >
            <span>{item.label ?? commandName(item.id, t)}</span>
            {shortcut && !item.args && <kbd>{displayShortcut(shortcut, isMac)}</kbd>}
          </button>
        )
      })}
    </div>
  )
}
