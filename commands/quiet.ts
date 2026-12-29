import type { MessageKey } from '../i18n'
import { completeValues } from './forms'
import type { CommandUi } from './registry'

/** Kimseye sormadan çalışan işler için: her soruya varsayılan yanıtı verir. */
export function quietUi(report: { notice?(key: MessageKey): void; alert?(text: string): void; error?(error: unknown): void } = {}): CommandUi {
  return {
    askNewSprite: async () => null,
    askForm: async ({ fields }) => completeValues(fields, {}),
    // Katmanlı çizim PNG gibi bir biçime yazılıyorsa adı verilen dosyadan şaşılmaz.
    askChoice: async (message) => (message === 'flatSave.message' ? 1 : 0),
    askSaveBeforeClose: async () => 'discard',
    showNotice: (key) => report.notice?.(key),
    showError: (error) => report.error?.(error),
    alert: async (text) => report.alert?.(text),
    confirm: async () => true,
    openSettings() {}, openConsole() {}, openReference() {}, editors: null, zoomStep() {}, zoomTo() {}, zoomToFit() {}, togglePlayback() {},
  }
}
