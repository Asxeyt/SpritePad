import { parseHex } from '../core/hsv'
import type { Sprite } from '../core/sprite'
import type { MessageKey } from '../i18n'
import { UserError } from '../i18n/user-error'
import type { CommandContext } from './registry'

/** Çevrilecek metin veya betiğin verdiği, olduğu gibi gösterilecek yazı. */
export type Label = MessageKey | { readonly text: string }

/** Komutun arayüzden isteyeceği değerler. Pencereyi arayüz çizer, komut yalnızca alanları tarif eder. */
export type Field = {
  readonly label: Label
  readonly hint?: Label
  /** Diğer alanlara göre gereksizse gizlenir; değeri yine de döner. */
  readonly isVisible?: (values: FormValues) => boolean
} & (
  | { readonly type: 'number'; readonly value: number; readonly min: number; readonly max: number }
  | { readonly type: 'text'; readonly value: string }
  | { readonly type: 'checkbox'; readonly value: boolean }
  /** RGBA */
  | { readonly type: 'color'; readonly value: number }
  | {
      readonly type: 'choice'
      readonly value: string
      /** label metin anahtarıdır; çevrilmeyecek adlar için text kullanılır. */
      readonly options: readonly { readonly value: string; readonly label?: MessageKey; readonly text?: string }[]
    }
)

export type FormValues = Record<string, number | string | boolean>

export interface Form {
  readonly title: Label
  readonly fields: Readonly<Record<string, Field>>
  readonly confirm?: Label
  /** Değerler değiştikçe tuvalde gösterilecek sonuç. */
  readonly preview?: (values: FormValues) => Sprite
}

/** Verilmeyen alanları varsayılanlarla doldurur; bilinmeyen alanda ve uymayan değerde hata verir. */
export function completeValues(fields: Form['fields'], given: object): FormValues {
  const values: FormValues = { ...(given as FormValues) }
  const unknown = Object.keys(values).find((key) => !Object.hasOwn(fields, key))
  if (unknown !== undefined) throw new UserError('error.unknownField', { field: unknown, known: Object.keys(fields).join(', ') })
  for (const [key, field] of Object.entries(fields)) {
    const value: unknown = values[key]
    if (value === undefined || value === null) {
      values[key] = field.value
      continue
    }
    const color = field.type === 'color' && typeof value === 'string' ? parseHex(value) : value
    const isValid =
      field.type === 'number' ? Number.isInteger(value) && (value as number) >= field.min && (value as number) <= field.max
      : field.type === 'choice' ? field.options.some((option) => option.value === value)
      : field.type === 'color' ? typeof color === 'number' && Number.isInteger(color) && color >= 0 && color <= 0xffffffff
      : typeof value === typeof field.value
    if (!isValid) throw new UserError('error.badValue', { field: key, value: String(value) })
    if (field.type === 'color') values[key] = color as number
  }
  return values
}

/** Değerler komutla birlikte verildiyse onları, verilmediyse kullanıcının yanıtını döndürür. */
export async function ask<Args extends object>(
  { ui, onAnswer }: CommandContext,
  args: Args | undefined,
  form: Omit<Form, 'preview'> & { readonly preview?: (values: Args) => Sprite },
): Promise<Args | null> {
  const answer = args ? completeValues(form.fields, args) : ((await ui?.askForm(form as Form)) ?? null)
  if (answer) onAnswer?.(answer)
  return answer as Args | null
}

/** Seçenek listesi: her değerin metni `${prefix}.${değer}` anahtarındadır. */
export const choices = (prefix: string, values: readonly string[]) =>
  values.map((value) => ({ value, label: `${prefix}.${value}` as MessageKey }))
