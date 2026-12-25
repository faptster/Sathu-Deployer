type Listener = (message: string) => void

let listener: Listener | null = null
let waiting: string[] = []

/** Shows a message at the top of the window until the user dismisses it. */
export function showNotice(message: string): void {
  if (listener) listener(message)
  else waiting.push(message)
}

export function reportError(err: unknown): void {
  showNotice(`เกิดข้อผิดพลาด: ${err instanceof Error ? err.message : String(err)}`)
}

export function listenNotices(next: Listener): () => void {
  listener = next
  waiting.forEach(next)
  waiting = []
  return () => {
    listener = null
  }
}
