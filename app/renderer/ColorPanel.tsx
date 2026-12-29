import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react'
import { alpha, blue, green, red, rgba } from '../../core/color'
import { hsvToRgb, parseHex, rgbToHsv, toHex, type Hsv } from '../../core/hsv'
import type { SpriteDocument } from '../../core/workspace'
import type { MessageKey } from '../../i18n'
import { HarmonyColors, Shades } from './ColorShades'
import { Choice, NumberField } from './controls'
import { Icon } from './icons'
import { Palette } from './Palette'
import { runCommand, updateEditor, useEditor, useTranslate } from './store'

type Slot = 'primary' | 'secondary'

const css = (color: number): string => toHex(color)

export function ColorPanel({ document }: { document: SpriteDocument }) {
  const t = useTranslate()
  const [slot, setSlot] = useState<Slot>('primary')
  const [model, setModel] = useState<'hsv' | 'rgb'>('hsv')
  const colors = useEditor((editor) => editor)
  const color = colors[slot]
  const [hsv, setHsv] = useHsv(color)

  const [isEditing, setEditing] = useState(false)
  const range = document.paletteRange
  const isSingle = range !== null && range.from === range.to
  const change = (next: number): void => {
    updateEditor({ [slot]: next })
    if (isEditing && isSingle && slot === 'primary') runCommand('palette.set', { index: range.from, color: next })
  }
  const changeHsv = (next: Hsv): void => {
    setHsv(next)
    change(hsvToRgb(next, alpha(color)))
  }
  const channels = [red(color), green(color), blue(color)]
  const changeChannel = (index: number, value: number): void => {
    const [r, g, b] = channels.with(index, value)
    change(rgba(r, g, b, alpha(color)))
  }
  const withChannel = (index: number, value: number): string => {
    const [r, g, b] = channels.with(index, value)
    return css(rgba(r, g, b))
  }

  return (
    <aside className="color-panel" aria-label={t('color.panel')}>
      <div className="color-slots">
        <div className="swatches">
          {(['secondary', 'primary'] as const).map((name) => (
            <button
              key={name}
              className={`swatch ${name}`}
              aria-label={`${t(`color.${name}`)}: ${toHex(colors[name])}`}
              title={t(`color.${name}`)}
              aria-pressed={slot === name}
              style={{ '--color': css(colors[name]) } as CSSProperties}
              onClick={() => setSlot(name)}
            />
          ))}
        </div>
        <button
          className="icon-button"
          aria-label={t('command.color.swap')}
          title={t('command.color.swap')}
          onClick={() => runCommand('color.swap')}
        >
          <Icon name="swap" />
        </button>
        <HexField color={color} onChange={change} />
      </div>

      <ColorWheel hsv={hsv} onChange={changeHsv} />

      <Choice
        label={t('newSprite.colorMode')}
        value={model}
        options={[
          { value: 'hsv', label: 'HSV' },
          { value: 'rgb', label: 'RGB' },
        ]}
        onChange={setModel}
      />
      <div className="sliders">
        {model === 'hsv' ? (
          <>
            <Slider
              label="color.hue" value={Math.round(hsv.h) % 360} max={359}
              track="linear-gradient(to right, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00)"
              onChange={(h) => changeHsv({ ...hsv, h })}
            />
            <Slider
              label="color.saturation" value={Math.round(hsv.s * 100)} max={100}
              track={gradient(hsvToRgb({ ...hsv, s: 0 }), hsvToRgb({ ...hsv, s: 1 }))}
              onChange={(s) => changeHsv({ ...hsv, s: s / 100 })}
            />
            <Slider
              label="color.value" value={Math.round(hsv.v * 100)} max={100}
              track={gradient(rgba(0, 0, 0), hsvToRgb({ ...hsv, v: 1 }))}
              onChange={(v) => changeHsv({ ...hsv, v: v / 100 })}
            />
          </>
        ) : (
          (['color.red', 'color.green', 'color.blue'] as const).map((label, index) => (
            <Slider
              key={label}
              label={label}
              value={channels[index]}
              max={255}
              track={`linear-gradient(to right, ${withChannel(index, 0)}, ${withChannel(index, 255)})`}
              onChange={(value) => changeChannel(index, value)}
            />
          ))
        )}
        <Slider
          label="color.alpha" value={alpha(color)} max={255}
          track={`${gradient(color & 0xffffff, color | 0xff000000)}, var(--checker)`}
          onChange={(a) => change(rgba(channels[0], channels[1], channels[2], a))}
        />
      </div>

      <Shades color={color} onPick={change} />
      <HarmonyColors color={color} onPick={change} />

      <Palette document={document} color={color} isEditing={isEditing} onEditingChange={setEditing} />
    </aside>
  )
}

const gradient = (from: number, to: number): string =>
  `linear-gradient(to right, ${css(from >>> 0)}, ${css(to >>> 0)})`

/**
 * Siyah, beyaz ve grilerde ton bilgisi kaybolur. Son seçilen ton burada tutulur ki
 * parlaklığı sıfıra indirip geri açınca renk kırmızıya dönmesin.
 */
function useHsv(color: number): [Hsv, (hsv: Hsv) => void] {
  const [hsv, setHsv] = useState(() => rgbToHsv(color))
  const isCurrent = hsvToRgb(hsv, alpha(color)) === color
  useEffect(() => {
    if (!isCurrent) setHsv((old) => keepHue(rgbToHsv(color), old))
  }, [color, isCurrent])
  return [isCurrent ? hsv : keepHue(rgbToHsv(color), hsv), setHsv]
}

const keepHue = (next: Hsv, old: Hsv): Hsv => (next.s === 0 ? { ...next, h: old.h } : next)

function Slider({ label, value, max, track, onChange }: {
  label: MessageKey
  value: number
  max: number
  track: string
  onChange: (value: number) => void
}) {
  const t = useTranslate()
  return (
    <div className="slider">
      <span aria-hidden="true">{t(label)}</span>
      <input
        type="range"
        aria-label={t(label)}
        min={0}
        max={max}
        value={value}
        style={{ '--track': track } as CSSProperties}
        onChange={(event) => onChange(event.target.valueAsNumber)}
      />
      <NumberField label={t(label)} hideLabel value={value} range={[0, max]} onChange={onChange} />
    </div>
  )
}

function HexField({ color, onChange }: { color: number; onChange: (color: number) => void }) {
  const t = useTranslate()
  const [text, setText] = useState<string | null>(null)
  return (
    <input
      className="hex-field"
      aria-label={t('color.hex')}
      spellCheck={false}
      value={text ?? toHex(color)}
      aria-invalid={text !== null && parseHex(text) === null}
      onFocus={(event) => event.target.select()}
      onChange={(event) => {
        setText(event.target.value)
        const parsed = parseHex(event.target.value)
        if (parsed !== null) onChange(parsed)
      }}
      onBlur={() => setText(null)}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur()
      }}
    />
  )
}

/** Dıştaki halka tonu, içteki kare doygunluk ve parlaklığı seçer. Klavyeyle seçim kaydırıcılardadır. */
function ColorWheel({ hsv, onChange }: { hsv: Hsv; onChange: (hsv: Hsv) => void }) {
  const square = useRef<HTMLDivElement>(null)
  const dragged = useRef<'ring' | 'square' | null>(null)

  const pick = (event: PointerEvent<HTMLDivElement>): void => {
    if (dragged.current === 'square') {
      const box = square.current!.getBoundingClientRect()
      const clamp = (value: number): number => Math.min(1, Math.max(0, value))
      onChange({
        ...hsv,
        s: clamp((event.clientX - box.left) / box.width),
        v: 1 - clamp((event.clientY - box.top) / box.height),
      })
    } else if (dragged.current === 'ring') {
      const box = event.currentTarget.getBoundingClientRect()
      const x = event.clientX - box.left - box.width / 2
      const y = event.clientY - box.top - box.height / 2
      onChange({ ...hsv, h: ((Math.atan2(x, -y) * 180) / Math.PI + 360) % 360 })
    }
  }

  return (
    <div
      className="color-wheel"
      aria-hidden="true"
      onPointerDown={(event) => {
        if (event.button !== 0) return
        event.currentTarget.setPointerCapture(event.pointerId)
        dragged.current = square.current!.contains(event.target as Node) ? 'square' : 'ring'
        pick(event)
      }}
      onPointerMove={(event) => {
        if (dragged.current) pick(event)
      }}
      onPointerUp={() => (dragged.current = null)}
      onPointerCancel={() => (dragged.current = null)}
    >
      <div className="hue-ring" />
      <div className="hue-thumb" style={{ rotate: `${hsv.h}deg` }} />
      <div
        ref={square}
        className="shade-square"
        style={{ '--hue-color': css(hsvToRgb({ h: hsv.h, s: 1, v: 1 })) } as CSSProperties}
      >
        <div
          className="shade-thumb"
          style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, background: css(hsvToRgb(hsv)) }}
        />
      </div>
    </div>
  )
}
