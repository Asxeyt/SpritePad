import { useEffect, useId, useState, type ReactNode } from 'react'

interface NumberFieldProps {
  label: string
  value: number
  range: readonly [min: number, max: number]
  onChange: (value: number) => void
  hideLabel?: boolean
}

/** Yazarken yalnızca geçerli değerleri uygular; alandan çıkınca geçersiz yazı eski değere döner. */
export function NumberField({ label, value, range: [min, max], onChange, hideLabel }: NumberFieldProps) {
  const [text, setText] = useState(String(value))
  useEffect(() => setText(String(value)), [value])

  const isValid = (candidate: number): boolean =>
    Number.isInteger(candidate) && candidate >= min && candidate <= max

  return (
    <label className="number-field">
      <span className={hideLabel ? 'visually-hidden' : undefined}>{label}</span>
      <input
        type="number"
        min={min}
        max={max}
        value={text}
        aria-invalid={text === '' || !isValid(Number(text))}
        onChange={(event) => {
          setText(event.target.value)
          const next = Number(event.target.value)
          if (event.target.value !== '' && isValid(next)) onChange(next)
        }}
        onBlur={() => setText(String(value))}
        onKeyDown={(event) => {
          // Pencerelerde Enter formu onaylar.
          if (event.key === 'Enter' && !event.currentTarget.form) event.currentTarget.blur()
        }}
      />
    </label>
  )
}

interface CheckboxProps {
  label: string
  checked: boolean
  onChange: (checked: boolean) => void
  title?: string
}

export function Checkbox({ label, checked, onChange, title }: CheckboxProps) {
  return (
    <label className="checkbox" title={title}>
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      {label}
    </label>
  )
}

interface ChoiceProps<T extends string> {
  label: string
  value: T
  options: readonly { value: T; label: ReactNode; title?: string }[]
  onChange: (value: T) => void
  /** segments: yan yana düğmeler, list: alt alta seçenekler */
  variant?: 'segments' | 'list'
}

export function Choice<T extends string>({
  label, value, options, onChange, variant = 'segments',
}: ChoiceProps<T>) {
  const name = useId()
  return (
    <div className={variant} role="radiogroup" aria-label={label}>
      {options.map((option) => (
        <label key={option.value} title={option.title}>
          <input
            type="radio"
            name={name}
            checked={option.value === value}
            onChange={() => onChange(option.value)}
          />
          <span>{option.label}</span>
        </label>
      ))}
    </div>
  )
}

export function ColorField({ label, value, onChange }: {
  label: string
  value: string
  onChange: (value: string) => void
}) {
  return (
    <label className="color-field">
      <span>{label}</span>
      <input type="color" value={value} onChange={(event) => onChange(event.target.value)} />
    </label>
  )
}
