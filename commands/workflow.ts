import type { CommandId, RecordedStep } from './registry'

/** Kaydedilmeyen komutlar: çizimi değiştirmeyen veya kaydı anlamsız kılan işler. */
const SKIPPED = /^(app|view|tool|script|extension|animation)\.|^file\.(new|open|close|reopenClosed|batch)$|^edit\.(undo|redo|older|newer|goTo)$|^sheet\.import$/

export const isRecordable = (id: CommandId): boolean => !SKIPPED.test(id)

const RESERVED = /^(and|break|do|else|elseif|end|false|for|function|goto|if|in|local|nil|not|or|repeat|return|then|true|until|while)$/

/** Değeri Lua'da yazıldığı gibi yazar. */
export function luaValue(value: unknown): string {
  if (value === null || value === undefined) return 'nil'
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (typeof value === 'string') {
    return `"${value.replace(/[\\"]/g, '\\$&').replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\0/g, '\\0')}"`
  }
  if (Array.isArray(value)) return `{ ${value.map(luaValue).join(', ')} }`
  const entries = Object.entries(value).filter(([, item]) => item !== undefined)
  return `{ ${entries
    .map(([key, item]) => `${/^[A-Za-z_]\w*$/.test(key) && !RESERVED.test(key) ? key : `[${luaValue(key)}]`} = ${luaValue(item)}`)
    .join(', ')} }`
}

/** Kaydedilen komutları aynı işi yapan bir Lua betiğine çevirir. */
export function scriptFromSteps(steps: readonly RecordedStep[], comment: string): string {
  const lines = steps.map(({ id, args }) => {
    // Kimlikler yalnızca kaydedilen çizimde geçerlidir; betik o an etkin olanla çalışır.
    const values = Object.entries(typeof args === 'object' && args !== null ? args : {}).filter(([key]) => key !== 'layerId' && key !== 'documentId')
    return `app.command(${luaValue(id)}${values.length > 0 ? `, ${luaValue(Object.fromEntries(values))}` : ''})`
  })
  return [`-- ${comment}`, ...lines, ''].join('\n')
}
