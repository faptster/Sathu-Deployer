import { contextBridge, ipcRenderer } from 'electron'
import { CHANNELS, type Prompt, type SathuApi, type SessionListener } from '../shared/api'

const listeners = new Map<string, SessionListener>()

ipcRenderer.on(CHANNELS.sessionData, (_event, id: string, data: string) => listeners.get(id)?.onData(data))
ipcRenderer.on(CHANNELS.sessionExit, (_event, id: string, message: string) => listeners.get(id)?.onExit(message))
ipcRenderer.on(CHANNELS.sessionPrompt, (_event, id: string, prompt: Prompt) => listeners.get(id)?.onPrompt(prompt))

/** Calls back without the event, which would give the page access to `ipcRenderer`. */
function subscribe(channel: string, callback: () => void): () => void {
  const listener = (): void => callback()
  ipcRenderer.on(channel, listener)
  return () => {
    ipcRenderer.off(channel, listener)
  }
}

const api: SathuApi = {
  takeNotices: () => ipcRenderer.invoke(CHANNELS.takeNotices),
  onNoticesAdded: (callback) => subscribe(CHANNELS.noticesAdded, callback),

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
  openNotesFolder: () => ipcRenderer.invoke(CHANNELS.openNotesFolder),

  listRepos: () => ipcRenderer.invoke(CHANNELS.listRepos),
  chooseRepo: () => ipcRenderer.invoke(CHANNELS.chooseRepo),
  touchRepo: (repoId) => ipcRenderer.invoke(CHANNELS.touchRepo, repoId),
  forgetRepo: (repoId) => ipcRenderer.invoke(CHANNELS.forgetRepo, repoId),
  getRepoStatus: (repoId) => ipcRenderer.invoke(CHANNELS.getRepoStatus, repoId),
  getDiff: (repoId, { path, origPath }, area) => ipcRenderer.invoke(CHANNELS.getDiff, repoId, { path, origPath }, area),
  stageFiles: (repoId, paths) => ipcRenderer.invoke(CHANNELS.stageFiles, repoId, paths),
  unstageFiles: (repoId, paths) => ipcRenderer.invoke(CHANNELS.unstageFiles, repoId, paths),
  commit: (repoId, message) => ipcRenderer.invoke(CHANNELS.commit, repoId, message),
  uncommit: (repoId, hash) => ipcRenderer.invoke(CHANNELS.uncommit, repoId, hash),
  ignore: (repoId, path, scope) => ipcRenderer.invoke(CHANNELS.ignore, repoId, path, scope),
  push: (repoId, branch, setUpstream) => ipcRenderer.invoke(CHANNELS.push, repoId, branch, setUpstream),
  fetch: (repoId) => ipcRenderer.invoke(CHANNELS.fetch, repoId),
  publish: (repoId, branch, url) => ipcRenderer.invoke(CHANNELS.publish, repoId, branch, url),
  createAndPublish: (repoId, branch, name, isPrivate) =>
    ipcRenderer.invoke(CHANNELS.createAndPublish, repoId, branch, name, isPrivate),
  switchBranch: (repoId, branch, fromOrigin) => ipcRenderer.invoke(CHANNELS.switchBranch, repoId, branch, fromOrigin),
  createBranch: (repoId, branch) => ipcRenderer.invoke(CHANNELS.createBranch, repoId, branch),
  getLog: (repoId, skip) => ipcRenderer.invoke(CHANNELS.getLog, repoId, skip),
  getUnpushed: (repoId) => ipcRenderer.invoke(CHANNELS.getUnpushed, repoId),
  getCommitFiles: (repoId, hash) => ipcRenderer.invoke(CHANNELS.getCommitFiles, repoId, hash),
  getCommitDiff: (repoId, hash, { path, origPath }) =>
    ipcRenderer.invoke(CHANNELS.getCommitDiff, repoId, hash, { path, origPath }),
  openRepoBash: (id, repoId, size) => ipcRenderer.invoke(CHANNELS.openRepoBash, id, repoId, size),

  listVpns: () => ipcRenderer.invoke(CHANNELS.listVpns),
  connectVpn: (name, allUsers, withLogin) => ipcRenderer.invoke(CHANNELS.connectVpn, name, allUsers, withLogin),
  disconnectVpn: (name, allUsers) => ipcRenderer.invoke(CHANNELS.disconnectVpn, name, allUsers),
  addVpn: (input) => ipcRenderer.invoke(CHANNELS.addVpn, input),
  openVpnSettings: () => ipcRenderer.invoke(CHANNELS.openVpnSettings),
  onNetworkChanged: (callback) => subscribe(CHANNELS.networkChanged, callback)
}

contextBridge.exposeInMainWorld('sathu', api)
