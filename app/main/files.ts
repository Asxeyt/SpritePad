import { existsSync } from 'node:fs'
import { readFile, rename } from 'node:fs/promises'
import { basename, dirname, extname, join, resolve } from 'node:path'
import { dialog, type BrowserWindow } from 'electron'
import type { FileInfo } from '../../core/workspace'
import { READABLE_FORMATS } from '../../io/formats'
import type { FileFilter, OpenedFile } from '../shared/bridge'
import { writeFileSafely } from './write'

/** Kullanıcının pencerede seçtiği dosyalar. Arayüz bunların dışında bir yere yazamaz. */
const chosenPaths = new Set<string>()

const describe = (path: string): FileInfo => ({ path, name: basename(path) })

async function readChosen(path: string): Promise<OpenedFile> {
  chosenPaths.add(path)
  return { file: describe(path), bytes: await readFile(path) }
}

const extensions = READABLE_FORMATS.flatMap((format) => [...format.extensions])
const isReadable = (path: string): boolean => extensions.includes(extname(path).slice(1).toLowerCase())

/** Programın açabildikleri; klasör, silinmiş dosya veya komut satırı seçeneği olanlar atlanır. */
export async function readPaths(paths: readonly string[]): Promise<OpenedFile[]> {
  const files = await Promise.all(paths.filter(isReadable).map((path) => readChosen(resolve(path)).catch(() => null)))
  return files.filter((file) => file !== null)
}

export async function openFiles(window: BrowserWindow, filters: FileFilter[]): Promise<OpenedFile[]> {
  const { canceled, filePaths } = await dialog.showOpenDialog(window, {
    properties: ['openFile', 'multiSelections'],
    filters,
  })
  return canceled ? [] : Promise.all(filePaths.map(readChosen))
}

export async function chooseSavePath(
  window: BrowserWindow,
  suggestedName: string,
  filters: FileFilter[],
): Promise<FileInfo | null> {
  const { canceled, filePath } = await dialog.showSaveDialog(window, { defaultPath: suggestedName, filters })
  if (canceled || !filePath) return null
  const extensions = filters.flatMap((filter) => filter.extensions)
  const isKnown = extensions.includes(extname(filePath).slice(1).toLowerCase())
  const path = isKnown ? filePath : `${filePath}.${extensions[0]}`
  chosenPaths.add(path)
  return describe(path)
}

export async function writeChosenFile(path: string, bytes: Uint8Array): Promise<void> {
  if (!chosenPaths.has(path)) throw new Error('Bu dosyaya yazma izni verilmedi')
  await writeFileSafely(path, bytes)
}

/** Kullanıcının seçtiği dosyanın klasöründeki bir ad; klasörün dışına çıkamaz. */
function pathBeside(path: string, name: string): string {
  if (!chosenPaths.has(path) || basename(name) !== name || name.startsWith('.')) {
    throw new Error('Bu dosyaya yazma izni verilmedi')
  }
  return join(dirname(path), name)
}

export const existingBeside = (path: string, names: string[]): string[] =>
  names.filter((name) => existsSync(pathBeside(path, name)))

export const writeBeside = (path: string, name: string, bytes: Uint8Array): Promise<void> =>
  writeFileSafely(pathBeside(path, name), bytes)

export async function renameFile(path: string, name: string): Promise<FileInfo | null> {
  const next = pathBeside(path, name)
  // Büyük küçük harfi ayırmayan disklerde yalnızca harf boyunu değiştirmek de geçerlidir.
  if (existsSync(next) && next.toLowerCase() !== path.toLowerCase()) return null
  await rename(path, next)
  chosenPaths.add(next)
  return describe(next)
}
