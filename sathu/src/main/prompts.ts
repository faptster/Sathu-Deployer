import { randomUUID } from 'node:crypto'
import type { Prompt, PromptRequest } from '../shared/api'

interface Pending {
  sessionId: string
  request: PromptRequest
  resolve(answers: string[] | null): void
}

/** Questions waiting for the user. Each one belongs to a session and is dropped with it. */
export class Prompts {
  readonly #pending = new Map<string, Pending>()
  readonly #show: (sessionId: string, prompt: Prompt) => void

  constructor(show: (sessionId: string, prompt: Prompt) => void) {
    this.#show = show
  }

  /** Resolves to null if the user cancels or the session ends. */
  ask(sessionId: string, request: PromptRequest): Promise<string[] | null> {
    return new Promise((resolve) => {
      const id = randomUUID()
      this.#pending.set(id, { sessionId, request, resolve })
      this.#show(sessionId, { ...request, id })
    })
  }

  answer(id: string, answers: string[] | null): void {
    const pending = this.#pending.get(id)
    // The session may have ended while the user was typing.
    if (!pending) return
    const expected = pending.request.kind === 'input' ? pending.request.fields.length : 0
    if (answers && answers.length !== expected) throw new Error('wrong number of answers')
    this.#pending.delete(id)
    pending.resolve(answers)
  }

  cancelSession(sessionId: string): void {
    for (const [id, pending] of this.#pending) {
      if (pending.sessionId === sessionId) this.answer(id, null)
    }
  }
}
