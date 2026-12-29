import { mkdir, readdir, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import type { RecoveredFile } from '../shared/bridge'
import { writeFileSafely } from './write'

/** Kaydedilmemiş çizimlerin yedekleri. Her yedek bir .aseprite ve adını tutan bir .json dosyasıdır. */
export class RecoveryFolder {
  constructor(readonly path: string) {}

  #file(id: string, extension: 'aseprite' | 'json'): string {
    if (!/^[\w-]+$/.test(id)) throw new Error('Geçersiz yedek adı')
    return join(this.path, `${id}.${extension}`)
  }

  async save(id: string, name: string, bytes: Uint8Array): Promise<void> {
    await mkdir(this.path, { recursive: true })
    await writeFileSafely(this.#file(id, 'json'), JSON.stringify({ name }))
    await writeFileSafely(this.#file(id, 'aseprite'), bytes)
  }

  async remove(ids: string[]): Promise<void> {
    await Promise.all(
      ids.flatMap((id) => [this.#file(id, 'aseprite'), this.#file(id, 'json')]).map((path) => rm(path, { force: true })),
    )
  }

  async list(): Promise<RecoveredFile[]> {
    const names = await readdir(this.path).catch(() => [])
    const ids = names.filter((name) => /^[\w-]+\.aseprite$/.test(name)).map((name) => name.slice(0, -'.aseprite'.length))
    return Promise.all(
      ids.map(async (id) => {
        const info: { name?: unknown } = await readFile(this.#file(id, 'json'), 'utf8').then(JSON.parse).catch(() => ({}))
        return { id, name: typeof info.name === 'string' ? info.name : id, bytes: await readFile(this.#file(id, 'aseprite')) }
      }),
    )
  }
}
