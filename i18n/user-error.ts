import type { MessageKey } from './index'

/** Kullanıcıya kendi dilinde gösterilebilecek bir hata. */
export class UserError extends Error {
  constructor(
    readonly key: MessageKey,
    readonly params: Record<string, string | number> = {},
    options?: ErrorOptions,
  ) {
    super(key, options)
  }
}
