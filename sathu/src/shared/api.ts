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
  // main -> renderer
  noticesAdded: 'app:notices-added',
  sessionData: 'session:data',
  sessionExit: 'session:exit'
} as const

export type Result = { ok: true } | { ok: false; message: string }

export interface TerminalSize {
  cols: number
  rows: number
}

export type OpenResult = { ok: true; conptyBuild?: number } | { ok: false; message: string }

export interface SessionListener {
  onData(data: string): void
  onExit(message: string): void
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
}
