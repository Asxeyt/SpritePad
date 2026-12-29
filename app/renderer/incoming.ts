import { openFiles } from '../../commands/files'
import type { OpenedFile } from '../shared/bridge'
import { interaction, isModalOpen, runner, showError, useUi } from './store'

/** Program dışından gelen dosyalar: çift tıklanan, simgeye veya pencereye bırakılan. */
export function listenToIncomingFiles(): void {
  const open = (files: readonly OpenedFile[]): void => void openFiles(runner.context, files).catch(showError)
  window.bridge.onOpenFiles(open)
  window.bridge.takeFiles().then((files) => files.length > 0 && open(files), showError)

  const hasFiles = (event: DragEvent): boolean => event.dataTransfer?.types.includes('Files') ?? false
  window.addEventListener('dragover', (event) => {
    if (!hasFiles(event)) return
    event.preventDefault()
    event.dataTransfer!.dropEffect = isModalOpen(useUi.getState()) ? 'none' : 'copy'
  })
  window.addEventListener('drop', (event) => {
    if (!hasFiles(event)) return
    // Engellenmezse pencere bırakılan dosyaya gitmeye çalışır.
    event.preventDefault()
    if (isModalOpen(useUi.getState()) || interaction.isDrawing) return
    window.bridge.readDropped([...event.dataTransfer!.files]).then((files) => files.length > 0 && open(files), showError)
  })
}
