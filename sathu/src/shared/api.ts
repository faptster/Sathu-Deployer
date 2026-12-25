/** IPC channel names. The preload script is the only renderer-side user of these. */
export const CHANNELS = {
  takeNotices: 'app:take-notices',
  prepareBash: 'bash:prepare',
  chooseBash: 'bash:choose',
  openBash: 'bash:open',
  sessionWrite: 'session:write',
  sessionResize: 'session:resize',
  sessionAck: 'session:ack',
  sessionClose: 'session:close',
  sessionAnswer: 'session:answer',
  listServers: 'ssh:list',
  saveServer: 'ssh:save',
  deleteServer: 'ssh:delete',
  forgetHostKey: 'ssh:forget-host-key',
  chooseKeyFile: 'ssh:choose-key-file',
  openSsh: 'ssh:open',
  listNotes: 'notes:list',
  readNote: 'notes:read',
  createNote: 'notes:create',
  renameNote: 'notes:rename',
  deleteNote: 'notes:delete',
  saveNote: 'notes:save',
  saveNoteNow: 'notes:save-now',
  openNotesFolder: 'notes:open-folder',
  // main -> renderer
  noticesAdded: 'app:notices-added',
  sessionData: 'session:data',
  sessionExit: 'session:exit',
  sessionPrompt: 'session:prompt'
} as const

export type Result = { ok: true } | { ok: false; message: string }

export interface TerminalSize {
  cols: number
  rows: number
}

export type OpenResult = { ok: true; conptyBuild?: number } | { ok: false; message: string }

/** A question the user must answer before a session can go on. */
export type PromptRequest =
  | { kind: 'host-key'; address: string; keyType: string; fingerprint: string }
  | { kind: 'input'; title: string; text?: string; fields: { label: string; secret: boolean }[] }

export type Prompt = PromptRequest & { id: string }

export type SshAuth = 'password' | 'key'

/** What the renderer may know about a saved server. The password itself never leaves the main process. */
export interface ServerInfo {
  id: string
  name: string
  host: string
  port: number
  username: string
  auth: SshAuth
  keyPath: string
  /** A password, or a passphrase when `auth` is `key`, is saved. */
  hasPassword: boolean
  hostFingerprint: string | null
}

export interface ServerInput {
  /** Null adds a new server. */
  id: string | null
  name: string
  host: string
  port: number
  username: string
  auth: SshAuth
  keyPath: string
  savePassword: boolean
  /** Empty keeps the password that is already saved. */
  password: string
}

export interface ServerList {
  servers: ServerInfo[]
  /** False if Windows cannot encrypt, in which case passwords are asked for every time. */
  canSavePassword: boolean
}

export type SaveResult =
  | { ok: true }
  /** `changedOutside`: the file is no longer what the app last read or wrote, so nothing was saved. */
  | { ok: false; message: string; changedOutside?: true }

export interface SessionListener {
  onData(data: string): void
  onExit(message: string): void
  onPrompt(prompt: Prompt): void
}

/** Everything the renderer may ask the main process to do, exposed as `window.sathu`. */
export interface SathuApi {
  /** Returns problems the main process hit since the last call, for display to the user. */
  takeNotices(): Promise<string[]>
  /** Calls back when there are new notices to take. */
  onNoticesAdded(callback: () => void): () => void

  /** Checks that Git Bash can be found. */
  prepareBash(): Promise<Result>
  /** Lets the user pick bash.exe. Null means they cancelled. */
  chooseBash(): Promise<Result | null>
  /** Starts Git Bash as terminal session `id`, a UUID made by the caller. */
  openBash(id: string, size: TerminalSize): Promise<OpenResult>

  /** Sessions are terminals of any kind. Listen before opening, so that no output is missed. */
  listenSession(id: string, listener: SessionListener): () => void
  writeSession(id: string, data: string): Promise<void>
  resizeSession(id: string, size: TerminalSize): Promise<void>
  /** Reports output as displayed. The main process pauses a session that gets too far ahead. */
  ackSession(id: string, chars: number): Promise<void>
  closeSession(id: string): Promise<void>
  /** Null cancels. A confirmed host key is an empty list. */
  answerPrompt(promptId: string, answers: string[] | null): Promise<void>

  listServers(): Promise<ServerList>
  saveServer(input: ServerInput): Promise<Result>
  deleteServer(id: string): Promise<Result>
  /** Forgets the host key, so that the next connection asks to confirm it again. */
  forgetHostKey(serverId: string): Promise<Result>
  /** Lets the user pick a private key file. Null means they cancelled. */
  chooseKeyFile(): Promise<string | null>
  /** Starts connecting. Progress, failures and prompts arrive through the session listener. */
  openSsh(id: string, serverId: string, size: TerminalSize): Promise<OpenResult>

  /** Notes are `.md` files, known by their file name without the extension. An empty query lists all of them. */
  listNotes(query: string): Promise<string[]>
  readNote(name: string): Promise<string>
  createNote(name: string): Promise<Result>
  renameNote(name: string, newName: string): Promise<Result>
  /** Moves the note to the Recycle Bin. */
  deleteNote(name: string): Promise<Result>
  /** `overwrite` saves even if another program changed the file. */
  saveNote(name: string, text: string, overwrite: boolean): Promise<SaveResult>
  /** Blocks until the note is on disk. Only for when the window is closing. */
  saveNoteNow(name: string, text: string): SaveResult
  openNotesFolder(): Promise<Result>
}
