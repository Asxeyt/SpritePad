import { useRef, useState, type WheelEvent } from 'react'
import { documentName } from '../../commands/names'
import type { SpriteDocument } from '../../core/workspace'
import { openContextMenu, type ContextItem } from './ContextMenu'
import { PanelsButton } from './DockArea'
import { dragDocument } from './document-drag'
import { Icon } from './icons'
import { runCommand, useTranslate, workspace } from './store'
import { PANE_SIDES } from '../../core/panes'

const NEW_ITEMS: readonly ContextItem[] = [{ id: 'file.new' }, { id: 'file.open' }, { id: 'file.reopenClosed' }]

/** Sağ tıklanan sayfa önce etkinleştiği için bütün komutlar ona uygulanır. */
const TAB_ITEMS: readonly ContextItem[] = [
  ...NEW_ITEMS,
  'separator',
  { id: 'file.rename' }, { id: 'file.duplicate' }, { id: 'file.moveLeft' }, { id: 'file.moveRight' },
  'separator',
  { id: 'sprite.size' }, { id: 'sprite.canvasSize' }, { id: 'sprite.crop' }, { id: 'sprite.trim' }, { id: 'sprite.colorMode' }, { id: 'sprite.harmony' },
  { id: 'sprite.rotateRight' }, { id: 'sprite.flipHorizontal' }, { id: 'sprite.flipVertical' },
  'separator',
  { id: 'file.save' }, { id: 'file.saveAs' }, { id: 'file.export' },
  'separator',
  { id: 'file.close' }, { id: 'file.closeOthers' },
]

export function SettingsButton() {
  const t = useTranslate()
  const name = t('command.app.settings').replace('…', '')
  return (
    <button className="icon-button settings-button" aria-label={name} title={name} onClick={() => runCommand('app.settings')}>
      <Icon name="gear" />
    </button>
  )
}

export function DocumentTabs() {
  const t = useTranslate()
  const list = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<{ id: number; target: number } | null>(null)

  /** İmlecin altındaki sıra: sekmenin ortası geçilince bir sonraki. */
  const targetAt = (x: number): number =>
    [...list.current!.querySelectorAll('.tab')].filter((tab) => {
      const { left, width } = tab.getBoundingClientRect()
      return x > left + width / 2
    }).length

  const grab = (event: React.PointerEvent, { id }: SpriteDocument, name: string): void => {
    let target = -1
    dragDocument(event, id, name, {
      onMove(x) {
        if (x === null) return setDrag(null)
        const box = list.current!.getBoundingClientRect()
        // Sığmayan sekmelere ulaşmak için kenarda liste kayar.
        if (x < box.left + 24) list.current!.scrollLeft -= 12
        if (x > box.right - 24) list.current!.scrollLeft += 12
        target = targetAt(x)
        setDrag({ id, target })
      },
      onDrop: () => workspace.move(id, target),
    })
  }
  const dropClass = (index: number): string | false => {
    if (!drag) return false
    if (drag.target === index) return 'drop-before'
    return drag.target === index + 1 && index === workspace.documents.length - 1 && 'drop-after'
  }

  return (
    <nav className="tabs" aria-label={t('document.tabs')} onContextMenu={(event) => openContextMenu(event, NEW_ITEMS)}>
      <SettingsButton />
      <PanelsButton />
      <div
        ref={list} className="tab-list"
        onWheel={(event: WheelEvent) => (list.current!.scrollLeft += event.deltaX || event.deltaY)}
      >
        {workspace.documents.map((item, index) => {
          const name = documentName(item, t)
          const isActive = item === workspace.active
          return (
            <div
              key={item.id}
              className={['tab', isActive && 'active', drag?.id === item.id && 'dragged', dropClass(index)].filter(Boolean).join(' ')}
              onContextMenu={(event) => {
                event.stopPropagation()
                workspace.activate(item.id)
                openContextMenu(event, [
                  ...PANE_SIDES.map((side): ContextItem => ({ id: 'view.placeBeside', args: { side }, label: t(`editors.place.${side}`) })),
                  { id: 'view.tileDocuments' }, { id: 'view.singleEditor' },
                  'separator',
                  ...TAB_ITEMS,
                ])
              }}
              onAuxClick={(event) => {
                if (event.button === 1) runCommand('file.close', { documentId: item.id })
              }}
            >
              <button
                className="tab-name"
                aria-current={isActive ? 'page' : undefined}
                title={[item.file?.path, t('document.tabHint')].filter(Boolean).join('\n')}
                onPointerDown={(event) => grab(event, item, name)}
                onClick={() => workspace.activate(item.id)}
              >
                {name}
                {item.isModified && (
                  <span className="modified" role="img" aria-label={t('document.modified')} title={t('document.modified')} />
                )}
              </button>
              <button
                className="icon-button small"
                aria-label={t('document.close', { name })}
                onClick={() => runCommand('file.close', { documentId: item.id })}
              >
                <Icon name="close" />
              </button>
            </div>
          )
        })}
      </div>
      <button className="icon-button" aria-label={t('document.new')} title={t('document.new')} onClick={() => runCommand('file.new')}>
        <Icon name="plus" />
      </button>
    </nav>
  )
}
