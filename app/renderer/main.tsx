import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { closeAllDocuments } from '../../commands/files'
import { App } from './App'
import { trackHeldKeys } from './held-keys'
import { listenToIncomingFiles } from './incoming'
import { listenToKeyboard } from './keyboard'
import { finishRecovery, startRecovery } from './recovery'
import { initializeUi, runCommand, runner, saveSettingsNow } from './store'
import './theme.css'

initializeUi(await window.bridge.getInitialState())
trackHeldKeys()
listenToKeyboard()
window.bridge.onMenuCommand(runCommand)
startRecovery()
listenToIncomingFiles()

let isClosing = false
window.bridge.onCloseRequest(async () => {
  if (isClosing) return
  isClosing = true
  try {
    const canClose = await closeAllDocuments(runner.context)
    if (canClose) await Promise.all([saveSettingsNow(), finishRecovery()])
    window.bridge.answerClose(canClose)
  } catch (error) {
    // Kaydedilemeyen çizim kaybolmasın: pencere açık kalır.
    runner.context.ui?.showError(error)
    window.bridge.answerClose(false)
  } finally {
    isClosing = false
  }
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
