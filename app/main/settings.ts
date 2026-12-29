import { readFileSync } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import { dirname } from 'node:path'
import { parseSettings, type Settings } from '../../settings'
import { writeFileSafely } from './write'

export function loadSettings(path: string): Settings {
  try {
    return parseSettings(JSON.parse(readFileSync(path, 'utf8')))
  } catch (error) {
    // İlk açılışta dosyanın olmaması normaldir.
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      console.error('Ayarlar okunamadı, varsayılanlar kullanılıyor:', error)
    }
    return parseSettings(null)
  }
}

export async function saveSettings(path: string, settings: Settings): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  await writeFileSafely(path, `${JSON.stringify(settings, null, 2)}\n`)
}
