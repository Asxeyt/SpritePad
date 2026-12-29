import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { activeTileset, tileColors } from '../../commands/tilemap'
import type { CommandId } from '../../commands/registry'
import { TILEMAP_MODES, TILESET_MODES } from '../../core/tilemap'
import { tileCount, tileFlags, tileId, TILE_FLIP_DIAGONAL, TILE_FLIP_X, TILE_FLIP_Y, type Tileset } from '../../core/tileset'
import type { Sprite } from '../../core/sprite'
import type { SpriteDocument } from '../../core/workspace'
import { Choice } from './controls'
import { Icon, type IconName } from './icons'
import { canRun, runCommand, updateEditor, useEditor, useSettings, useTranslate } from './store'

const ACTIONS: readonly (readonly [CommandId, IconName])[] = [
  ['tile.add', 'plus'], ['tile.duplicate', 'copy'], ['tile.remove', 'trash'], ['tileset.import', 'folder'], ['tileset.export', 'save'],
  ['tileset.properties', 'sliders'],
]
const TURNS: readonly (readonly [CommandId, IconName])[] = [
  ['tile.flipX', 'symmetryX'], ['tile.flipY', 'symmetryY'], ['tile.rotate', 'rotate'],
]

/** Karo haritasının karoları. Tıklamak karoyu seçer, sürüklemek yerini değiştirir. */
export function TilesetPanel({ document }: { document: SpriteDocument }) {
  const t = useTranslate()
  const { tilemapMode, tilesetMode } = useEditor((editor) => editor)
  const size = useSettings((settings) => settings.tileThumbSize)
  const [dragged, setDragged] = useState<number | null>(null)
  const [dropAt, setDropAt] = useState<number | null>(null)
  const tileset = activeTileset(document)
  if (!tileset) return null
  // Çizim sürerken karolar her kıpırtıda değişmesin diye kaydedilmiş hâl gösterilir.
  const { sprite, tile } = document
  const ids = Array.from({ length: tileCount(tileset) }, (_, id) => id)

  const button = ([id, icon]: readonly [CommandId, IconName]) => {
    const name = t(`command.${id}` as 'command.tile.add').replace('…', '')
    return (
      <button key={id} className="icon-button" aria-label={name} title={name} disabled={!canRun(id)} onClick={() => runCommand(id)}>
        <Icon name={icon} />
      </button>
    )
  }
  const dropped = (): void => {
    if (dragged !== null && dropAt !== null) runCommand('tile.move', { from: dragged, target: dropAt })
    setDragged(null)
    setDropAt(null)
  }

  return (
    <aside className="tileset-panel" aria-label={t('tileset.panel')}>
      <h2>{tileset.name || t('tileset.panel')} <span className="muted">{tileset.tileWidth}×{tileset.tileHeight}</span></h2>
      <Choice
        label={t('tileset.mode')}
        value={tilemapMode}
        options={TILEMAP_MODES.map((mode) => ({ value: mode, label: t(`tileset.mode.${mode}`) }))}
        onChange={(mode) => {
          document.commitFloating()
          updateEditor({ tilemapMode: mode })
        }}
      />
      {tilemapMode === 'pixels' && (
        <label className="tileset-drawing">
          {t('tileset.drawing')}
          <select value={tilesetMode} onChange={(event) => updateEditor({ tilesetMode: event.target.value as typeof tilesetMode })}>
            {TILESET_MODES.map((mode) => <option key={mode} value={mode}>{t(`tileset.drawing.${mode}`)}</option>)}
          </select>
        </label>
      )}
      <div className="tileset-actions">{ACTIONS.map(button)}</div>
      {tilemapMode === 'tiles' && (
        <div className="tileset-current">
          <TileThumb sprite={sprite} tileset={tileset} id={tileId(tile)} flags={tileFlags(tile)} />
          {TURNS.map(button)}
        </div>
      )}
      <div className="tiles" style={{ '--tile': `${size}px`, '--ratio': tileset.tileWidth / tileset.tileHeight } as CSSProperties}>
        {ids.map((id) => {
          const name = id === 0 ? t('tileset.empty') : t('tileset.tile', { number: id - 1 + tileset.baseIndex })
          return (
            <button
              key={id}
              draggable={id !== 0}
              className={dropAt === id ? 'drop' : undefined}
              aria-label={name}
              title={name}
              aria-pressed={tilemapMode === 'tiles' && id === tileId(tile)}
              onClick={() => runCommand('tile.select', { cell: id })}
              onDragStart={(event) => {
                event.dataTransfer.effectAllowed = 'move'
                setDragged(id)
              }}
              onDragOver={(event) => {
                if (dragged === null || id === 0) return
                event.preventDefault()
                const { left, width } = event.currentTarget.getBoundingClientRect()
                setDropAt(event.clientX > left + width / 2 ? id + 1 : id)
              }}
              onDrop={(event) => {
                event.preventDefault()
                dropped()
              }}
              onDragEnd={() => {
                setDragged(null)
                setDropAt(null)
              }}
            >
              <TileThumb sprite={sprite} tileset={tileset} id={id} />
            </button>
          )
        })}
      </div>
      {ids.length === 1 && <p className="muted">{t('tileset.hint')}</p>}
    </aside>
  )
}

function TileThumb({ sprite, tileset, id, flags = 0 }: { sprite: Sprite; tileset: Tileset; id: number; flags?: number }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const { image, tileWidth, tileHeight } = tileset
  const { palette, colorMode } = sprite
  useEffect(() => {
    const data = new ImageData(new Uint8ClampedArray(tileColors(sprite, tileset, id).buffer), tileWidth, tileHeight)
    canvas.current!.getContext('2d')!.putImageData(data, 0, 0)
  }, [image, id, palette, colorMode])
  const turns = [
    flags & TILE_FLIP_X ? 'scaleX(-1)' : '', flags & TILE_FLIP_Y ? 'scaleY(-1)' : '',
    // Köşegen çevirme: en ile boy yer değiştirir.
    flags & TILE_FLIP_DIAGONAL ? 'matrix(0, 1, 1, 0, 0, 0)' : '',
  ].join(' ').trim()
  return <canvas ref={canvas} width={tileWidth} height={tileHeight} style={turns ? { transform: turns } : undefined} />
}
