import type { CommandId } from '../../commands/registry'
import type { FileInfo } from '../../core/workspace'
import type { Settings } from '../../settings'

/** Programın adı yalnızca burada ve package.json'daki productName alanında durur. */
export const APP_NAME = 'SpritePad'

export type MenuRole =
  | 'about' | 'hide' | 'hideOthers' | 'unhide' | 'quit' | 'minimize' | 'zoom' | 'togglefullscreen'

export type MenuItem =
  | { type: 'separator' }
  | { type: 'submenu'; label: string; items: MenuItem[] }
  | { type: 'role'; role: MenuRole; label: string }
  | {
      type: 'command'
      label: string
      command: CommandId
      args?: unknown
      /** Yalnızca gösterilir; kısayolları arayüz çalıştırır. */
      accelerator?: string
      enabled: boolean
      mark?: { kind: 'radio' | 'checkbox'; checked: boolean }
    }

export interface InitialState {
  settings: Settings
  locale: string
  isMac: boolean
}

export interface OpenedFile {
  file: FileInfo
  bytes: Uint8Array
}

export interface FileFilter {
  name: string
  extensions: string[]
}

/** Program beklenmedik biçimde kapandığında geride kalan yedek. */
export interface RecoveredFile {
  id: string
  name: string
  bytes: Uint8Array
}

/** Betik ve eklenti klasörlerinde duran dosyalar. */
export interface AutomationFiles {
  scripts: { name: string; code: string }[]
  extensions: { id: string; files: Record<string, Uint8Array> }[]
}

export interface MessageOptions {
  type: 'error' | 'question' | 'info'
  message: string
  detail?: string
  /** İlk düğme varsayılandır. */
  buttons: string[]
  /** Esc'ye basınca seçilen düğme. */
  cancelId: number
}

export type TextAction = 'undo' | 'redo' | 'cut' | 'copy' | 'paste' | 'selectAll'

type Unsubscribe = () => void

/** Arayüzün ana süreçten isteyebileceği her şey. window.bridge olarak görünür. */
export interface Bridge {
  getInitialState(): Promise<InitialState>
  saveSettings(settings: Settings): Promise<void>
  openFiles(filters: FileFilter[]): Promise<OpenedFile[]>
  /** Açılışta bekleyenler; bundan sonra gelenler onOpenFiles ile bildirilir. */
  takeFiles(): Promise<OpenedFile[]>
  onOpenFiles(listener: (files: OpenedFile[]) => void): () => void
  /** Pencereye bırakılan dosyalar */
  readDropped(files: File[]): Promise<OpenedFile[]>
  chooseSavePath(suggestedName: string, filters: FileFilter[]): Promise<FileInfo | null>
  writeFile(path: string, bytes: Uint8Array): Promise<void>
  /** path ile aynı klasörde bu adlardan hangileri var? */
  existingBeside(path: string, names: string[]): Promise<string[]>
  /** Kullanıcının seçtiği dosyanın yanına, onunla birlikte üretilen bir dosya yazar. */
  writeBeside(path: string, name: string, bytes: Uint8Array): Promise<void>
  /** Dosyanın adını değiştirir; o adda dosya varsa null döner. */
  renameFile(path: string, name: string): Promise<FileInfo | null>
  saveRecovery(id: string, name: string, bytes: Uint8Array): Promise<void>
  removeRecovery(ids: string[]): Promise<void>
  listRecovered(): Promise<RecoveredFile[]>
  listAutomation(): Promise<AutomationFiles>
  saveScript(name: string, code: string): Promise<void>
  removeScript(name: string): Promise<void>
  installExtension(id: string, files: Record<string, Uint8Array>): Promise<void>
  removeExtension(id: string): Promise<void>
  openScriptFolder(): Promise<void>
  writeClipboard(png: Uint8Array): Promise<void>
  /** 'own': panodaki görsel SpritePad'in son yazdığıdır. */
  readClipboard(): Promise<Uint8Array | 'own' | null>
  /** Basılan düğmenin sırasını döndürür. */
  showMessage(options: MessageOptions): Promise<number>
  /** Bütün arayüzün büyütmesi; 1 olağan boyuttur. */
  setScale(factor: number): void
  setMenu(menu: MenuItem[]): void
  setTitle(title: string, isModified: boolean): void
  /** Mac'te yazı alanlarındaki Cmd+C gibi tuşlar menüden gelir; menüde olmadıkları için buradan istenir. */
  editText(action: TextAction): void
  answerClose(canClose: boolean): void
  onCloseRequest(listener: () => void): Unsubscribe
  onMenuCommand(listener: (command: CommandId, args: unknown) => void): Unsubscribe
}

export const channels = {
  initialState: 'app:initial-state',
  saveSettings: 'settings:save',
  openFiles: 'files:open',
  chooseSavePath: 'files:choose-save-path',
  writeFile: 'files:write',
  existingBeside: 'files:existing-beside',
  writeBeside: 'files:write-beside',
  renameFile: 'files:rename',
  saveRecovery: 'recovery:save',
  removeRecovery: 'recovery:remove',
  listRecovered: 'recovery:list',
  takeFiles: 'files:take',
  incomingFiles: 'files:incoming',
  readDropped: 'files:dropped',
  listAutomation: 'automation:list',
  saveScript: 'automation:save-script',
  removeScript: 'automation:remove-script',
  installExtension: 'automation:install-extension',
  removeExtension: 'automation:remove-extension',
  openScriptFolder: 'automation:open-folder',
  writeClipboard: 'clipboard:write',
  readClipboard: 'clipboard:read',
  showMessage: 'app:message',
  setMenu: 'menu:set',
  setTitle: 'window:title',
  editText: 'window:edit-text',
  closeRequest: 'window:close-request',
  closeAnswer: 'window:close-answer',
  menuCommand: 'menu:command',
} as const
