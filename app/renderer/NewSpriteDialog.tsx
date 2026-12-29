import { useState, type SubmitEvent } from 'react'
import type { NewDocumentOptions } from '../../commands/registry'
import { rgba } from '../../core/color'
import type { ColorMode } from '../../core/image'
import { isValidSpriteSize, MAX_SPRITE_SIZE } from '../../core/sprite'
import { Choice } from './controls'
import { Dialog } from './Dialog'
import { useTranslate } from './store'

const SIZE_PRESETS = [16, 32, 48, 64, 128, 256]
const COLOR_MODES: ColorMode[] = ['rgb', 'indexed', 'grayscale']
const BACKGROUNDS = { transparent: undefined, white: rgba(255, 255, 255), black: rgba(0, 0, 0) }

export function NewSpriteDialog({ onAnswer }: { onAnswer: (options: NewDocumentOptions | null) => void }) {
  const t = useTranslate()
  const [width, setWidth] = useState('32')
  const [height, setHeight] = useState('32')
  const [colorMode, setColorMode] = useState<ColorMode>('rgb')
  const [background, setBackground] = useState<keyof typeof BACKGROUNDS>('transparent')

  // Number('') sıfır verir, sıfır da geçersiz boyuttur.
  const size = { width: Number(width), height: Number(height) }
  const isValid = isValidSpriteSize(size.width) && isValidSpriteSize(size.height)

  const submit = (event: SubmitEvent): void => {
    event.preventDefault()
    if (isValid) onAnswer({ ...size, colorMode, background: BACKGROUNDS[background] })
  }

  const sizeField = (label: string, value: string, change: (value: string) => void) => (
    <label className="field">
      <span>{label}</span>
      <input
        type="number"
        min={1}
        max={MAX_SPRITE_SIZE}
        value={value}
        aria-invalid={!isValidSpriteSize(Number(value))}
        aria-describedby="size-error"
        onChange={(event) => change(event.target.value)}
      />
    </label>
  )

  return (
    <Dialog titleId="new-sprite-title" onCancel={() => onAnswer(null)}>
      <form onSubmit={submit} noValidate>
        <h2 id="new-sprite-title">{t('newSprite.title')}</h2>

        <fieldset>
          <legend>{t('newSprite.size')}</legend>
          <div className="presets">
            {SIZE_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                className="chip"
                aria-pressed={size.width === preset && size.height === preset}
                onClick={() => {
                  setWidth(String(preset))
                  setHeight(String(preset))
                }}
              >
                {preset}
              </button>
            ))}
          </div>
          <div className="size-fields">
            {sizeField(t('newSprite.width'), width, setWidth)}
            {sizeField(t('newSprite.height'), height, setHeight)}
          </div>
          <p id="size-error" className="error" role="alert">
            {isValid ? '' : t('newSprite.sizeError', { max: MAX_SPRITE_SIZE })}
          </p>
        </fieldset>

        <fieldset>
          <legend>{t('newSprite.colorMode')}</legend>
          <Choice
            label={t('newSprite.colorMode')}
            value={colorMode}
            options={COLOR_MODES.map((mode) => ({ value: mode, label: t(`colorMode.${mode}`) }))}
            onChange={setColorMode}
          />
          <p className="hint">{t(`colorMode.${colorMode}.hint`)}</p>
        </fieldset>

        <fieldset>
          <legend>{t('newSprite.background')}</legend>
          <Choice
            label={t('newSprite.background')}
            value={background}
            options={(['transparent', 'white', 'black'] as const).map((id) => ({
              value: id, label: t(`newSprite.background.${id}`),
            }))}
            onChange={setBackground}
          />
        </fieldset>

        <div className="actions">
          <button type="button" className="button" onClick={() => onAnswer(null)}>
            {t('newSprite.cancel')}
          </button>
          <button type="submit" className="button primary" disabled={!isValid}>
            {t('newSprite.create')}
          </button>
        </div>
      </form>
    </Dialog>
  )
}
