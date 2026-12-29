import { useSyncExternalStore } from 'react'
import { create } from 'zustand'
import { commands } from '../../commands'
import { documentName } from '../../commands/names'
import type { Form, FormValues } from '../../commands/forms'
import { CommandRunner, type ClipboardPiece, type CommandId, type NewDocumentOptions } from '../../commands/registry'
import type { EditorState } from '../../core/editor'
import type { Point } from '../../core/geometry'
import { PixelImage } from '../../core/image'
import { Mask } from '../../core/mask'
import { panesOf } from '../../core/panes'
import { spriteBounds, spriteFromPixels, type Sprite } from '../../core/sprite'
import { renderFrame } from '../../core/render'
import { centerView, fitZoom, stepZoom, zoomAt, type View } from '../../core/view'
import { Workspace } from '../../core/workspace'
import { languageFromLocale, translator, type Language, type MessageKey, type Translate } from '../../i18n'
import { UserError } from '../../i18n/user-error'
import { FORMATS, READABLE_FORMATS, type FileFormat } from '../../io/formats'
import { DEFAULT_SETTINGS, type Settings } from '../../settings'
import type { Bridge, FileFilter, InitialState } from '../shared/bridge'
import { editorAccess, syncEditors, useEditors } from './editors'
import type { ContextMenuState } from './ContextMenu'
import { togglePlayback } from './player'
import { createScripts, recordStep, useScripts } from './scripts'

declare global {
  interface Window {
    bridge: Bridge
  }
}

// --- Ayarlar ---

export const useSettings = create<Settings>(() => DEFAULT_SETTINGS)

let saveTimer: number | undefined

export async function saveSettingsNow(): Promise<void> {
  window.clearTimeout(saveTimer)
  try {
    await window.bridge.saveSettings(useSettings.getState())
  } catch (error) {
    console.error('Ayarlar kaydedilemedi:', error)
  }
}

export function updateSettings(patch: Partial<Settings>): void {
  useSettings.setState(patch)
  // Renk sürüklenirken her adımda diske yazılmasın.
  window.clearTimeout(saveTimer)
  saveTimer = window.setTimeout(() => void saveSettingsNow(), 250)
}

export function updateEditor(patch: Partial<EditorState>): void {
  updateSettings({ editor: { ...useSettings.getState().editor, ...patch } })
}

export const useEditor = <T>(select: (editor: EditorState) => T): T =>
  useSettings((settings) => select(settings.editor))

// --- Arayüz ---

interface UiState {
  isMac: boolean
  systemLanguage: Language
  isSettingsOpen: boolean
  isReferenceOpen: boolean
  /** Yeni sprite penceresi açıkken yanıtı bekleyen işlev. */
  answerNewSprite: ((options: NewDocumentOptions | null) => void) | null
  form: { form: Form; answer: (values: FormValues | null) => void } | null
  contextMenu: ContextMenuState | null
  /** Tuvalin altında kısa süre görünen bilgi. */
  notice: { text: MessageKey; id: number } | null
  /** İmlecin üzerinde olduğu sprite pikseli. */
  cursor: Point | null
}

export const useUi = create<UiState>(() => ({
  isMac: false,
  systemLanguage: 'en',
  isSettingsOpen: false,
  isReferenceOpen: false,
  answerNewSprite: null,
  form: null,
  contextMenu: null,
  notice: null,
  cursor: null,
}))

export const isModalOpen = ({ isSettingsOpen, isReferenceOpen, answerNewSprite, form }: UiState): boolean =>
  isSettingsOpen || isReferenceOpen || answerNewSprite !== null || form !== null || useScripts.getState().isRunning || useScripts.getState().console !== null

const currentLanguage = (): Language =>
  useSettings.getState().language ?? useUi.getState().systemLanguage

export function useLanguage(): Language {
  const chosen = useSettings((settings) => settings.language)
  const system = useUi((state) => state.systemLanguage)
  return chosen ?? system
}

export const useTranslate = (): Translate => translator(useLanguage())
const t: Translate = (key, params) => translator(currentLanguage())(key, params)

export const workspace = new Workspace()

/** Çalışma alanı her değiştiğinde bileşeni yeniler. */
export function useWorkspaceVersion(): number {
  return useSyncExternalStore(
    (listener) => workspace.subscribe(listener),
    () => workspace.version,
  )
}

// --- Görünüm (yakınlık ve kaydırma) ---

interface Viewport {
  width: number
  height: number
  pixelRatio: number
}

interface ViewState {
  /** Bölme numarasına göre */
  viewports: Record<number, Viewport>
  /** Her bölme, her dosyayı kendi yakınlığında gösterir. */
  views: Record<string, View>
}

export const viewKey = (paneId: number, documentId: number): string => `${paneId}/${documentId}`

export const useViews = create<ViewState>(() => ({ viewports: {}, views: {} }))

/** Klavyeyle yakınlaştırırken sabit kalacak nokta: imleç etkin bölmenin tuvalindeyse orası, değilse orta. */
export const pointer: { position: Point | null; paneId: number } = { position: null, paneId: 0 }

const MARGIN = 32

function fittedView({ width, height, pixelRatio }: Sprite, viewport: Viewport): View {
  const sprite = { width: width * pixelRatio.width, height: height * pixelRatio.height }
  const space = { width: viewport.width - MARGIN * 2, height: viewport.height - MARGIN * 2 }
  return centerView(viewport, sprite, fitZoom(space, sprite), viewport.pixelRatio)
}

export function setView(key: string, view: View): void {
  useViews.setState(({ views }) => ({ views: { ...views, [key]: view } }))
}

/** Bölmenin boyutu değişince ortadaki nokta ortada kalır. */
export function setViewport(paneId: number, viewport: Viewport): void {
  const { viewports, views } = useViews.getState()
  const old = viewports[paneId]
  const panes = panesOf(useEditors.getState().root)
  // Kapanmış bölmelerin ve dosyaların görünümleri birikmesin.
  const next = Object.fromEntries(Object.entries(views).filter(([key]) =>
    panes.some(({ id }) => id !== paneId && workspace.documents.some((document) => key === viewKey(id, document.id)))))
  for (const document of workspace.documents) {
    const key = viewKey(paneId, document.id)
    const view = views[key]
    if (!view || !old) {
      next[key] = fittedView(document.sprite, viewport)
      continue
    }
    const moved = {
      ...view,
      x: view.x + Math.round((viewport.width - old.width) / 2),
      y: view.y + Math.round((viewport.height - old.height) / 2),
    }
    const center = { x: viewport.width / 2, y: viewport.height / 2 }
    next[key] =
      viewport.pixelRatio === old.pixelRatio ? moved : zoomAt(moved, view.zoom, center, viewport.pixelRatio)
  }
  useViews.setState({ viewports: { ...viewports, [paneId]: viewport }, views: next })
}

interface ZoomTarget {
  readonly paneId: number
  readonly documentId: number
  readonly anchor: Point | null
}

/** Etkin bölme; imleç onun üzerindeyse yakınlaşırken altındaki nokta sabit kalır. */
function activeTarget(): ZoomTarget | null {
  const { activeId } = useEditors.getState()
  return workspace.active && { paneId: activeId, documentId: workspace.active.id, anchor: pointer.paneId === activeId ? pointer.position : null }
}

function changeZoom(nextZoom: (zoom: number) => number, target = activeTarget()): void {
  if (!target) return
  const { viewports, views } = useViews.getState()
  const key = viewKey(target.paneId, target.documentId)
  const viewport = viewports[target.paneId]
  const view = views[key]
  if (!view || !viewport) return
  const point = target.anchor ?? { x: viewport.width / 2, y: viewport.height / 2 }
  setView(key, zoomAt(view, nextZoom(view.zoom), point, viewport.pixelRatio))
}

export function zoomStep(direction: 1 | -1, target?: ZoomTarget): void {
  changeZoom((zoom) => stepZoom(zoom, direction), target)
}

// --- Komutlar ---

const filterOf = ({ name, extensions }: Pick<FileFormat, 'name' | 'extensions'>): FileFilter => ({ name: t(name), extensions: [...extensions] })

/** Son kopyalanan parça; sistem panosundaki PNG'den farklı olarak yerini ve biçimini de bilir. */
let copied: ClipboardPiece | null = null

async function readClipboard(): Promise<ClipboardPiece | null> {
  const content = await window.bridge.readClipboard()
  if (content === 'own') return copied
  if (!content) return null
  const sprite = FORMATS.png.decode(content, '')
  const colors = new Uint32Array(renderFrame(sprite, sprite.frames[0].id).buffer)
  const { width, height } = sprite
  return {
    pixels: PixelImage.from(width, height, 'rgb', (x, y) => colors[y * width + x]),
    mask: Mask.rect(spriteBounds(sprite))!,
    at: null,
  }
}

async function writeClipboard(piece: ClipboardPiece): Promise<void> {
  const { width, height } = piece.pixels
  const sprite = spriteFromPixels({ width, height, colorMode: 'rgb' }, '', (x, y) => piece.pixels.getPixel(x, y))
  copied = piece
  await window.bridge.writeClipboard(FORMATS.png.encode(sprite, sprite.frames[0].id))
}

export const scripts = createScripts({
  settings: useSettings.getState, t: (key) => t(key), context: () => runner.context, showNotice,
})

export const runner: CommandRunner = new CommandRunner(commands, {
  workspace,
  t,
  settings: { get: useSettings.getState, set: updateSettings },
  editor: { get: () => useSettings.getState().editor, set: updateEditor },
  clipboard: {
    async read() {
      const piece = await readClipboard()
      if (!piece) showNotice('notice.emptyClipboard')
      return piece
    },
    write: writeClipboard,
    frames: null,
    tiles: null,
  },
  files: {
    open: (extensions) =>
      window.bridge.openFiles(extensions ? [{ name: t('files.palettes'), extensions: [...extensions] }] : [
        { name: t('files.all'), extensions: READABLE_FORMATS.flatMap((format) => format.extensions) },
        ...READABLE_FORMATS.map(filterOf),
      ]),
    chooseSavePath: (name, formats) => window.bridge.chooseSavePath(name, formats.map(filterOf)),
    write: (file, bytes) => window.bridge.writeFile(file.path, bytes),
    existing: (file, names) => window.bridge.existingBeside(file.path, [...names]),
    async rename(file, name) {
      const renamed = await window.bridge.renameFile(file.path, name)
      if (!renamed) throw new UserError('error.nameTaken', { name })
      return renamed
    },
    writeBeside: (file, name, bytes) => window.bridge.writeBeside(file.path, name, bytes),
  },
  ui: {
    askNewSprite: () =>
      new Promise((resolve) => {
        useUi.setState({
          answerNewSprite: (options) => {
            useUi.setState({ answerNewSprite: null })
            resolve(options)
          },
        })
      }),
    askForm: (form) =>
      new Promise((resolve) => {
        useUi.setState({
          form: {
            form,
            answer: (values) => {
              if (form.preview && workspace.active) workspace.active.preview = null
              useUi.setState({ form: null })
              resolve(values)
            },
          },
        })
      }),
    askChoice: (message, detail, buttons) =>
      window.bridge.showMessage({
        type: 'question', message: t(message), detail: t(detail), buttons: buttons.map((key) => t(key)),
        cancelId: buttons.length - 1,
      }),
    showNotice,
    async askSaveBeforeClose(document) {
      const answers = ['save', 'cancel', 'discard'] as const
      const pressed = await window.bridge.showMessage({
        type: 'question',
        message: t('close.message', { name: documentName(document, t) }),
        detail: t('close.detail'),
        buttons: [t('close.save'), t('close.cancel'), t('close.discard')],
        cancelId: 1,
      })
      return answers[pressed]
    },
    showError,
    async alert(text) {
      await window.bridge.showMessage({ type: 'info', message: text, buttons: [t('error.ok')], cancelId: 0 })
    },
    async confirm(text) {
      return (await window.bridge.showMessage({ type: 'question', message: text, buttons: [t('script.yes'), t('form.cancel')], cancelId: 1 })) === 0
    },
    openConsole: () => useScripts.setState({ console: { code: '', output: '' } }),
    openSettings: () => useUi.setState({ isSettingsOpen: true }),
    togglePlayback: () => togglePlayback(),
    openReference: () => useUi.setState({ isReferenceOpen: true }),
    editors: editorAccess,
    zoomStep: (direction) => zoomStep(direction),
    zoomTo: (zoom) => changeZoom(() => zoom),
    zoomToFit() {
      const { activeId } = useEditors.getState()
      const viewport = useViews.getState().viewports[activeId]
      const document = workspace.active
      if (document && viewport) setView(viewKey(activeId, document.id), fittedView(document.sprite, viewport))
    },
  },
  scripts,
})
runner.onRun = recordStep

let noticeTimer: number | undefined

export function showNotice(text: MessageKey): void {
  const id = (useUi.getState().notice?.id ?? 0) + 1
  useUi.setState({ notice: { text, id } })
  window.clearTimeout(noticeTimer)
  noticeTimer = window.setTimeout(() => useUi.setState({ notice: null }), 4000)
}

export function showError(error: unknown, fileName?: string): void {
  if (!(error instanceof UserError)) console.error(error)
  const detail =
    error instanceof UserError
      ? t(error.key, error.params)
      : t('error.unexpected', { message: error instanceof Error ? error.message : String(error) })
  void window.bridge.showMessage({
    type: 'error',
    message: fileName ? t('error.file', { name: fileName }) : t('error.title'),
    detail,
    buttons: [t('error.ok')],
    cancelId: 0,
  })
}

/** Fare basılı çizerken geri alma gibi komutlar çizimin altındaki belgeyi değiştirmemeli. */
export const interaction: {
  isDrawing: boolean
  /** Köşeli kement gibi tıklama bekleyen bir hareketi tamamlar; komutlar önce bunu çağırır. */
  finishPending: (() => void) | null
} = { isDrawing: false, finishPending: null }

/** Bir pencere yanıt beklerken menü ve kısayollar arkadaki belgeye dokunmamalı. */
export function canRun(id: CommandId): boolean {
  return !isModalOpen(useUi.getState()) && (!interaction.isDrawing || interaction.finishPending !== null) && runner.isEnabled(id)
}

export function runCommand(id: CommandId, args?: unknown): void {
  if (!canRun(id)) return
  interaction.finishPending?.()
  runner.run(id, args as never).catch((error: unknown) => showError(error))
}

export function initializeUi({ settings, locale, isMac }: InitialState): void {
  useSettings.setState(settings)
  workspace.historyLimit = settings.historyLimit
  // Arayüz çizilmeden önce hangi bölmede ne görüneceği belli olsun diye ilk dinleyici budur.
  workspace.subscribe(syncEditors)
  useUi.setState({ isMac, systemLanguage: languageFromLocale(locale) })
  window.bridge.setScale(settings.uiScale / 100)
  useSettings.subscribe(({ historyLimit, uiScale, hidePanels }, previous) => {
    if (historyLimit !== previous.historyLimit) workspace.historyLimit = historyLimit
    if (uiScale !== previous.uiScale) window.bridge.setScale(uiScale / 100)
    if (hidePanels && !previous.hidePanels) showNotice('notice.panelsHidden')
  })
  scripts.reload().catch((error: unknown) => console.error('Betikler okunamadı:', error))
}
