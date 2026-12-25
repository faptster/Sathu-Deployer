import type { TerminalSize } from '../shared/api'

/** What a terminal is connected to: a local shell or, later, an SSH channel. */
export interface SessionBackend {
  write(data: string): void
  resize(size: TerminalSize): void
  pause(): void
  resume(): void
  /** Resolves when the session has really ended. */
  kill(): Promise<void>
}

export interface SessionEvents {
  onData(data: string): void
  /** `message` is shown to the user. */
  onExit(message: string): void
}

interface Session {
  backend: SessionBackend
  /** Characters sent to the renderer that it has not displayed yet. */
  unacked: number
  paused: boolean
}

// Without a limit, a command that floods the screen fills memory and Ctrl+C seems to do nothing.
const PAUSE_ABOVE = 200_000
const RESUME_BELOW = 50_000

export class Sessions {
  readonly #sessions = new Map<string, Session>()
  readonly #ending = new Set<Promise<void>>()
  readonly #output: { data(id: string, data: string): void; exit(id: string, message: string): void }

  constructor(output: { data(id: string, data: string): void; exit(id: string, message: string): void }) {
    this.#output = output
  }

  /** `start` must call its events asynchronously. Whatever it throws is passed on. */
  open(id: string, start: (events: SessionEvents) => SessionBackend): void {
    if (this.#sessions.has(id)) throw new Error('session id already in use')
    const backend = start({
      onData: (data) => {
        const session = this.#sessions.get(id)
        if (!session) return
        session.unacked += data.length
        if (!session.paused && session.unacked > PAUSE_ABOVE) {
          session.paused = true
          backend.pause()
        }
        this.#output.data(id, data)
      },
      onExit: (message) => {
        if (this.#sessions.delete(id)) this.#output.exit(id, message)
      }
    })
    this.#sessions.set(id, { backend, unacked: 0, paused: false })
  }

  // A session can end while a request for it is on its way, so an unknown id is not an error.

  write(id: string, data: string): void {
    this.#sessions.get(id)?.backend.write(data)
  }

  resize(id: string, size: TerminalSize): void {
    this.#sessions.get(id)?.backend.resize(size)
  }

  ack(id: string, chars: number): void {
    const session = this.#sessions.get(id)
    if (!session) return
    session.unacked = Math.max(0, session.unacked - chars)
    if (session.paused && session.unacked < RESUME_BELOW) {
      session.paused = false
      session.backend.resume()
    }
  }

  close(id: string): void {
    const session = this.#sessions.get(id)
    if (!session) return
    this.#sessions.delete(id)
    const ending = session.backend.kill().finally(() => this.#ending.delete(ending))
    this.#ending.add(ending)
  }

  /** Resolves when every session has ended, including ones closed earlier, or after `timeoutMs`. */
  async closeAll(timeoutMs = 10_000): Promise<void> {
    for (const id of [...this.#sessions.keys()]) this.close(id)
    if (this.#ending.size === 0) return
    let timer: NodeJS.Timeout | undefined
    const timeout = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, timeoutMs)
    })
    await Promise.race([Promise.allSettled(this.#ending), timeout])
    clearTimeout(timer)
  }
}
