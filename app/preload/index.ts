import { contextBridge, ipcRenderer, webFrame, webUtils, type IpcRendererEvent } from 'electron'
import { channels, type Bridge } from '../shared/bridge'

function subscribe<Args extends unknown[]>(channel: string, listener: (...args: Args) => void) {
  const forward = (_event: IpcRendererEvent, ...args: unknown[]): void => listener(...(args as Args))
  ipcRenderer.on(channel, forward)
  return () => void ipcRenderer.off(channel, forward)
}

const bridge: Bridge = {
  getInitialState: () => ipcRenderer.invoke(channels.initialState),
  saveSettings: (settings) => ipcRenderer.invoke(channels.saveSettings, settings),
  openFiles: (filters) => ipcRenderer.invoke(channels.openFiles, filters),
  takeFiles: () => ipcRenderer.invoke(channels.takeFiles),
  onOpenFiles: (listener) => subscribe(channels.incomingFiles, listener),
  // Yolu yalnızca gerçekten bırakılan dosyalar için Electron verir; arayüz uyduramaz.
  readDropped: (files) => ipcRenderer.invoke(channels.readDropped, files.map((file) => webUtils.getPathForFile(file)).filter(Boolean)),
  chooseSavePath: (name, filters) => ipcRenderer.invoke(channels.chooseSavePath, name, filters),
  writeFile: (path, bytes) => ipcRenderer.invoke(channels.writeFile, path, bytes),
  existingBeside: (path, names) => ipcRenderer.invoke(channels.existingBeside, path, names),
  writeBeside: (path, name, bytes) => ipcRenderer.invoke(channels.writeBeside, path, name, bytes),
  renameFile: (path, name) => ipcRenderer.invoke(channels.renameFile, path, name),
  saveRecovery: (id, name, bytes) => ipcRenderer.invoke(channels.saveRecovery, id, name, bytes),
  removeRecovery: (ids) => ipcRenderer.invoke(channels.removeRecovery, ids),
  listRecovered: () => ipcRenderer.invoke(channels.listRecovered),
  listAutomation: () => ipcRenderer.invoke(channels.listAutomation),
  saveScript: (name, code) => ipcRenderer.invoke(channels.saveScript, name, code),
  removeScript: (name) => ipcRenderer.invoke(channels.removeScript, name),
  installExtension: (id, files) => ipcRenderer.invoke(channels.installExtension, id, files),
  removeExtension: (id) => ipcRenderer.invoke(channels.removeExtension, id),
  openScriptFolder: () => ipcRenderer.invoke(channels.openScriptFolder),
  writeClipboard: (png) => ipcRenderer.invoke(channels.writeClipboard, png),
  readClipboard: () => ipcRenderer.invoke(channels.readClipboard),
  showMessage: (options) => ipcRenderer.invoke(channels.showMessage, options),
  setScale: (factor) => webFrame.setZoomFactor(factor),
  setMenu: (menu) => ipcRenderer.send(channels.setMenu, menu),
  setTitle: (title, isModified) => ipcRenderer.send(channels.setTitle, title, isModified),
  editText: (action) => ipcRenderer.send(channels.editText, action),
  answerClose: (canClose) => ipcRenderer.send(channels.closeAnswer, canClose),
  onCloseRequest: (listener) => subscribe(channels.closeRequest, listener),
  onMenuCommand: (listener) => subscribe(channels.menuCommand, listener),
}

contextBridge.exposeInMainWorld('bridge', bridge)
