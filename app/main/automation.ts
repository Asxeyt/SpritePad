import { mkdir, readdir, readFile, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { shell } from 'electron'
import { EXTENSION_ID, isSafePath } from '../../script/extension'
import type { AutomationFiles } from '../shared/bridge'
import { writeFileSafely } from './write'

/** Kullanıcının betikleri ve kurduğu eklentiler. Klasörlere elle dosya da konabilir. */
export class AutomationFolder {
  readonly #scripts: string
  readonly #extensions: string

  constructor(root: string) {
    this.#scripts = join(root, 'scripts')
    this.#extensions = join(root, 'extensions')
  }

  #script(name: string): string {
    if (!isSafePath(name) || name.includes('/') || !name.endsWith('.lua')) throw new Error('Geçersiz betik adı')
    return join(this.#scripts, name)
  }

  #extension(id: string): string {
    if (!EXTENSION_ID.test(id)) throw new Error('Geçersiz eklenti adı')
    return join(this.#extensions, id)
  }

  async list(): Promise<AutomationFiles> {
    const names = async (folder: string): Promise<string[]> => (await readdir(folder).catch((): string[] => [])).sort()
    const scripts = (await names(this.#scripts)).filter((name) => name.endsWith('.lua') && isSafePath(name))
    const extensions = (await names(this.#extensions)).filter((name) => EXTENSION_ID.test(name))
    return {
      scripts: await Promise.all(scripts.map(async (name) => ({ name, code: await readFile(this.#script(name), 'utf8') }))),
      extensions: await Promise.all(extensions.map(async (id) => {
        const folder = this.#extension(id)
        const files = (await readdir(folder, { recursive: true, withFileTypes: true }).catch(() => []))
          .filter((entry) => entry.isFile())
          .map((entry) => join(entry.parentPath, entry.name).slice(folder.length + 1).replaceAll('\\', '/'))
          .filter(isSafePath)
        return { id, files: Object.fromEntries(await Promise.all(files.map(async (name) => [name, new Uint8Array(await readFile(join(folder, name)))]))) }
      })),
    }
  }

  async saveScript(name: string, code: string): Promise<void> {
    const path = this.#script(name)
    await mkdir(this.#scripts, { recursive: true })
    await writeFileSafely(path, code)
  }

  /** Silinenler çöp kutusuna gider. */
  removeScript(name: string): Promise<void> {
    return shell.trashItem(this.#script(name))
  }

  async installExtension(id: string, files: Record<string, Uint8Array>): Promise<void> {
    const folder = this.#extension(id)
    if (!Object.keys(files).every(isSafePath)) throw new Error('Geçersiz dosya adı')
    await rm(folder, { recursive: true, force: true })
    for (const [name, bytes] of Object.entries(files)) {
      const path = join(folder, name)
      await mkdir(dirname(path), { recursive: true })
      await writeFileSafely(path, bytes)
    }
  }

  removeExtension(id: string): Promise<void> {
    return shell.trashItem(this.#extension(id))
  }

  async open(): Promise<void> {
    await mkdir(this.#scripts, { recursive: true })
    await shell.openPath(this.#scripts)
  }
}
