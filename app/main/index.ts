import { join, resolve } from 'node:path'
import { app, BrowserWindow, dialog, ipcMain, nativeTheme, type IpcMainInvokeEvent } from 'electron'
import { parseSettings, type Settings } from '../../settings'
import { languageFromLocale, translator, type Translate } from '../../i18n'
import { THEMES } from '../../settings/themes'
import {
  APP_NAME, channels, type FileFilter, type InitialState, type MenuItem, type MessageOptions, type TextAction,
} from '../shared/bridge'
import { AutomationFolder } from './automation'
import { readImage, writeImage } from './clipboard'
import { chooseSavePath, existingBeside, openFiles, readPaths, renameFile, writeBeside, writeChosenFile } from './files'
import { applyMenu } from './menu'
import { RecoveryFolder } from './recovery'
import { loadSettings, saveSettings } from './settings'
import { runInTerminal } from './terminal'

// Testler kullanıcının gerçek ayarlarına dokunmasın diye.
if (process.env.SPRITEPAD_USER_DATA) app.setPath('userData', process.env.SPRITEPAD_USER_DATA)

app.setName(APP_NAME)
// Windows görev çubuğunda pencereler kurulu kısayolla aynı simgede toplansın.
app.setAppUserModelId('app.spritepad.editor')

const settingsPath = (): string => join(app.getPath('userData'), 'settings.json')
const automation = new AutomationFolder(app.getPath('userData'))
const recovery = new RecoveryFolder(join(app.getPath('userData'), 'recovery'))
let isQuitting = false
/** Arayüz hazır olana kadar bekleyen dosyalar; hazırsa null. */
let waitingPaths: string[] | null = []

function applyTheme({ theme }: Settings, window: BrowserWindow | null): void {
  nativeTheme.themeSource = THEMES[theme].scheme
  window?.setBackgroundColor(THEMES[theme].background)
}

/** Çift tıklanan veya simgeye bırakılan dosyaları açık pencerede açar. */
async function openPaths(paths: readonly string[]): Promise<void> {
  if (waitingPaths) {
    waitingPaths.push(...paths)
    return
  }
  const [window] = BrowserWindow.getAllWindows()
  if (!window) {
    // Mac'te pencere kapalıyken program açık kalabilir.
    waitingPaths = [...paths]
    if (app.isReady()) createWindow()
    return
  }
  const files = await readPaths(paths)
  if (files.length > 0) window.webContents.send(channels.incomingFiles, files)
}

function createWindow(): void {
  waitingPaths ??= []
  const window = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 800,
    minHeight: 560,
    show: false,
    title: APP_NAME,
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  })
  applyTheme(loadSettings(settingsPath()), window)

  window.once('ready-to-show', () => window.show())
  // Program hiçbir web sayfası açmaz.
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', (event) => event.preventDefault())

  // Kaydedilmemiş çizim olabilir: kapanmadan önce arayüze sorulur.
  window.on('close', (event) => {
    if (window.webContents.isCrashed()) return
    event.preventDefault()
    window.webContents.send(channels.closeRequest)
  })

  // Arayüz çökerse yeniden açılır; yedekler varsa kendisi sorar. Sürekli çökerse ısrar edilmez.
  let lastCrash = 0
  window.webContents.on('render-process-gone', (_event, { reason }) => {
    if (reason === 'clean-exit' || Date.now() - lastCrash < 10_000) return
    lastCrash = Date.now()
    window.webContents.reload()
  })

  const devServer = process.env.ELECTRON_RENDERER_URL
  if (!app.isPackaged && devServer) void window.loadURL(devServer)
  else void window.loadFile(join(import.meta.dirname, '../renderer/index.html'))
}

const windowOf = (event: Pick<IpcMainInvokeEvent, 'sender'>): BrowserWindow => {
  const window = BrowserWindow.fromWebContents(event.sender)
  if (!window) throw new Error('Pencere bulunamadı')
  return window
}

ipcMain.handle(channels.initialState, (): InitialState => ({
  settings: loadSettings(settingsPath()),
  locale: app.getPreferredSystemLanguages()[0] ?? app.getLocale(),
  isMac: process.platform === 'darwin',
}))
ipcMain.handle(channels.saveSettings, async (event, value: unknown) => {
  const settings = parseSettings(value)
  applyTheme(settings, windowOf(event))
  await saveSettings(settingsPath(), settings)
})
ipcMain.handle(channels.openFiles, (event, filters: FileFilter[]) => openFiles(windowOf(event), filters))
ipcMain.handle(channels.takeFiles, () => {
  const paths = waitingPaths ?? []
  waitingPaths = null
  return readPaths(paths)
})
ipcMain.handle(channels.readDropped, (_event, paths: string[]) => readPaths(paths))
ipcMain.handle(channels.chooseSavePath, (event, name: string, filters: FileFilter[]) =>
  chooseSavePath(windowOf(event), name, filters),
)
ipcMain.handle(channels.writeFile, (_event, path: string, bytes: Uint8Array) =>
  writeChosenFile(path, bytes),
)
ipcMain.handle(channels.existingBeside, (_event, path: string, names: string[]) => existingBeside(path, names))
ipcMain.handle(channels.renameFile, (_event, path: string, name: string) => renameFile(path, name))
ipcMain.handle(channels.writeBeside, (_event, path: string, name: string, bytes: Uint8Array) =>
  writeBeside(path, name, bytes),
)
ipcMain.handle(channels.saveRecovery, (_event, id: string, name: string, bytes: Uint8Array) =>
  recovery.save(id, name, bytes),
)
ipcMain.handle(channels.removeRecovery, (_event, ids: string[]) => recovery.remove(ids))
ipcMain.handle(channels.listRecovered, () => recovery.list())
ipcMain.handle(channels.listAutomation, () => automation.list())
ipcMain.handle(channels.saveScript, (_event, name: string, code: string) => automation.saveScript(name, code))
ipcMain.handle(channels.removeScript, (_event, name: string) => automation.removeScript(name))
ipcMain.handle(channels.installExtension, (_event, id: string, files: Record<string, Uint8Array>) =>
  automation.installExtension(id, files),
)
ipcMain.handle(channels.removeExtension, (_event, id: string) => automation.removeExtension(id))
ipcMain.handle(channels.openScriptFolder, () => automation.open())
ipcMain.handle(channels.writeClipboard, (_event, png: Uint8Array<ArrayBuffer>) => writeImage(png))
ipcMain.handle(channels.readClipboard, () => readImage())
ipcMain.handle(channels.showMessage, async (event, options: MessageOptions) => {
  const { response } = await dialog.showMessageBox(windowOf(event), {
    ...options,
    defaultId: 0,
    noLink: true,
  })
  return response
})
ipcMain.on(channels.setMenu, (event, menu: MenuItem[]) => applyMenu(menu, event.sender))
ipcMain.on(channels.setTitle, (event, title: string, isModified: boolean) => {
  const window = windowOf(event)
  window.setTitle(title)
  window.setDocumentEdited(isModified)
})
ipcMain.on(channels.editText, (event, action: TextAction) => event.sender[action]())
ipcMain.on(channels.closeAnswer, (event, canClose: boolean) => {
  if (!canClose) {
    isQuitting = false
    return
  }
  windowOf(event).destroy()
  if (isQuitting) app.quit()
})

app.on('before-quit', () => {
  isQuitting = true
})
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

// `SpritePad --batch …` pencere açmadan çalışır ve açık olan programa karışmaz.
const batchAt = process.argv.indexOf('--batch')
if (batchAt > 0) {
  app.dock?.hide()
  app.exit(await runInTerminal(process.argv.slice(batchAt + 1)))
}

/** Pencerenin dışında gösterilen yazılar için */
const savedTranslate = (): Translate => translator(loadSettings(settingsPath()).language ?? languageFromLocale(app.getLocale()))

// İkinci kez açılırsa yedekler karışmasın diye var olan pencere öne gelir.
if (!app.requestSingleInstanceLock({ version: app.getVersion() })) {
  console.log(savedTranslate()('app.alreadyOpen'))
  app.exit()
}
app.on('second-instance', (_event, argv, folder, data) => {
  void openPaths(argv.slice(1).filter((word) => !word.startsWith('-')).map((path) => resolve(folder, path)))
  const [window] = BrowserWindow.getAllWindows()
  if (window?.isMinimized()) window.restore()
  window?.focus()
  const version = (data as { version?: unknown } | null)?.version
  if (!window || typeof version !== 'string' || version === app.getVersion()) return
  const t = savedTranslate()
  void dialog.showMessageBox(window, { type: 'info', message: t('app.otherVersion', { running: app.getVersion(), wanted: version }), detail: t('app.otherVersion.detail') })
})

// Mac dosyaları bu olayla, Windows komut satırında verir.
app.on('open-file', (event, path) => {
  event.preventDefault()
  void openPaths([path])
})
void openPaths(process.argv.slice(1).filter((word) => !word.startsWith('-')))

void app.whenReady().then(() => {
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})
