import { useState, type SubmitEvent } from 'react'
import type { Field, Form, FormValues, Label } from '../../commands/forms'
import { toHex, parseHex } from '../../core/hsv'
import { Checkbox, Choice, ColorField, NumberField } from './controls'
import { Dialog } from './Dialog'
import { showError, useTranslate, workspace } from './store'

/** Komutların istediği değerler için tek pencere; alanları komut tarif eder. */
export function FormDialog({ form, onAnswer }: { form: Form; onAnswer: (values: FormValues | null) => void }) {
  const t = useTranslate()
  const say = (label: Label): string => (typeof label === 'string' ? t(label) : label.text)
  const [values, setValues] = useState<FormValues>(() =>
    Object.fromEntries(Object.entries(form.fields).map(([key, { value }]) => [key, value])),
  )

  const change = (key: string, value: FormValues[string]): void => {
    const next = { ...values, [key]: value }
    setValues(next)
    if (!form.preview || !workspace.active) return
    try {
      workspace.active.preview = form.preview(next)
    } catch (error) {
      showError(error)
    }
  }
  const submit = (event: SubmitEvent): void => {
    event.preventDefault()
    onAnswer(values)
  }

  return (
    <Dialog
      className={form.preview ? 'form-dialog previews' : 'form-dialog'}
      titleId="form-title"
      onCancel={() => onAnswer(null)}
    >
      <form onSubmit={submit} noValidate>
        <h2 id="form-title">{say(form.title).replace('…', '')}</h2>
        <div className="fields">
          {Object.entries(form.fields).map(([key, field]) => (field.isVisible?.(values) ?? true) && (
            <div key={key}>
              <FormField field={field} value={values[key]} onChange={(value) => change(key, value)} />
              {field.hint && <p className="muted">{say(field.hint)}</p>}
            </div>
          ))}
        </div>
        <div className="actions">
          <button type="button" className="button" onClick={() => onAnswer(null)}>
            {t('form.cancel')}
          </button>
          <button type="submit" className="button primary">
            {say(form.confirm ?? 'form.apply')}
          </button>
        </div>
      </form>
    </Dialog>
  )
}

/** Seçenekler yan yana sığıyorsa düğme olur, sığmıyorsa açılır liste. */
const fitsInRow = (options: readonly { label: string }[]): boolean =>
  options.length <= 3 && options.reduce((length, { label }) => length + label.length + 2, 0) <= 24

function FormField({ field, value, onChange }: {
  field: Field
  value: FormValues[string]
  onChange: (value: FormValues[string]) => void
}) {
  const t = useTranslate()
  const label = typeof field.label === 'string' ? t(field.label) : field.label.text
  switch (field.type) {
    case 'number':
      return <NumberField label={label} value={value as number} range={[field.min, field.max]} onChange={onChange} />
    case 'text':
      return (
        <label className="form-row">
          <span>{label}</span>
          <input type="text" value={value as string} onChange={(event) => onChange(event.target.value)} />
        </label>
      )
    case 'checkbox':
      return <Checkbox label={label} checked={value as boolean} onChange={onChange} />
    case 'color':
      return (
        <ColorField
          label={label}
          value={toHex((value as number) | 0xff000000)}
          onChange={(text) => onChange(parseHex(text)!)}
        />
      )
    case 'choice': {
      const options = field.options.map((option) => ({
        value: option.value,
        label: option.label ? t(option.label) : (option.text ?? option.value),
      }))
      return fitsInRow(options) ? (
        <div className="form-row">
          <span>{label}</span>
          <Choice label={label} value={value as string} options={options} onChange={onChange} />
        </div>
      ) : (
        <label className="form-row">
          <span>{label}</span>
          <select value={value as string} onChange={(event) => onChange(event.target.value)}>
            {options.map((option) => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </select>
        </label>
      )
    }
  }
}
