import {
  memo, useEffect, useRef, useState, type CSSProperties, type DragEvent, type MouseEvent, type PointerEvent,
} from 'react'
import { tagColor } from '../../commands/frames'
import type { CommandId } from '../../commands/registry'
import { tagLanes } from '../../core/frames'
import {
  getCel, layerPath, MAX_FRAME_DURATION, moveLayer, setFrameDuration, updateLayer, type Layer, type LayerId, type Sprite,
} from '../../core/sprite'
import { toHex } from '../../core/hsv'
import type { SpriteDocument } from '../../core/workspace'
import { NumberField } from './controls'
import { isHeld } from './held-keys'
import { Icon, type IconName } from './icons'
import { frameShown, usePlayer } from './player'
import { canRun, runCommand, updateSettings, useSettings, useTranslate } from './store'

interface Row {
  readonly layer: Layer
  readonly depth: number
}

/** Üstteki katman ilk sırada; kapalı grupların içi atlanır. */
const rowsOf = (layers: readonly Layer[], depth = 0): Row[] =>
  layers.toReversed().flatMap((layer) => [
    { layer, depth },
    ...(layer.type === 'group' && !layer.collapsed ? rowsOf(layer.children, depth + 1) : []),
  ])

/** Satırın hücreleri: boş '.', dolu 'o', bir öncekine bağlı '-'. Metin olduğu için değişmeyen satır yeniden çizilmez. */
function cellsOf(sprite: Sprite, layer: Layer): string {
  if (layer.type === 'group') return ' '.repeat(sprite.frames.length)
  let previous: number | undefined
  return sprite.frames
    .map(({ id }) => {
      const imageId = getCel(sprite, layer.id, id)?.imageId
      const cell = imageId === undefined ? '.' : imageId === previous ? '-' : 'o'
      previous = imageId
      return cell
    })
    .join('')
}

type DropPlace = 'above' | 'below' | 'into'

/** Sürüklenen şey ve üzerinde bulunduğu yer. */
type Drag = { type: 'layer'; id: LayerId } | { type: 'cels'; offset: number } | { type: 'frames' }
type Drop =
  | { type: 'layer'; id: LayerId; place: DropPlace }
  | { type: 'cels'; id: LayerId; frame: number }
  /** Karenin önü; sondaysa kare sayısı */
  | { type: 'frames'; frame: number }

const frameOf = (target: EventTarget): number | null => {
  const text = (target as HTMLElement).closest<HTMLElement>('[data-frame]')?.dataset.frame
  return text === undefined ? null : Number(text)
}

export function Timeline({ document }: { document: SpriteDocument }) {
  const t = useTranslate()
  const { sprite, frameIndex, frameRange } = document
  const [drop, setDrop] = useState<Drop | null>(null)
  const dragged = useRef<Drag | null>(null)
  /** Hücrelerin üzerinden sürükleyerek aralık seçiliyor. */
  const isSelecting = useRef(false)
  const scroller = useRef<HTMLDivElement>(null)

  useEffect(() => {
    scroller.current?.querySelector('.timeline-row.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [document.layerId])
  useEffect(() => {
    scroller.current?.querySelector('.timeline-row.active .active-frame')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [frameIndex])

  const layerPlace = (event: DragEvent, layer: Layer): DropPlace => {
    const { top, height: rowHeight } = event.currentTarget.getBoundingClientRect()
    const position = (event.clientY - top) / rowHeight
    if (layer.type === 'group' && position > 0.25 && (position < 0.75 || !layer.collapsed)) return 'into'
    return position < 0.5 ? 'above' : 'below'
  }
  const updateDrop = (event: DragEvent, next: Drop): void => {
    event.preventDefault()
    if (JSON.stringify(next) !== JSON.stringify(drop)) setDrop(next)
  }
  const dragOverRow = (event: DragEvent, layer: Layer): void => {
    const drag = dragged.current
    if (drag?.type === 'layer' && drag.id !== layer.id) {
      updateDrop(event, { type: 'layer', id: layer.id, place: layerPlace(event, layer) })
    }
    const frame = frameOf(event.target)
    if (drag?.type === 'cels' && frame !== null && layer.type !== 'group') {
      updateDrop(event, { type: 'cels', id: layer.id, frame: Math.max(0, frame - drag.offset) })
    }
  }
  const dragOverFrames = (event: DragEvent): void => {
    const frame = frameOf(event.target)
    if (dragged.current?.type !== 'frames' || frame === null) return
    const { left, width } = (event.target as HTMLElement).getBoundingClientRect()
    updateDrop(event, { type: 'frames', frame: event.clientX > left + width / 2 ? frame + 1 : frame })
  }
  const finishDrop = (event: DragEvent): void => {
    event.preventDefault()
    const drag = dragged.current
    if (drag?.type === 'layer' && drop?.type === 'layer') {
      document.apply('command.layer.moveUp', (before) => moveLayer(before, drag.id, drop.id, drop.place), { layerId: drag.id })
    }
    if (drop?.type === 'cels') {
      runCommand('cel.move', { layerId: drop.id, frame: drop.frame, copy: isHeld('copyCel', event) })
    }
    if (drop?.type === 'frames') runCommand('frame.move', { target: drop.frame })
    endDrag()
  }
  const endDrag = (): void => {
    dragged.current = null
    setDrop(null)
  }

  /** Hücre satırının davranışı. layerId verilmezse kare numaralarıdır. */
  const cellEvents = (layerId?: LayerId) => {
    const isSelected = (frame: number): boolean =>
      (layerId ?? document.layerId) === document.layerId && frame >= frameRange.from && frame <= frameRange.to
    return {
      onPointerDown: (event: PointerEvent): void => {
        const frame = frameOf(event.target)
        if (frame === null) return
        if (event.button === 2 && isSelected(frame)) return
        if (isHeld('extendRange', event) || !isSelected(frame)) {
          isSelecting.current = event.button === 0
          document.activate({ layerId, frame, extend: isHeld('extendRange', event) })
        }
      },
      onPointerMove: (event: PointerEvent): void => {
        const frame = frameOf(event.target)
        if (event.buttons !== 1) isSelecting.current = false
        if (isSelecting.current && frame !== null && frame !== document.frameIndex) document.activate({ frame, extend: true })
      },
      onClick: (event: MouseEvent): void => {
        const frame = frameOf(event.target)
        // Seçili aralığın içine tıklamak yalnızca o kareyi bırakır; klavyeyle basış da buraya gelir.
        if (frame !== null && !isSelecting.current && !isHeld('extendRange', event)) document.activate({ layerId, frame })
        isSelecting.current = false
      },
      onDragStart: (event: DragEvent): void => {
        const frame = frameOf(event.target)
        if (isSelecting.current || frame === null) return event.preventDefault()
        event.dataTransfer.effectAllowed = 'all'
        event.dataTransfer.setData('text/plain', '')
        dragged.current = layerId === undefined ? { type: 'frames' } : { type: 'cels', offset: frame - frameRange.from }
      },
      onDragEnd: endDrag,
    }
  }
  const lanes = tagLanes(sprite.tags)

  return (
    <section className="timeline" aria-label={t('timeline.label')}>
      <TimelineTools document={document} />
      <div className="timeline-scroll" ref={scroller} role="grid" aria-label={t('timeline.label')}>
        <div className="timeline-head" role="rowgroup">
          {lanes.map((lane) => (
            <div key={lane[0].id} className="timeline-row header" role="none">
              <div className="timeline-layer" />
              <div className="timeline-cells">
                {lane.map((tag) => (
                  <button
                    key={tag.id}
                    className="tag"
                    style={{ '--from': tag.from, '--count': tag.to - tag.from + 1, '--tag': toHex(tagColor(tag)) } as CSSProperties}
                    title={`${tag.name} · ${t(`direction.${tag.direction}`)}`}
                    onClick={() => document.selectFrames(tag.from, tag.to)}
                    onDoubleClick={() => runCommand('tag.edit', { id: tag.id })}
                    onContextMenu={() => runCommand('tag.edit', { id: tag.id })}
                  >
                    {tag.name}
                  </button>
                ))}
              </div>
            </div>
          ))}
          <div className="timeline-row header" role="row">
            <div className="timeline-layer" role="columnheader">{t('timeline.layers')}</div>
            <div
              className="timeline-cells"
              role="none"
              {...cellEvents()}
              onDoubleClick={() => runCommand('frame.duration')}
              onDragOver={dragOverFrames}
              onDrop={finishDrop}
            >
              <FrameNumbers document={document} dropBefore={drop?.type === 'frames' ? drop.frame : null} />
            </div>
          </div>
        </div>
        {rowsOf(sprite.layers).map(({ layer, depth }) => (
          <div
            key={layer.id}
            role="row"
            className={[
              'timeline-row',
              layer.id === document.layerId && 'active',
              isDimmed(sprite, layer) && 'hidden-layer',
              drop?.type === 'layer' && drop.id === layer.id && `drop-${drop.place}`,
            ].filter(Boolean).join(' ')}
            onDragOver={(event) => dragOverRow(event, layer)}
            onDrop={finishDrop}
          >
            <LayerHeader
              document={document}
              layer={layer}
              depth={depth}
              onDragStart={() => (dragged.current = { type: 'layer', id: layer.id })}
              onDragEnd={endDrag}
            />
            <div
              className="timeline-cells"
              role="none"
              {...cellEvents(layer.id)}
              onDoubleClick={() => runCommand('cel.properties')}
            >
              <Cells
                cells={cellsOf(sprite, layer)}
                name={layer.name}
                active={frameIndex}
                from={layer.id === document.layerId ? frameRange.from : -1}
                to={layer.id === document.layerId ? frameRange.to : -1}
              />
              {drop?.type === 'cels' && drop.id === layer.id && (
                <div
                  className="cel-drop"
                  style={{
                    '--from': drop.frame,
                    '--count': Math.min(frameRange.to - frameRange.from + 1, sprite.frames.length - drop.frame),
                  } as CSSProperties}
                />
              )}
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}

/** Oynatma sırasında saniyede birçok kez değiştiği için tek başına yenilenir. */
function FrameNumbers({ document, dropBefore }: { document: SpriteDocument; dropBefore: number | null }) {
  const t = useTranslate()
  const shown = usePlayer(() => frameShown(document))
  const { from, to } = document.frameRange
  const { frames } = document.sprite
  return (
    <>
      {frames.map((frame, index) => (
        <button
          key={frame.id}
          data-frame={index}
          role="columnheader"
          draggable={index >= from && index <= to}
          className={index === shown ? 'frame-number active-frame' : 'frame-number'}
          data-selected={index >= from && index <= to || undefined}
          aria-label={t('timeline.frame', { number: index + 1 })}
          aria-current={index === shown ? 'true' : undefined}
          title={`${t('timeline.frame', { number: index + 1 })} · ${frame.duration} ms`}
        >
          {index + 1}
        </button>
      ))}
      {dropBefore !== null && <div className="frame-drop" style={{ '--from': dropBefore } as CSSProperties} />}
    </>
  )
}

function TimelineTools({ document }: { document: SpriteDocument }) {
  const t = useTranslate()
  const isPlaying = usePlayer(({ playing }) => playing?.document === document)
  const { loopPlayback, showOnionSkin, showPreview, playbackSpeed } = useSettings()
  const { sprite, frameIndex, frameRange } = document
  return (
    <div className="timeline-tools">
      <div className="button-row">
        {LAYER_BUTTONS.map(([id, icon]) => <CommandButton key={id} id={id} icon={icon} />)}
      </div>
      <div className="button-row">
        <CommandButton id="frame.first" icon="first" />
        <CommandButton id="frame.previous" icon="previous" />
        <CommandButton id="animation.play" icon={isPlaying ? 'pause' : 'play'} pressed={isPlaying} />
        <CommandButton id="frame.next" icon="next" />
        <CommandButton id="frame.last" icon="last" />
        <CommandButton id="animation.toggleLoop" icon="loop" pressed={loopPlayback} />
      </div>
      <div className="button-row">
        <CommandButton id="frame.duplicate" icon="frameAdd" />
        <CommandButton id="frame.newEmpty" icon="frameEmpty" />
        <CommandButton id="frame.delete" icon="frameRemove" />
        <CommandButton id="tag.new" icon="tag" />
      </div>
      <div className="button-row">
        <CommandButton id="view.toggleOnionSkin" icon="onion" pressed={showOnionSkin} />
        <CommandButton id="view.togglePreview" icon="preview" pressed={showPreview} />
      </div>
      <NumberField
        label={t('timeline.duration')}
        value={sprite.frames[frameIndex].duration}
        range={[1, MAX_FRAME_DURATION]}
        onChange={(duration) => document.apply('command.frame.duration', (before) =>
          setFrameDuration(before, frameRange.from, frameRange.to, duration))}
      />
      <label className="number-field">
        <span>{t('timeline.speed')}</span>
        <select value={playbackSpeed} onChange={(event) => updateSettings({ playbackSpeed: Number(event.target.value) })}>
          {SPEEDS.map((speed) => <option key={speed} value={speed}>{speed / 100}×</option>)}
        </select>
      </label>
    </div>
  )
}

const SPEEDS = [25, 50, 100, 150, 200, 400]

const isDimmed = (sprite: Sprite, layer: Layer): boolean =>
  layerPath(sprite.layers, layer.id).some(({ visible }) => !visible)

/** from ve to: bu satırdaki seçili aralık; seçili değilse -1. */
const Cells = memo(function Cells({ cells, name, active, from, to }: {
  cells: string
  name: string
  active: number
  from: number
  to: number
}) {
  const t = useTranslate()
  return [...cells].map((cell, index) => (
    <button
      key={index}
      data-frame={index}
      role="gridcell"
      draggable={index >= from && index <= to}
      tabIndex={-1}
      className={index === active ? 'cel active-frame' : 'cel'}
      data-kind={cell === 'o' ? 'filled' : cell === '-' ? 'linked' : cell === '.' ? 'empty' : 'none'}
      data-links-next={cells[index + 1] === '-' || undefined}
      aria-selected={index >= from && index <= to}
      aria-label={t('timeline.cel', { layer: name, number: index + 1 })}
    />
  ))
})

function LayerHeader({ document, layer, depth, onDragStart, onDragEnd }: {
  document: SpriteDocument
  layer: Layer
  depth: number
  onDragStart: () => void
  onDragEnd: () => void
}) {
  const t = useTranslate()
  const [isRenaming, setRenaming] = useState(false)
  const { id, name } = layer
  const isBackground = layer.type === 'image' && layer.background

  const rename = (next: string): void => {
    setRenaming(false)
    if (next.trim()) document.apply('command.layer.properties', (sprite) => updateLayer(sprite, id, { name: next.trim() }))
  }
  const toggleCollapsed = (): void => {
    if (layer.type !== 'group') return
    const isInside = document.layerId !== id && layerPath([layer], document.layerId).length > 0
    document.apply('command.layer.properties', (sprite) => updateLayer(sprite, id, { collapsed: !layer.collapsed }),
      !layer.collapsed && isInside ? { layerId: id } : {})
  }

  return (
    <div
      className="timeline-layer"
      role="rowheader"
      style={{ '--depth': depth, '--layer-color': layer.color === undefined ? undefined : toHex(layer.color) } as CSSProperties}
      draggable={!isRenaming && !isBackground}
      onDragStart={(event) => {
        event.dataTransfer.effectAllowed = 'move'
        event.dataTransfer.setData('text/plain', name)
        onDragStart()
      }}
      onDragEnd={onDragEnd}
      onPointerDown={() => document.activate({ layerId: id })}
      onDoubleClick={() => setRenaming(true)}
      onContextMenu={() => runCommand('layer.properties')}
    >
      <button
        className="icon-button small"
        aria-pressed={layer.visible}
        aria-label={t('timeline.show', { name })}
        title={t('timeline.show', { name })}
        onClick={() => runCommand('layer.toggleVisible', { layerId: id })}
        onDoubleClick={(event) => event.stopPropagation()}
      >
        <Icon name={layer.visible ? 'eye' : 'eyeOff'} />
      </button>
      <button
        className={layer.locked ? 'icon-button small on' : 'icon-button small'}
        aria-pressed={layer.locked}
        aria-label={t('timeline.lock', { name })}
        title={t('timeline.lock', { name })}
        onClick={() => runCommand('layer.toggleLock', { layerId: id })}
        onDoubleClick={(event) => event.stopPropagation()}
      >
        <Icon name={layer.locked ? 'lock' : 'unlock'} />
      </button>
      {layer.type === 'group' ? (
        <button
          className="icon-button small"
          aria-expanded={!layer.collapsed}
          aria-label={t(layer.collapsed ? 'timeline.expand' : 'timeline.collapse', { name })}
          onClick={toggleCollapsed}
          onDoubleClick={(event) => event.stopPropagation()}
        >
          <Icon name={layer.collapsed ? 'folder' : 'folderOpen'} />
        </button>
      ) : null}
      {isRenaming ? (
        <input
          type="text"
          className="rename"
          defaultValue={name}
          aria-label={t('form.name')}
          ref={(input) => input?.select()}
          onBlur={(event) => rename(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur()
            if (event.key !== 'Escape') return
            event.stopPropagation()
            setRenaming(false)
          }}
        />
      ) : (
        <span className={isBackground ? 'layer-name background' : 'layer-name'} title={name}>{name}</span>
      )}
      {layer.blendMode !== 'normal' && <span className="layer-info">{t(`blend.${layer.blendMode}`)}</span>}
      {layer.opacity !== 255 && (
        <span className="layer-info">{t('status.zoomValue', { percent: Math.round((layer.opacity * 100) / 255) })}</span>
      )}
    </div>
  )
}

const LAYER_BUTTONS: [CommandId, IconName][] = [
  ['layer.new', 'plus'], ['layer.newGroup', 'folder'], ['layer.duplicate', 'copy'], ['layer.moveUp', 'up'],
  ['layer.moveDown', 'down'], ['layer.mergeDown', 'merge'], ['layer.properties', 'sliders'], ['layer.delete', 'trash'],
]

export function CommandButton({ id, icon, pressed }: { id: CommandId; icon: IconName; pressed?: boolean }) {
  const t = useTranslate()
  const label = t(`command.${id}` as 'command.layer.new').replace('…', '')
  return (
    <button
      className="icon-button small"
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      disabled={!canRun(id)}
      onClick={() => runCommand(id)}
    >
      <Icon name={icon} />
    </button>
  )
}
