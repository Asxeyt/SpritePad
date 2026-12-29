import { useState, type CSSProperties } from 'react'
import { toHex } from '../../core/hsv'
import type { SpriteDocument } from '../../core/workspace'
import type { CommandId } from '../../commands/registry'
import { isHeld } from './held-keys'
import { Icon, type IconName } from './icons'
import { canRun, runCommand, updateEditor, useSettings, useTranslate } from './store'

const ACTIONS: readonly (readonly [CommandId, IconName])[] = [
  ['palette.add', 'plus'], ['palette.remove', 'trash'], ['palette.sort', 'sort'], ['palette.preset', 'swatches'], ['palette.load', 'folder'],
]

/** Sprite'ın renkleri. Tıklamak rengi alır, Shift+tıklamak aralık seçer, sürüklemek yerini değiştirir. */
export function Palette({ document, color, isEditing, onEditingChange }: {
  document: SpriteDocument
  /** Panelde açık olan renk */
  color: number
  isEditing: boolean
  onEditingChange: (isEditing: boolean) => void
}) {
  const t = useTranslate()
  const swatchSize = useSettings((settings) => settings.swatchSize)
  const [dragged, setDragged] = useState<number | null>(null)
  const [dropAt, setDropAt] = useState<number | null>(null)
  const { sprite, paletteRange: range } = document

  const dropped = (): void => {
    if (dragged !== null && dropAt !== null) runCommand('palette.move', { from: dragged, target: dropAt })
    setDragged(null)
    setDropAt(null)
  }

  return (
    <section className="palette-panel" aria-label={t('color.palette')}>
      <header>
        <h2>{t('color.palette')}</h2>
        <button
          className="icon-button"
          aria-pressed={isEditing}
          aria-label={t('palette.edit')}
          title={t('palette.edit.hint')}
          onClick={() => onEditingChange(!isEditing)}
        >
          <Icon name="pencil" />
        </button>
        {ACTIONS.map(([id, icon]) => (
          <button
            key={id}
            className="icon-button"
            aria-label={t(`command.${id}` as 'command.palette.add').replace('…', '')}
            title={t(`command.${id}` as 'command.palette.add').replace('…', '')}
            disabled={!canRun(id)}
            onClick={() => runCommand(id)}
          >
            <Icon name={icon} />
          </button>
        ))}
      </header>
      <div className="palette" style={{ '--swatch': `${swatchSize}px` } as CSSProperties}>
        {sprite.palette.map((entry, index) =>
          index === sprite.transparentIndex ? null : (
            <button
              key={index}
              draggable
              className={dropAt === index ? 'drop' : undefined}
              aria-label={toHex(entry)}
              aria-pressed={range ? index >= range.from && index <= range.to : entry === color}
              title={`${index}: ${toHex(entry)}`}
              style={{ '--color': toHex(entry) } as CSSProperties}
              onClick={(event) => {
                const isRange = isHeld('extendRange', event)
                document.selectColors(index, isRange)
                if (!isRange) updateEditor({ primary: entry })
              }}
              onContextMenu={(event) => {
                event.preventDefault()
                // Mac'te Ctrl+tık da buraya gelir.
                updateEditor({ secondary: entry })
              }}
              onDragStart={(event) => {
                event.dataTransfer.effectAllowed = 'move'
                setDragged(index)
              }}
              onDragOver={(event) => {
                if (dragged === null) return
                event.preventDefault()
                const { left, width } = event.currentTarget.getBoundingClientRect()
                setDropAt(event.clientX > left + width / 2 ? index + 1 : index)
              }}
              onDrop={(event) => {
                event.preventDefault()
                dropped()
              }}
              onDragEnd={() => {
                setDragged(null)
                setDropAt(null)
              }}
            />
          ),
        )}
      </div>
    </section>
  )
}
