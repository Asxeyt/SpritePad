import { strFromU8, strToU8 } from 'fflate'
import { UserError } from '../i18n/user-error'

/** Küçük uçlu (little-endian) okuyucu. Dosya eksikse anlaşılır bir hata verir. */
export class Reader {
  readonly #view: DataView
  #at = 0

  constructor(readonly bytes: Uint8Array) {
    this.#view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  }

  get position(): number {
    return this.#at
  }

  set position(at: number) {
    if (at < 0 || at > this.bytes.length) throw new UserError('error.damaged')
    this.#at = at
  }

  get remaining(): number {
    return this.bytes.length - this.#at
  }

  #take(size: number): number {
    const at = this.#at
    this.position = at + size
    return at
  }

  u8 = (): number => this.#view.getUint8(this.#take(1))
  u16 = (): number => this.#view.getUint16(this.#take(2), true)
  i16 = (): number => this.#view.getInt16(this.#take(2), true)
  u32 = (): number => this.#view.getUint32(this.#take(4), true)
  i32 = (): number => this.#view.getInt32(this.#take(4), true)

  skip(size: number): void {
    this.#take(size)
  }

  take(size: number): Uint8Array {
    const at = this.#take(size)
    return this.bytes.subarray(at, at + size)
  }

  string(): string {
    return strFromU8(this.take(this.u16()))
  }
}

/** Küçük uçlu yazıcı; gerektikçe büyür. */
export class Writer {
  #bytes = new Uint8Array(256)
  #view = new DataView(this.#bytes.buffer)
  #at = 0

  get length(): number {
    return this.#at
  }

  /** Tamponu değiştirebilir; #view ancak bundan sonra okunmalı. */
  #reserve(size: number): number {
    const at = this.#at
    this.#at += size
    if (this.#at > this.#bytes.length) {
      const bytes = new Uint8Array(Math.max(this.#at, this.#bytes.length * 2))
      bytes.set(this.#bytes)
      this.#bytes = bytes
      this.#view = new DataView(bytes.buffer)
    }
    return at
  }

  u8(...values: number[]): this {
    for (const value of values) {
      const at = this.#reserve(1)
      this.#view.setUint8(at, value)
    }
    return this
  }

  u16(...values: number[]): this {
    for (const value of values) {
      const at = this.#reserve(2)
      this.#view.setUint16(at, value, true)
    }
    return this
  }

  i16(...values: number[]): this {
    for (const value of values) {
      const at = this.#reserve(2)
      this.#view.setInt16(at, value, true)
    }
    return this
  }

  u32(...values: number[]): this {
    for (const value of values) {
      const at = this.#reserve(4)
      this.#view.setUint32(at, value, true)
    }
    return this
  }

  i32(...values: number[]): this {
    for (const value of values) {
      const at = this.#reserve(4)
      this.#view.setInt32(at, value, true)
    }
    return this
  }

  zeros(count: number): this {
    this.#reserve(count)
    return this
  }

  raw(bytes: ArrayLike<number>): this {
    const at = this.#reserve(bytes.length)
    this.#bytes.set(bytes, at)
    return this
  }

  text(value: string): this {
    return this.raw(strToU8(value))
  }

  string(value: string): this {
    const bytes = strToU8(value).subarray(0, 0xffff)
    return this.u16(bytes.length).raw(bytes)
  }

  /** Önceden yazılmış bir alanı doldurur; uzunluk gibi sonradan belli olan değerler için. */
  patchU32(at: number, value: number): void {
    this.#view.setUint32(at, value, true)
  }

  finish(): Uint8Array<ArrayBuffer> {
    return this.#bytes.slice(0, this.#at)
  }
}
