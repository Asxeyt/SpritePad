import { documentName } from '../../commands/names'
import type { Sprite } from '../../core/sprite'
import type { SpriteDocument } from '../../core/workspace'
import { decodeAseprite, encodeAseprite } from '../../io/aseprite'
import { runner, useSettings, workspace } from './store'

const session = crypto.randomUUID()
/** Yedeği alınmış belgeler ve yedekteki hâlleri. */
const backups = new Map<SpriteDocument, Sprite>()
const idOf = (document: SpriteDocument): string => `${session}-${document.id}`

/** Kaydedilmemiş her çizimin son hâlini yedekler; kaydedilen veya kapanan çizimin yedeğini siler. */
async function backUp(): Promise<void> {
  const { t } = runner.context
  for (const document of workspace.documents) {
    const sprite = document.floating?.sprite ?? document.sprite
    if (!document.isModified || backups.get(document) === sprite) continue
    await window.bridge.saveRecovery(idOf(document), documentName(document, t), encodeAseprite(sprite))
    backups.set(document, sprite)
  }
  await removeStale()
}

async function removeStale(): Promise<void> {
  const stale = [...backups.keys()].filter((item) => !item.isModified || !workspace.documents.includes(item))
  for (const document of stale) backups.delete(document)
  if (stale.length > 0) await window.bridge.removeRecovery(stale.map(idOf))
}

let current: Promise<void> = Promise.resolve()
/** Yedeklemeler üst üste binmesin diye sıraya girer. */
const enqueue = (work: () => Promise<void>): void => {
  current = current.then(work).catch((error: unknown) => console.error('Yedek alınamadı:', error))
}

/** Önceki oturumdan yedek kaldıysa sorar ve geri getirir. */
async function restore(): Promise<void> {
  const files = await window.bridge.listRecovered()
  if (files.length === 0) return
  const { ui, t } = runner.context
  const answer = await window.bridge.showMessage({
    type: 'question',
    message: t('recovery.message'),
    detail: t('recovery.detail', { count: files.length }),
    buttons: [t('recovery.restore'), t('recovery.discard')],
    cancelId: 0,
  })
  const finished: string[] = []
  for (const { id, name, bytes } of files) {
    if (answer === 0) {
      try {
        workspace.open(decodeAseprite(bytes), 'recovery.label').markUnsaved(name)
      } catch (error) {
        ui?.showError(error, name)
      }
    }
    finished.push(id)
  }
  // Eski yedek, yenisi alındıktan sonra silinir; arada çökerse çizim yine kaybolmaz.
  await backUp()
  await window.bridge.removeRecovery(finished)
}

export function startRecovery(): void {
  enqueue(restore)
  let timer: number
  const schedule = (): void => {
    window.clearInterval(timer)
    timer = window.setInterval(() => enqueue(backUp), useSettings.getState().recoveryInterval * 1000)
  }
  schedule()
  useSettings.subscribe(({ recoveryInterval }, previous) => {
    if (recoveryInterval !== previous.recoveryInterval) schedule()
  })
  workspace.subscribe(() => {
    if ([...backups.keys()].some((item) => !item.isModified || !workspace.documents.includes(item))) enqueue(removeStale)
  })
}

/** Program kapanmadan önce: kalan yedekler silinsin. */
export async function finishRecovery(): Promise<void> {
  enqueue(removeStale)
  await current
}
