import { createHash } from 'node:crypto'
import { clipboard, ClipboardItem, nativeImage } from 'electron'

const PNG = 'image/png'

/** Sistem PNG'yi yeniden sıkıştırabilir; bu yüzden baytlar değil pikseller karşılaştırılır. */
const hashOf = (png: Uint8Array): string =>
  createHash('sha1').update(nativeImage.createFromBuffer(Buffer.from(png)).toBitmap()).digest('hex')

let written: string | null = null

async function readPng(): Promise<Uint8Array | null> {
  for (const item of await clipboard.read()) {
    if (!item.types.includes(PNG)) continue
    return new Uint8Array(await ((await item.getType(PNG)) as Blob).arrayBuffer())
  }
  return null
}

export async function writeImage(png: Uint8Array<ArrayBuffer>): Promise<void> {
  await clipboard.write([new ClipboardItem({ [PNG]: new Blob([png], { type: PNG }) })])
  const stored = await readPng()
  written = stored && hashOf(stored)
}

/** 'own': panodaki görsel SpritePad'in son yazdığıdır; arayüz kendi kopyasını kullanır. */
export async function readImage(): Promise<Uint8Array | 'own' | null> {
  const png = await readPng()
  if (!png) return null
  return hashOf(png) === written ? 'own' : png
}
