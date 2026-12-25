import { app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, net, session, shell, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron'
import { release } from 'node:os'
import { join } from 'node:path'
import {
  CHANNELS,
  type OpenResult,
  type PushResult,
  type RepoInfo,
  type Result,
  type SaveResult,
  type UncommitResult,
  type TerminalSize,
  type VpnConnectResult
} from '../shared/api'
import {
  commit,
  createBranch,
  fetchRemotes,
  getCommitDiff,
  getCommitFiles,
  getDiff,
  getLog,
  getStatus,
  getUnpushed,
  ignore,
  publish,
  push,
  stage,
  switchBranch,
  uncommit,
  unstage
} from './git'
import { chooseBash, prepareBash, startBash } from './git-bash'
import { createAndPublish } from './github'
import { getFingerprint, saveFingerprint } from './known-hosts'
import { Notes } from './notes'
import { addNotice, onNoticeAdded, takeNotices } from './notices'
import { Prompts } from './prompts'
import { addRepo, forgetRepo, listRepos, repoPath, touchRepo } from './repos'
import { deleteServer, forgetHostKey, getSshTarget, listServers, saveServer } from './servers'
import { Sessions } from './sessions'
import { startSsh } from './ssh'
import {
  parseAnswers,
  parseBoolean,
  parseDiffArea,
  parseDiffFile,
  parseGithubName,
  parseHash,
  parseIgnoreScope,
  parseId,
  parseInteger,
  parseNoteName,
  parseRemoteUrl,
  parseRepoPath,
  parseRepoPaths,
  parseServerInput,
  parseSize,
  parseString,
  parseVpnInput
} from './validate'
import { Vpns, watchNetworks } from './vpn'
import { loadWindowState, MIN_HEIGHT, MIN_WIDTH, restoreBounds, saveWindowState } from './window-state'

let mainWindow: BrowserWindow | null = null

const sessions = new Sessions({
  data: (id, data) => mainWindow?.webContents.send(CHANNELS.sessionData, id, data),
  exit: (id, message) => mainWindow?.webContents.send(CHANNELS.sessionExit, id, message)
})
const prompts = new Prompts((id, prompt) => mainWindow?.webContents.send(CHANNELS.sessionPrompt, id, prompt))

const vpns = new Vpns()
const notes = new Notes(join(app.getPath('userData'), 'notes'), addNotice)

const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err))

/** For actions whose failure belongs next to the form or button that started them. */
async function toResult(action: () => void | Promise<void>): Promise<Result> {
  try {
    await action()
    return { ok: true }
  } catch (err) {
    return { ok: false, message: messageOf(err) }
  }
}

function assertOwnPage(event: IpcMainEvent | IpcMainInvokeEvent): void {
  if (!mainWindow || event.senderFrame !== mainWindow.webContents.mainFrame) {
    throw new Error('IPC call from an unknown sender')
  }
}

/**
 * Registers a handler that only answers the app's own page.
 * Arguments are `unknown` on purpose: each handler must validate them before use.
 */
function handle(channel: string, handler: (...args: unknown[]) => unknown): void {
  ipcMain.handle(channel, (event, ...args: unknown[]) => {
    assertOwnPage(event)
    return handler(...args)
  })
}

function registerHandlers(): void {
  onNoticeAdded(() => mainWindow?.webContents.send(CHANNELS.noticesAdded))
  handle(CHANNELS.takeNotices, () => takeNotices())

  handle(CHANNELS.prepareBash, () => prepareBash())
  handle(CHANNELS.chooseBash, () => (mainWindow ? chooseBash(mainWindow) : null))
  handle(CHANNELS.openBash, (id, size) => openBash(parseId(id), parseSize(size)))

  handle(CHANNELS.sessionWrite, (id, data) => sessions.write(parseId(id), parseString(data)))
  handle(CHANNELS.sessionResize, (id, size) => sessions.resize(parseId(id), parseSize(size)))
  handle(CHANNELS.sessionAck, (id, chars) =>
    sessions.ack(parseId(id), parseInteger(chars, 0, Number.MAX_SAFE_INTEGER))
  )
  handle(CHANNELS.sessionClose, (id) => sessions.close(parseId(id)))
  handle(CHANNELS.sessionAnswer, (id, answers) => prompts.answer(parseId(id), parseAnswers(answers)))

  handle(CHANNELS.listServers, () => listServers())
  handle(CHANNELS.saveServer, (input) => toResult(() => saveServer(parseServerInput(input))))
  handle(CHANNELS.deleteServer, (id) => toResult(() => deleteServer(parseId(id))))
  handle(CHANNELS.forgetHostKey, (id) => toResult(() => forgetHostKey(parseId(id))))
  handle(CHANNELS.chooseKeyFile, chooseKeyFile)
  handle(CHANNELS.openSsh, async (id, serverId, size): Promise<OpenResult> => {
    try {
      await openSsh(parseId(id), parseId(serverId), parseSize(size))
      return { ok: true }
    } catch (err) {
      return { ok: false, message: messageOf(err) }
    }
  })

  handle(CHANNELS.listNotes, (query) => notes.list(parseString(query)))
  handle(CHANNELS.readNote, (name) => notes.read(parseNoteName(name)))
  handle(CHANNELS.createNote, (name) => toResult(() => notes.create(parseNoteName(name))))
  handle(CHANNELS.renameNote, (name, newName) =>
    toResult(() => notes.rename(parseNoteName(name), parseNoteName(newName)))
  )
  handle(CHANNELS.deleteNote, (name) => toResult(() => shell.trashItem(notes.pathOf(parseNoteName(name)))))
  handle(CHANNELS.saveNote, saveNote)
  handle(CHANNELS.openNotesFolder, () =>
    toResult(async () => {
      const problem = await shell.openPath(notes.ensureFolder())
      if (problem) throw new Error(problem)
    })
  )

  handle(CHANNELS.listRepos, () => listRepos())
  handle(CHANNELS.chooseRepo, chooseRepo)
  handle(CHANNELS.touchRepo, (repoId) => touchRepo(parseId(repoId)))
  handle(CHANNELS.forgetRepo, (repoId) => forgetRepo(parseId(repoId)))
  handle(CHANNELS.getRepoStatus, (repoId) => getStatus(repoPath(parseId(repoId))))
  handle(CHANNELS.getDiff, (repoId, file, area) =>
    getDiff(repoPath(parseId(repoId)), { ...parseDiffFile(file), area: parseDiffArea(area) })
  )
  handle(CHANNELS.stageFiles, (repoId, paths) =>
    toResult(() => stage(repoPath(parseId(repoId)), parseRepoPaths(paths)))
  )
  handle(CHANNELS.unstageFiles, (repoId, paths) =>
    toResult(() => unstage(repoPath(parseId(repoId)), parseRepoPaths(paths)))
  )
  handle(CHANNELS.commit, (repoId, message) =>
    toResult(() => commit(repoPath(parseId(repoId)), parseString(message)))
  )
  handle(CHANNELS.uncommit, async (repoId, hash): Promise<UncommitResult> => {
    try {
      return { ok: true, commitMessage: await uncommit(repoPath(parseId(repoId)), parseHash(hash)) }
    } catch (err) {
      return { ok: false, message: messageOf(err) }
    }
  })
  handle(CHANNELS.ignore, (repoId, path, scope) =>
    toResult(() => ignore(repoPath(parseId(repoId)), parseRepoPath(path), parseIgnoreScope(scope)))
  )
  handle(CHANNELS.push, (repoId, branch, setUpstream) =>
    toPushResult(() => push(repoPath(parseId(repoId)), parseString(branch), parseBoolean(setUpstream)))
  )
  handle(CHANNELS.fetch, (repoId) => toResult(() => fetchRemotes(repoPath(parseId(repoId)))))
  handle(CHANNELS.publish, (repoId, branch, url) =>
    toPushResult(() => publish(repoPath(parseId(repoId)), parseString(branch), parseRemoteUrl(url)))
  )
  handle(CHANNELS.createAndPublish, (repoId, branch, name, isPrivate) =>
    toPushResult(() => {
      const wanted = { name: parseGithubName(name), isPrivate: parseBoolean(isPrivate) }
      // Electron's own fetch uses the proxy settings of Windows.
      return createAndPublish(repoPath(parseId(repoId)), parseString(branch), wanted, net.fetch.bind(net) as typeof fetch)
    })
  )
  handle(CHANNELS.switchBranch, (repoId, branch, fromOrigin) =>
    toResult(() => switchBranch(repoPath(parseId(repoId)), parseString(branch), parseBoolean(fromOrigin)))
  )
  handle(CHANNELS.createBranch, (repoId, branch) =>
    toResult(() => createBranch(repoPath(parseId(repoId)), parseString(branch)))
  )
  handle(CHANNELS.getLog, (repoId, skip) =>
    getLog(repoPath(parseId(repoId)), parseInteger(skip, 0, Number.MAX_SAFE_INTEGER))
  )
  handle(CHANNELS.getUnpushed, (repoId) => getUnpushed(repoPath(parseId(repoId))))
  handle(CHANNELS.getCommitFiles, (repoId, hash) => getCommitFiles(repoPath(parseId(repoId)), parseHash(hash)))
  handle(CHANNELS.getCommitDiff, (repoId, hash, file) =>
    getCommitDiff(repoPath(parseId(repoId)), parseHash(hash), parseDiffFile(file))
  )
  handle(CHANNELS.openRepoBash, (id, repoId, size) => openBash(parseId(id), parseSize(size), repoPath(parseId(repoId))))

  handle(CHANNELS.listVpns, () => vpns.list())
  handle(CHANNELS.connectVpn, async (name, allUsers, withLogin): Promise<VpnConnectResult> => {
    try {
      const key = { name: parseString(name), allUsers: parseBoolean(allUsers) }
      return await (parseBoolean(withLogin) ? vpns.connectWithLogin(key) : vpns.connect(key))
    } catch (err) {
      return { ok: false, needsLogin: false, message: messageOf(err) }
    }
  })
  handle(CHANNELS.disconnectVpn, async (name, allUsers): Promise<Result> => {
    try {
      return await vpns.disconnect({ name: parseString(name), allUsers: parseBoolean(allUsers) })
    } catch (err) {
      return { ok: false, message: messageOf(err) }
    }
  })
  handle(CHANNELS.addVpn, (input) => toResult(() => vpns.add(parseVpnInput(input))))
  handle(CHANNELS.openVpnSettings, () => toResult(() => shell.openExternal('ms-settings:network-vpn')))
  watchNetworks(() => mainWindow?.webContents.send(CHANNELS.networkChanged))

  ipcMain.on(CHANNELS.saveNoteNow, (event, name: unknown, text: unknown) => {
    // The page is blocked until it gets an answer, so nothing here may throw without one.
    try {
      assertOwnPage(event)
      event.returnValue = saveNote(name, text, false)
    } catch (err) {
      event.returnValue = { ok: false, message: messageOf(err) } satisfies SaveResult
    }
  })
}

async function toPushResult(action: () => Promise<PushResult>): Promise<PushResult> {
  try {
    return await action()
  } catch (err) {
    return { ok: false, reason: 'other', message: messageOf(err) }
  }
}

function openBash(id: string, size: TerminalSize, folder?: string): OpenResult {
  try {
    sessions.open(id, (events) => startBash(size, events, folder))
  } catch (err) {
    return { ok: false, message: `เปิด Git Bash ไม่ได้: ${messageOf(err)}` }
  }
  return { ok: true, conptyBuild: Number(release().split('.')[2]) }
}

async function chooseRepo(): Promise<RepoInfo | null> {
  if (!mainWindow) return null
  const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
    title: 'เลือกโฟลเดอร์ git repo',
    properties: ['openDirectory']
  })
  return canceled || !filePaths[0] ? null : addRepo(filePaths[0])
}

/** Has no `await`, so that saves reach the disk in the order they were asked for. */
function saveNote(name: unknown, text: unknown, overwrite: unknown): SaveResult {
  try {
    return notes.save(parseNoteName(name), parseString(text), parseBoolean(overwrite))
  } catch (err) {
    return { ok: false, message: messageOf(err) }
  }
}

/** Opens a link from a note in the system browser. */
function openLink(url: string): void {
  if (!/^https?:\/\//i.test(url)) {
    addNotice('เปิดลิงก์นี้ไม่ได้ เปิดได้เฉพาะลิงก์ http และ https')
    return
  }
  shell.openExternal(url).catch((err: unknown) => addNotice(`เปิดลิงก์ ${url} ไม่ได้: ${messageOf(err)}`))
}

async function chooseKeyFile(): Promise<string | null> {
  if (!mainWindow) return null
  const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
    title: 'เลือกไฟล์ private key',
    defaultPath: join(app.getPath('home'), '.ssh'),
    properties: ['openFile', 'showHiddenFiles']
  })
  return canceled ? null : (filePaths[0] ?? null)
}

async function openSsh(id: string, serverId: string, size: TerminalSize): Promise<void> {
  const target = await getSshTarget(serverId)
  sessions.open(id, (events) =>
    startSsh(target, size, events, {
      ask: (request) => prompts.ask(id, request),
      cancelQuestions: () => prompts.cancelSession(id),
      knownFingerprint: () => getFingerprint(target.host, target.port),
      trustFingerprint: (fingerprint) => {
        try {
          saveFingerprint(target.host, target.port, fingerprint)
        } catch (err) {
          addNotice(`จำ host key ของ ${target.host} ไม่ได้ ครั้งหน้าต้องยืนยันใหม่: ${messageOf(err)}`)
        }
      }
    })
  )
}

function createWindow(): void {
  const { value: state, problem } = loadWindowState()
  if (problem) addNotice(problem)

  const win = new BrowserWindow({
    ...(state.x !== undefined && { x: state.x, y: state.y }),
    width: state.width,
    height: state.height,
    minWidth: MIN_WIDTH,
    minHeight: MIN_HEIGHT,
    show: false,
    title: 'Sathu',
    backgroundColor: '#16181d',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })
  mainWindow = win
  restoreBounds(win, state)

  // The window only ever shows the app's own page. Links open in the system browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    openLink(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (event) => {
    if (event.url === win.webContents.getURL()) return
    event.preventDefault()
    openLink(event.url)
  })

  // A reloaded or crashed page has lost its terminals, so end their processes too.
  win.webContents.on('did-navigate', () => void sessions.closeAll())
  win.webContents.on('render-process-gone', (_event, { reason }) => {
    void sessions.closeAll()
    if (reason !== 'clean-exit') dialog.showErrorBox('Sathu', `หน้าแอปหยุดทำงาน (${reason}) ปิดแล้วเปิดแอปใหม่`)
  })

  win.once('ready-to-show', () => {
    if (state.maximized) win.maximize()
    win.show()
  })
  win.on('close', () => {
    try {
      saveWindowState(win)
    } catch (err) {
      dialog.showErrorBox('Sathu', `บันทึกขนาดหน้าต่างไม่ได้: ${messageOf(err)}`)
    }
  })
  win.on('closed', () => {
    mainWindow = null
  })

  const devUrl = app.isPackaged ? undefined : process.env['ELECTRON_RENDERER_URL']
  const loading = devUrl ? win.loadURL(devUrl) : win.loadFile(join(__dirname, '../renderer/index.html'))
  loading.catch((err: Error) => {
    dialog.showErrorBox('Sathu', `เปิดหน้าแอปไม่ได้: ${err.message}`)
    app.quit()
  })
}

// The same as appId in electron-builder.yml, so that a pinned icon and its window share one place in the taskbar.
if (app.isPackaged) app.setAppUserModelId('local.sathu')

void app.whenReady().then(() => {
  nativeTheme.themeSource = 'dark'
  // The default menu binds Ctrl+W and Ctrl+R, which belong to the shell in a terminal app.
  Menu.setApplicationMenu(null)
  // The copy buttons in notes write to the clipboard. Nothing else is allowed.
  session.defaultSession.setPermissionRequestHandler((_contents, permission, callback) =>
    callback(permission === 'clipboard-sanitized-write')
  )
  registerHandlers()
  createWindow()
})

app.on('window-all-closed', () => app.quit())

let shellsEnded = false
app.on('will-quit', (event) => {
  if (shellsEnded) return
  event.preventDefault()
  void sessions.closeAll().then(() => {
    shellsEnded = true
    // Electron ignores a quit that is requested while it is still handling this one.
    setImmediate(() => app.quit())
  })
})
