import { useEffect } from 'react'
import { documentName } from '../../commands/names'
import type { CommandId } from '../../commands/registry'
import { displayShortcut } from '../../commands/shortcuts'
import { panesOf } from '../../core/panes'
import type { SpriteDocument } from '../../core/workspace'
import { shortcutsOf } from '../../settings'
import { APP_NAME } from '../shared/bridge'
import { ContextMenu } from './ContextMenu'
import { DocumentTabs, SettingsButton } from './DocumentTabs'
import { DockArea, PanelDragLayer } from './DockArea'
import { EditorArea } from './EditorArea'
import { useEditors } from './editors'
import { FormDialog } from './FormDialog'
import { Icon } from './icons'
import { PreviewWindow } from './PreviewWindow'
import { buildMenu } from './menu'
import { NewSpriteDialog } from './NewSpriteDialog'
import { QuickReference } from './QuickReference'
import { SettingsDialog } from './SettingsDialog'
import {
  isModalOpen, runCommand, useLanguage, useSettings, useTranslate, useUi, useViews, useWorkspaceVersion,
  viewKey, workspace,
} from './store'
import { ScriptConsole } from './ScriptConsole'
import { useScripts } from './scripts'
import { ToolOptions } from './Toolbar'

export function App() {
  useWorkspaceVersion()
  useWindowChrome()
  const t = useTranslate()
  const { answerNewSprite, isSettingsOpen, isReferenceOpen, form, notice, contextMenu } = useUi()
  const { hidePanels, showPreview, showToolOptions, showStatusBar } = useSettings()
  const scriptConsole = useScripts((state) => state.console)
  const { active } = workspace

  return (
    <div className="app">
      {active ? (
        <>
          {!hidePanels && <DocumentTabs />}
          {!hidePanels && showToolOptions && <ToolOptions />}
          <main className="editor">
            <DockArea side="left" document={active} />
            <div className="stage">
              <DockArea side="top" document={active} />
              <div className="canvas-area">
                {/* Sayılar tür tür birbirine denk gelebilir; anahtarlar karışırsa eski görüntü ekranda kalır. */}
                <EditorArea key="editors" />
                {showPreview && <PreviewWindow key={`preview-${active.id}`} document={active} />}
                <p key={`notice-${notice?.id}`} className="toast" role="status">{notice && t(notice.text)}</p>
              </div>
              <DockArea side="bottom" document={active} />
            </div>
            <DockArea side="right" document={active} />
          </main>
          {!hidePanels && showStatusBar && <StatusBar document={active} />}
        </>
      ) : (
        <Welcome />
      )}
      <PanelDragLayer />
      {contextMenu && <ContextMenu menu={contextMenu} />}
      {answerNewSprite && <NewSpriteDialog onAnswer={answerNewSprite} />}
      {isSettingsOpen && <SettingsDialog />}
      {isReferenceOpen && <QuickReference />}
      {scriptConsole && <ScriptConsole initial={scriptConsole} />}
      {form && <FormDialog form={form.form} onAnswer={form.answer} />}
    </div>
  )
}

/** Menüyü, pencere başlığını, dili ve temayı güncel tutar. */
function useWindowChrome(): void {
  const t = useTranslate()
  const language = useLanguage()
  const version = useWorkspaceVersion()
  const settings = useSettings()
  const isMac = useUi((state) => state.isMac)
  const isBlocked = useUi(isModalOpen)
  const { active } = workspace
  const { scripts, extensions, recording, isRunning, console: scriptConsole } = useScripts()
  const { theme } = settings
  const paneCount = useEditors(({ root }) => panesOf(root).length)
  // Kaydırıcılar gibi sürekli değişen ayarlar menüyü her adımda yeniden kurdurmasın.
  const { primary: _primary, secondary: _secondary, brush: _brush, ...editor } = settings.editor
  const { previewRight: _right, previewBottom: _bottom, editor: _editor, ...shown } = settings

  useEffect(() => {
    window.bridge.setMenu(buildMenu(t, language, settings, isMac))
  }, [version, language, ...Object.values(shown), ...Object.values(editor), isMac, isBlocked, scripts, extensions, recording === null, isRunning, scriptConsole === null, paneCount])

  useEffect(() => {
    const title = active ? `${documentName(active, t)} – ${APP_NAME}` : APP_NAME
    window.bridge.setTitle(title, active?.isModified ?? false)
  }, [version, language])

  useEffect(() => {
    document.documentElement.lang = language
    document.documentElement.dataset.theme = theme
  }, [language, theme])
}

function Welcome() {
  const t = useTranslate()
  const isMac = useUi((state) => state.isMac)
  const shortcuts = useSettings((settings) => settings.shortcuts)
  const button = (id: CommandId & ('file.new' | 'file.open'), className: string) => {
    const [shortcut] = shortcutsOf(id, shortcuts)
    return (
      <button className={className} onClick={() => runCommand(id)}>
        {t(`command.${id}`)}
        {shortcut && <kbd>{displayShortcut(shortcut, isMac)}</kbd>}
      </button>
    )
  }
  return (
    <main className="welcome">
      <SettingsButton />
      <h1>{APP_NAME}</h1>
      <p>{t('welcome.hint')}</p>
      <div>
        {button('file.new', 'button primary')}
        {button('file.open', 'button')}
      </div>
    </main>
  )
}

function StatusBar({ document }: { document: SpriteDocument }) {
  const t = useTranslate()
  const cursor = useUi((state) => state.cursor)
  const paneId = useEditors((state) => state.activeId)
  const zoom = useViews((state) => state.views[viewKey(paneId, document.id)]?.zoom ?? 1)
  const { width, height, colorMode } = document.sprite
  const button = (id: 'view.zoomOut' | 'view.zoomIn' | 'view.fit', icon: 'minus' | 'plus' | 'fit') => (
    <button
      className="icon-button small"
      aria-label={t(`command.${id}`)}
      title={t(`command.${id}`)}
      onClick={() => runCommand(id)}
    >
      <Icon name={icon} />
    </button>
  )
  return (
    <footer className="status-bar">
      <span>{t('status.size', { width, height })}</span>
      <span>{t(`colorMode.${colorMode}`)}</span>
      <span className="cursor-position">{cursor && `${cursor.x}, ${cursor.y}`}</span>
      <div className="zoom-controls" role="group" aria-label={t('status.zoom')}>
        {button('view.zoomOut', 'minus')}
        <output>{t('status.zoomValue', { percent: formatPercent(zoom) })}</output>
        {button('view.zoomIn', 'plus')}
        {button('view.fit', 'fit')}
      </div>
    </footer>
  )
}

const formatPercent = (zoom: number): number =>
  zoom >= 1 ? Math.round(zoom * 100) : Math.round(zoom * 1000) / 10
