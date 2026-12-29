import { UserError } from '../i18n/user-error'

/** GIF'in LZW sıkıştırması: kodlar en küçük bitten başlayarak, uzadıkça büyüyen genişlikte yazılır. */
const MAX_CODE = 4096

export function lzwEncode(indexes: Uint8Array, minBits: number): Uint8Array {
  const output: number[] = []
  const clear = 1 << minBits
  let table = new Map<number, number>()
  let next = clear + 2
  let bits = minBits + 1
  let buffer = 0
  let filled = 0
  const write = (code: number): void => {
    buffer |= code << filled
    filled += bits
    while (filled >= 8) {
      output.push(buffer & 0xff)
      buffer >>>= 8
      filled -= 8
    }
  }

  write(clear)
  let prefix = indexes[0]
  for (let i = 1; i < indexes.length; i++) {
    const key = (prefix << 8) | indexes[i]
    const known = table.get(key)
    if (known !== undefined) {
      prefix = known
      continue
    }
    write(prefix)
    if (next === MAX_CODE) {
      write(clear)
      table = new Map()
      next = clear + 2
      bits = minBits + 1
    } else {
      if (next === 1 << bits) bits++
      table.set(key, next++)
    }
    prefix = indexes[i]
  }
  write(prefix)
  // Okuyucu, son koddan sonra genişliği bir kod geç büyütür; bitiş kodu da ona göre yazılır.
  if (next === 1 << bits && bits < 12) bits++
  write(clear + 1)
  if (filled > 0) output.push(buffer & 0xff)
  return Uint8Array.from(output)
}

/** Eksik veride kalan pikseller sıfır kalır; bozuk kodda hata verir. */
export function lzwDecode(data: Uint8Array, minBits: number, size: number): Uint8Array {
  if (minBits < 1 || minBits > 11) throw new UserError('error.damaged')
  const output = new Uint8Array(size)
  const clear = 1 << minBits
  const prefixes = new Uint16Array(MAX_CODE)
  const suffixes = new Uint8Array(MAX_CODE)
  const lengths = new Uint16Array(MAX_CODE)
  for (let i = 0; i < clear; i++) {
    suffixes[i] = i
    lengths[i] = 1
  }
  let next = clear + 2
  let bits = minBits + 1
  let previous = -1
  let at = 0
  let buffer = 0
  let filled = 0

  const emit = (code: number): number => {
    const length = lengths[code]
    let position = at + length - 1
    let current = code
    for (let i = 0; i < length; i++, position--) {
      if (position < size) output[position] = suffixes[current]
      if (i < length - 1) current = prefixes[current]
    }
    at += length
    return suffixes[current]
  }

  for (const byte of data) {
    buffer |= byte << filled
    filled += 8
    while (filled >= bits) {
      const code = buffer & ((1 << bits) - 1)
      buffer >>>= bits
      filled -= bits
      if (code === clear) {
        next = clear + 2
        bits = minBits + 1
        previous = -1
        continue
      }
      if (code === clear + 1 || at >= size) return output
      if (previous < 0) {
        if (code > clear) throw new UserError('error.damaged')
        emit(code)
      } else {
        if (code > next || (code === next && next >= MAX_CODE)) throw new UserError('error.damaged')
        if (next < MAX_CODE) {
          // Yeni girdinin son pikseli, şimdiki kodun ilk pikselidir.
          let first = code === next ? previous : code
          while (lengths[first] > 1) first = prefixes[first]
          prefixes[next] = previous
          suffixes[next] = suffixes[first]
          lengths[next] = lengths[previous] + 1
          next++
          if (next === 1 << bits && bits < 12) bits++
        }
        emit(code)
      }
      previous = code
    }
  }
  return output
}
