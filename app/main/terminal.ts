import { existsSync, globSync, readdirSync, statSync } from 'node:fs'
import { mkdir, readFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import wasmPath from '../../../node_modules/wasmoon/dist/glue.wasm?asset'
import { version } from '../../../package.json'
import { runCli, type Terminal } from '../../cli/run'
import { commands } from '../../commands'
import { UserError } from '../../i18n/user-error'
import { READABLE_FORMATS } from '../../io/formats'
import { scriptRunner } from '../../script/engine'
import { writeFileSafely } from './write'

const extensions = READABLE_FORMATS.flatMap((format) => [...format.extensions])
const isReadable = (name: string): boolean => extensions.includes(name.split('.').at(-1)!.toLowerCase())

async function expand(paths: readonly string[]): Promise<string[]> {
  const byName = (a: string, b: string): number => a.localeCompare(b, 'en', { numeric: true })
  const found = paths.flatMap((path) => {
    if (existsSync(path)) {
      return statSync(path).isDirectory() ? readdirSync(path).filter(isReadable).sort(byName).map((name) => join(path, name)) : [path]
    }
    // Windows kalıpları kendisi açmaz.
    const matches = globSync(path.replaceAll('\\', '/')).filter(isReadable).sort(byName)
    if (matches.length === 0) throw new UserError('cli.notFound', { path })
    return matches
  })
  return [...new Set(found)]
}

/** Komutu çalıştırır; bütün yazılar yerine ulaşınca işlem kodunu döndürür. */
export async function runInTerminal(words: readonly string[]): Promise<number> {
  let written: Promise<unknown> = Promise.resolve()
  const write = (stream: NodeJS.WriteStream, text: string): void => {
    written = Promise.all([written, new Promise<void>((done) => stream.write(`${text}\n`, () => done()))])
  }
  const terminal: Terminal = {
    locale: process.env.LC_ALL || process.env.LC_MESSAGES || process.env.LANG || Intl.DateTimeFormat().resolvedOptions().locale,
    version,
    read: async (path) => new Uint8Array(await readFile(path)),
    async write(path, bytes) {
      await mkdir(dirname(path), { recursive: true })
      await writeFileSafely(path, bytes)
    },
    resolve,
    expand,
    print: (text) => write(process.stdout, text),
    printError: (text) => write(process.stderr, text),
    runScript: scriptRunner(commands, wasmPath),
  }
  const code = await runCli(words, terminal)
  await written
  return code
}
