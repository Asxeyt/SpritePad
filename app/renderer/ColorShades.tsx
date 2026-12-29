import { useState, type CSSProperties, type ReactNode } from 'react'
import { HARMONY_IDS, harmonyColors, type Harmony } from '../../core/harmony'
import { toHex } from '../../core/hsv'
import { shadesOf } from '../../core/shades'
import { RANGES } from '../../settings'
import { NumberField } from './controls'
import { Icon } from './icons'
import { canRun, runCommand, updateEditor, updateSettings, useSettings, useTranslate } from './store'

/** Listeden bir renk seçilince liste değişmez; renk başka yerden değişirse ona göre yenilenir. */
function useBase(color: number): [base: number, pick: (color: number) => void] {
  const [state, setState] = useState({ base: color, picked: color })
  if (color !== state.base && color !== state.picked) {
    setState({ base: color, picked: color })
    return [color, () => {}]
  }
  return [state.base, (picked) => setState({ ...state, picked })]
}

function Section({ title, isOpen, onToggle, children }: { title: string; isOpen: boolean; onToggle: () => void; children: ReactNode }) {
  return (
    <section className="color-section">
      <button className="section-toggle" aria-expanded={isOpen} onClick={onToggle}>
        <Icon name="chevron" />
        {title}
      </button>
      {isOpen && children}
    </section>
  )
}

interface PickProps {
  readonly color: number
  /** Seçilen renk, panelde etkin olan ön veya arka renge gider. */
  readonly onPick: (color: number) => void
}

function Swatches({ label, colors, color, onPick }: PickProps & { label: string; colors: readonly number[] }) {
  return (
    <div className="shade-row" role="group" aria-label={label}>
      {colors.map((item, index) => (
        <button
          key={index} aria-label={toHex(item)} aria-pressed={item === color} title={toHex(item)} style={{ '--color': toHex(item) } as CSSProperties}
          onClick={() => onPick(item)}
          onContextMenu={(event) => {
            event.preventDefault()
            updateEditor({ secondary: item })
          }}
        />
      ))}
    </div>
  )
}

/** Seçili rengin koyuları ve açıkları. */
export function Shades({ color, onPick }: PickProps) {
  const t = useTranslate()
  const { showShades, shadeCount, shadeHueShift } = useSettings()
  const [base, setPicked] = useBase(color)
  const pick = (next: number): void => {
    setPicked(next)
    onPick(next)
  }
  const { darker, lighter } = shadesOf(base, shadeCount, shadeHueShift / 100)
  const setCount = (count: number): void => {
    const [min, max] = RANGES.shadeCount
    updateSettings({ shadeCount: Math.min(max, Math.max(min, count)) })
  }
  const props = { color, onPick: pick }
  return (
    <Section title={t('color.shades')} isOpen={showShades} onToggle={() => updateSettings({ showShades: !showShades })}>
      <div className="section-tools">
        <button className="icon-button" aria-label={t('color.shades.fewer')} title={t('color.shades.fewer')} disabled={shadeCount <= RANGES.shadeCount[0]} onClick={() => setCount(shadeCount - 1)}>
          <Icon name="minus" />
        </button>
        <NumberField hideLabel label={t('settings.shadeCount')} value={shadeCount} range={RANGES.shadeCount} onChange={setCount} />
        <button className="icon-button" aria-label={t('color.shades.more')} title={t('color.shades.more')} disabled={shadeCount >= RANGES.shadeCount[1]} onClick={() => setCount(shadeCount + 1)}>
          <Icon name="plus" />
        </button>
        <button
          className="text-button" title={t('color.shades.add.hint')}
          onClick={() => runCommand('palette.addColors', { colors: [...darker.toReversed(), base, ...lighter] })}
        >
          {t('color.shades.add')}
        </button>
      </div>
      <span className="muted">{t('color.shades.darker')}</span>
      <Swatches label={t('color.shades.darker')} colors={darker} {...props} />
      <span className="muted">{t('color.shades.lighter')}</span>
      <Swatches label={t('color.shades.lighter')} colors={lighter} {...props} />
      <button className="text-button shade-base" title={t('color.shades.base')} style={{ '--color': toHex(base) } as CSSProperties} onClick={() => pick(base)}>
        {t('color.shades.base')}
      </button>
    </Section>
  )
}

/** Renk çemberine göre seçili renge uyanlar ve bütün sayfayı onlara uyduran düğme. */
export function HarmonyColors({ color, onPick }: PickProps) {
  const t = useTranslate()
  const { showHarmony, harmonyScheme } = useSettings()
  const [base, setPicked] = useBase(color)
  const colors = harmonyColors(base, harmonyScheme)
  return (
    <Section title={t('color.harmony')} isOpen={showHarmony} onToggle={() => updateSettings({ showHarmony: !showHarmony })}>
      <select aria-label={t('form.harmony')} value={harmonyScheme} onChange={(event) => updateSettings({ harmonyScheme: event.target.value as Harmony })}>
        {HARMONY_IDS.map((id) => <option key={id} value={id}>{t(`harmony.${id}`)}</option>)}
      </select>
      <Swatches
        label={t('color.harmony')} colors={colors} color={color}
        onPick={(next) => {
          setPicked(next)
          onPick(next)
        }}
      />
      <div className="section-tools">
        <button className="text-button" disabled={!canRun('sprite.harmony')} onClick={() => runCommand('sprite.harmony')}>{t('color.harmony.apply')}</button>
        <button className="text-button" onClick={() => runCommand('palette.addColors', { colors })}>{t('color.shades.add')}</button>
      </div>
    </Section>
  )
}
