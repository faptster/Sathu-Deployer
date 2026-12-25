import type { IgnoreScope } from './ignore'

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
  listRepos: 'git:list-repos',
  chooseRepo: 'git:choose-repo',
  touchRepo: 'git:touch-repo',
  forgetRepo: 'git:forget-repo',
  getRepoStatus: 'git:status',
  getDiff: 'git:diff',
  stageFiles: 'git:stage',
  unstageFiles: 'git:unstage',
  commit: 'git:commit',
  uncommit: 'git:uncommit',
  ignore: 'git:ignore',
  push: 'git:push',
  fetch: 'git:fetch',
  publish: 'git:publish',
  createAndPublish: 'git:create-and-publish',
  switchBranch: 'git:switch-branch',
  createBranch: 'git:create-branch',
  getLog: 'git:log',
  getUnpushed: 'git:unpushed',
  getCommitFiles: 'git:commit-files',
  getCommitDiff: 'git:commit-diff',
  openRepoBash: 'git:open-bash',
  listVpns: 'vpn:list',
  connectVpn: 'vpn:connect',
  disconnectVpn: 'vpn:disconnect',
  addVpn: 'vpn:add',
  openVpnSettings: 'vpn:open-settings',
  // main -> renderer
  noticesAdded: 'app:notices-added',
  sessionData: 'session:data',
  sessionExit: 'session:exit',
  sessionPrompt: 'session:prompt',
  networkChanged: 'vpn:network-changed'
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

export interface RepoInfo {
  id: string
  path: string
}

/** Modified, type changed, added, deleted, renamed, copied, unmerged (in conflict), untracked. */
export type ChangeKind = 'M' | 'T' | 'A' | 'D' | 'R' | 'C' | 'U' | '?'

export interface ChangedFile {
  /** Relative to the repo, with `/`. Ends with `/` if it is another repo inside this one. */
  path: string
  /** The path before a rename or copy. */
  origPath: string | null
  staged: ChangeKind | null
  unstaged: ChangeKind | null
}

export interface RepoStatus {
  /** Null if no branch is checked out. */
  branch: string | null
  upstream: string | null
  /** The newest commit. Null if there is none yet. */
  head: string | null
  branches: string[]
  /** Branches on origin that are not here yet, as of the last fetch. Without `origin/`. */
  remoteBranches: string[]
  hasOrigin: boolean
  /** Commits that are not on the upstream, or on no remote if there is no upstream. */
  unpushed: number
  /** Commits on the upstream that are not here, as of the last fetch. */
  behind: number
  files: ChangedFile[]
}

export interface CommitInfo {
  hash: string
  parents: string[]
  author: string
  /** ISO 8601. */
  date: string
  message: string
}

export interface CommitFile {
  path: string
  origPath: string | null
  kind: ChangeKind
}

export type DiffArea = 'staged' | 'unstaged' | 'untracked'

export interface FileDiff {
  text: string
  /** Only the first part of a very long diff is given. */
  cut: boolean
}

/** `commitMessage` is the message of the commit that was undone. */
export type UncommitResult = { ok: true; commitMessage: string } | { ok: false; message: string }

export type PushResult =
  | { ok: true }
  | { ok: false; reason: 'no-upstream' | 'remote-newer' | 'use-terminal' | 'other'; message: string }

export type SaveResult =
  | { ok: true }
  /** `changedOutside`: the file is no longer what the app last read or wrote, so nothing was saved. */
  | { ok: false; message: string; changedOutside?: true }

/** `unknown` is a state of Windows that says neither connected nor disconnected. */
export type VpnState = 'connected' | 'connecting' | 'disconnected' | 'unknown'

/** A VPN is known by `name` and `allUsers` together. */
export interface VpnInfo {
  name: string
  server: string
  /** As Windows calls it, such as `L2tp`. */
  tunnel: string
  state: VpnState
  /** Set up for every account of this computer, not just for this one. */
  allUsers: boolean
}

/** `needsLogin`: Windows has no login that works, so the user has to type one in its own window. */
export type VpnConnectResult = { ok: true } | { ok: false; needsLogin: boolean; message: string }

export const TUNNEL_TYPES = ['Automatic', 'L2tp', 'Ikev2', 'Sstp', 'Pptp'] as const
export type TunnelType = (typeof TUNNEL_TYPES)[number]

export interface VpnInput {
  name: string
  server: string
  tunnel: TunnelType
  /** Pre-shared key, only for L2TP. Empty if a certificate is used. Windows keeps it, not the app. */
  psk: string
}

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

  /** The repos opened before, the last one first. */
  listRepos(): Promise<RepoInfo[]>
  /** Lets the user pick a folder in a repo. Null means they cancelled. */
  chooseRepo(): Promise<RepoInfo | null>
  /** Remembers this repo as the last one opened. */
  touchRepo(repoId: string): Promise<void>
  /** Takes the repo off the list, without touching the folder. */
  forgetRepo(repoId: string): Promise<void>
  getRepoStatus(repoId: string): Promise<RepoStatus>
  getDiff(repoId: string, file: Pick<ChangedFile, 'path' | 'origPath'>, area: DiffArea): Promise<FileDiff>
  stageFiles(repoId: string, paths: string[]): Promise<Result>
  unstageFiles(repoId: string, paths: string[]): Promise<Result>
  /** Commits what is staged. */
  commit(repoId: string, message: string): Promise<Result>
  /** Undoes the newest commit, which must be `hash` and not be on a remote yet. Its changes stay staged. */
  uncommit(repoId: string, hash: string): Promise<UncommitResult>
  /** Adds a line to the .gitignore in the top folder of the repo. */
  ignore(repoId: string, path: string, scope: IgnoreScope): Promise<Result>
  /** `setUpstream` runs `git push -u origin <branch>`, which the user must have agreed to. Never forces. */
  push(repoId: string, branch: string, setUpstream: boolean): Promise<PushResult>
  /** Gets what is new on the remotes, without changing any file or local branch. */
  fetch(repoId: string): Promise<Result>
  /** Adds `url` as origin and pushes there for the first time. If that fails for good, origin is removed again. */
  publish(repoId: string, branch: string, url: string): Promise<PushResult>
  /** Makes a new repo in the user's GitHub account, adds it as origin and pushes there. */
  createAndPublish(repoId: string, branch: string, name: string, isPrivate: boolean): Promise<PushResult>
  /** `fromOrigin` makes a local branch for one that is only on origin. Never throws away changes. */
  switchBranch(repoId: string, branch: string, fromOrigin: boolean): Promise<Result>
  /** Makes a branch at the current commit and switches to it. */
  createBranch(repoId: string, branch: string): Promise<Result>
  /** One page of commits from the current one back, newest first, without the first `skip`. */
  getLog(repoId: string, skip: number): Promise<{ commits: CommitInfo[]; more: boolean }>
  /** The hashes of the commits that `RepoStatus.unpushed` counts. */
  getUnpushed(repoId: string): Promise<string[]>
  /** What a commit changed. A merge is compared with its first parent. */
  getCommitFiles(repoId: string, hash: string): Promise<CommitFile[]>
  getCommitDiff(repoId: string, hash: string, file: Pick<CommitFile, 'path' | 'origPath'>): Promise<FileDiff>
  /** Like `openBash`, but starts in the repo. */
  openRepoBash(id: string, repoId: string, size: TerminalSize): Promise<OpenResult>

  /** The VPNs of Windows. Takes about a second. */
  listVpns(): Promise<VpnInfo[]>
  /**
   * Connects with the login that Windows has saved. `withLogin` opens the login window of Windows
   * instead, and answers once that window is closed.
   */
  connectVpn(name: string, allUsers: boolean, withLogin: boolean): Promise<VpnConnectResult>
  disconnectVpn(name: string, allUsers: boolean): Promise<Result>
  addVpn(input: VpnInput): Promise<Result>
  /** Opens the VPN page of Windows Settings. */
  openVpnSettings(): Promise<Result>
  /** Calls back when a network adapter came or went, which may be a VPN. */
  onNetworkChanged(callback: () => void): () => void
}
