import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { historyRows, type HistoryRow } from '../../core/history-graph'
import type { SpriteDocument } from '../../core/workspace'
import { isMessageKey } from '../../i18n'
import { runCommand, useTranslate } from './store'

const ROW = 24
const LANE = 12
const x = (lane: number): number => lane * LANE + 9
const y = (row: number): number => row * ROW + ROW / 2

/** Bütün adımlar, geri alınıp bırakılan dallarla birlikte. Tıklanan adıma gidilir. */
export function HistoryPanel({ document }: { document: SpriteDocument }) {
  const t = useTranslate()
  const { history } = document
  const { current } = history
  const rows = useMemo(() => historyRows(history.root), [history, current, history.size, history.root])
  const currentRow = rows.findIndex(({ id }) => id === current.id)
  const scroller = useRef<HTMLDivElement>(null)
  const [view, setView] = useState({ top: 0, height: 600 })

  useLayoutEffect(() => {
    const element = scroller.current!
    const measure = (): void => setView({ top: element.scrollTop, height: element.clientHeight })
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  useLayoutEffect(() => {
    const element = scroller.current!
    if (currentRow * ROW < element.scrollTop) element.scrollTop = currentRow * ROW
    else if ((currentRow + 1) * ROW > element.scrollTop + element.clientHeight) element.scrollTop = (currentRow + 1) * ROW - element.clientHeight
  }, [currentRow, view.height])

  // Şu anki hâle gelene kadar yapılan adımlar; diğerleri soluk görünür.
  const path = useMemo(() => {
    const ids = new Set<number>()
    for (let node: typeof current | null = current; node; node = node.parent) ids.add(node.id)
    return ids
  }, [current])

  const first = Math.max(0, Math.floor(view.top / ROW) - 5)
  const last = Math.min(rows.length, Math.ceil((view.top + view.height) / ROW) + 5)
  const lanes = rows.reduce((most, { lane }) => Math.max(most, lane), 0) + 1
  const width = Math.min(lanes, 6) * LANE + 8
  const edge = (row: HistoryRow, index: number): string => {
    const from = rows[row.parentRow!]
    const top = y(row.parentRow!)
    return from.lane === row.lane
      ? `M${x(row.lane)} ${top}V${y(index)}`
      : `M${x(from.lane)} ${top}C${x(from.lane)} ${top + ROW * 0.7} ${x(row.lane)} ${top + ROW * 0.3} ${x(row.lane)} ${top + ROW}V${y(index)}`
  }

  return (
    <aside className="history-panel" aria-label={t('history.title')}>
      <div ref={scroller} className="history-scroll" onScroll={(event) => setView({ top: event.currentTarget.scrollTop, height: event.currentTarget.clientHeight })}>
        <div style={{ height: rows.length * ROW }}>
          <svg width={width} height={rows.length * ROW} aria-hidden="true">
            {rows.map((row, index) => row.parentRow !== null && index >= first && row.parentRow < last && (
              <path key={row.id} d={edge(row, index)} className={path.has(row.id) ? 'done' : undefined} />
            ))}
            {rows.slice(first, last).map((row, index) => (
              <circle key={row.id} cx={x(row.lane)} cy={y(first + index)} r={row.id === current.id ? 4.5 : 3} className={path.has(row.id) ? 'done' : undefined} />
            ))}
          </svg>
          {rows.slice(first, last).map(({ id, label }, index) => (
            <button
              key={id}
              className={path.has(id) ? 'done' : undefined}
              style={{ top: (first + index) * ROW, paddingLeft: width }}
              aria-current={id === current.id ? 'step' : undefined}
              onClick={() => runCommand('edit.goTo', { step: id })}
            >
              {isMessageKey(label) ? t(label).replace('…', '') : label}
            </button>
          ))}
        </div>
      </div>
      <p className="muted">{t('history.hint')}</p>
    </aside>
  )
}
