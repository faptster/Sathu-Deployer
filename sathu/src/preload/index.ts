import { contextBridge, ipcRenderer } from 'electron'
import { CHANNELS, type SathuApi, type SessionListener } from '../shared/api'

const listeners = new Map<string, SessionListener>()

ipcRenderer.on(CHANNELS.sessionData, (_event, id: string, data: string) => listeners.get(id)?.onData(data))
ipcRenderer.on(CHANNELS.sessionExit, (_event, id: string, message: string) => listeners.get(id)?.onExit(message))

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
  closeSession: (id) => ipcRenderer.invoke(CHANNELS.sessionClose, id)
}

contextBridge.exposeInMainWorld('sathu', api)
