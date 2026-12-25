import { contextBridge, ipcRenderer } from 'electron'
import { CHANNELS, type Prompt, type SathuApi, type SessionListener } from '../shared/api'

const listeners = new Map<string, SessionListener>()

ipcRenderer.on(CHANNELS.sessionData, (_event, id: string, data: string) => listeners.get(id)?.onData(data))
ipcRenderer.on(CHANNELS.sessionExit, (_event, id: string, message: string) => listeners.get(id)?.onExit(message))
ipcRenderer.on(CHANNELS.sessionPrompt, (_event, id: string, prompt: Prompt) => listeners.get(id)?.onPrompt(prompt))

const api: SathuApi = {
  takeNotices: () => ipcRenderer.invoke(CHANNELS.takeNotices),
  onNoticesAdded: (callback) => {
    const listener = (): void => callback()
    ipcRenderer.on(CHANNELS.noticesAdded, listener)
    return () => {
      ipcRenderer.off(CHANNELS.noticesAdded, listener)
    }
  },

  prepareBash: () => ipcRenderer.invoke(CHANNELS.prepareBash),
  chooseBash: () => ipcRenderer.invoke(CHANNELS.chooseBash),
  openBash: (id, size) => ipcRenderer.invoke(CHANNELS.openBash, id, size),

  listenSession: (id, listener) => {
    listeners.set(id, listener)
    return () => {
      listeners.delete(id)
    }
  },
  writeSession: (id, data) => ipcRenderer.invoke(CHANNELS.sessionWrite, id, data),
  resizeSession: (id, size) => ipcRenderer.invoke(CHANNELS.sessionResize, id, size),
  ackSession: (id, chars) => ipcRenderer.invoke(CHANNELS.sessionAck, id, chars),
  closeSession: (id) => ipcRenderer.invoke(CHANNELS.sessionClose, id),
  answerPrompt: (promptId, answers) => ipcRenderer.invoke(CHANNELS.sessionAnswer, promptId, answers),

  listServers: () => ipcRenderer.invoke(CHANNELS.listServers),
  saveServer: (input) => ipcRenderer.invoke(CHANNELS.saveServer, input),
  deleteServer: (id) => ipcRenderer.invoke(CHANNELS.deleteServer, id),
  forgetHostKey: (serverId) => ipcRenderer.invoke(CHANNELS.forgetHostKey, serverId),
  chooseKeyFile: () => ipcRenderer.invoke(CHANNELS.chooseKeyFile),
  openSsh: (id, serverId, size) => ipcRenderer.invoke(CHANNELS.openSsh, id, serverId, size),

  listNotes: (query) => ipcRenderer.invoke(CHANNELS.listNotes, query),
  readNote: (name) => ipcRenderer.invoke(CHANNELS.readNote, name),
  createNote: (name) => ipcRenderer.invoke(CHANNELS.createNote, name),
  renameNote: (name, newName) => ipcRenderer.invoke(CHANNELS.renameNote, name, newName),
  deleteNote: (name) => ipcRenderer.invoke(CHANNELS.deleteNote, name),
  saveNote: (name, text, overwrite) => ipcRenderer.invoke(CHANNELS.saveNote, name, text, overwrite),
  saveNoteNow: (name, text) => ipcRenderer.sendSync(CHANNELS.saveNoteNow, name, text),
  openNotesFolder: () => ipcRenderer.invoke(CHANNELS.openNotesFolder)
}

contextBridge.exposeInMainWorld('sathu', api)
