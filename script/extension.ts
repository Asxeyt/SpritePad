import { strFromU8, unzipSync } from 'fflate'
import { isShortcut } from '../commands/shortcuts'
import { UserError } from '../i18n/user-error'
import { decodePalette } from '../io/palettes'

export type FileSet = Readonly<Record<string, Uint8Array>>

export interface ExtensionScript {
  readonly file: string
  readonly title: string
  readonly shortcut?: string
}

/** Betikleri ve paletleri bir arada taşıyan klasör; extension.json dosyası içindekileri tarif eder. */
export interface Extension {
  readonly id: string
  readonly title: string
  readonly version: string
  readonly author: string
  readonly description: string
  readonly scripts: readonly ExtensionScript[]
  readonly palettes: readonly { readonly name: string; readonly colors: readonly number[] }[]
  /** require ile bulunabilecek bütün .lua dosyaları: uzantısız ad → kod */
  readonly modules: Readonly<Record<string, string>>
}

export const MANIFEST = 'extension.json'
export const EXTENSION_ID = /^[a-z0-9][a-z0-9-]{0,63}$/
const MAX_SIZE = 32 * 1024 * 1024

/** Klasörün dışına çıkmayan, gizli olmayan bir yol mu? */
export const isSafePath = (path: string): boolean =>
  path.length < 200 && path.split('/').every((part) => part !== '' && !part.startsWith('.') && !/[\\:*?"<>|\0]/.test(part))

const text = (value: unknown, fallback = ''): string => (typeof value === 'string' ? value : fallback)
const objects = (value: unknown): Record<string, unknown>[] =>
  Array.isArray(value) ? value.filter((item) => typeof item === 'object' && item !== null) : []

export function readExtension(files: FileSet): Extension {
  const fail = (reason: string): never => {
    throw new UserError('error.extension', { reason })
  }
  const source = files[MANIFEST] ?? fail(MANIFEST)
  let manifest: Record<string, unknown>
  try {
    manifest = JSON.parse(strFromU8(source).replace(/^\uFEFF/, ''))
  } catch (error) {
    return fail(`${MANIFEST}: ${(error as Error).message}`)
  }
  const id = text(manifest?.name)
  if (!EXTENSION_ID.test(id)) return fail(`${MANIFEST}: name = "${id}" (a-z, 0-9, -)`)
  const modules = Object.fromEntries(
    Object.entries(files).filter(([name]) => name.endsWith('.lua')).map(([name, bytes]) => [name.slice(0, -4), strFromU8(bytes).replace(/^\uFEFF/, '')]),
  )
  const scripts = objects(manifest.scripts).map(({ file, title, shortcut }): ExtensionScript => {
    const name = text(file)
    if (!name.endsWith('.lua') || !Object.hasOwn(modules, name.slice(0, -4))) fail(`${MANIFEST}: "${name}"`)
    return { file: name, title: text(title, name.slice(0, -4)), ...(isShortcut(shortcut) && { shortcut }) }
  })
  const palettes = (Array.isArray(manifest.palettes) ? manifest.palettes : []).map((file: unknown) => {
    const bytes = files[text(file)] ?? fail(`${MANIFEST}: "${String(file)}"`)
    const name = text(file)
    return { name: name.split('/').at(-1)!.replace(/\.[^.]+$/, ''), colors: decodePalette(name, bytes) }
  })
  return {
    id, title: text(manifest.title, id), version: text(manifest.version, '1.0.0'), author: text(manifest.author), description: text(manifest.description),
    scripts, palettes, modules,
  }
}

/** Eklentinin zip dosyasını açar. Tek bir klasör sıkıştırılmışsa içindekiler alınır. */
export function unpackExtension(zip: Uint8Array): FileSet {
  let size = 0
  let entries: Record<string, Uint8Array>
  try {
    entries = unzipSync(zip, {
      filter: ({ name, originalSize }) => {
        if (name.endsWith('/') || /(^|\/)(__MACOSX\/|\.)/.test(name)) return false
        size += originalSize
        return size <= MAX_SIZE
      },
    })
  } catch {
    throw new UserError('error.extension', { reason: 'zip' })
  }
  if (size > MAX_SIZE) throw new UserError('error.extension', { reason: '> 32 MB' })
  const names = Object.keys(entries)
  const manifest = names.find((name) => name === MANIFEST) ?? names.find((name) => /^[^/]+\/extension\.json$/.test(name))
  if (!manifest) throw new UserError('error.extension', { reason: MANIFEST })
  const root = manifest.slice(0, -MANIFEST.length)
  const files = Object.fromEntries(
    names.filter((name) => name.startsWith(root)).map((name) => [name.slice(root.length), entries[name]]),
  )
  const unsafe = Object.keys(files).find((name) => !isSafePath(name))
  if (unsafe !== undefined) throw new UserError('error.extension', { reason: unsafe })
  return files
}
