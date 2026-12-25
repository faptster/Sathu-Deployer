type Listener = (message: string) => void

let listener: Listener | null = null
let waiting: string[] = []

/** Shows a message at the top of the window until the user dismisses it. */
export function showNotice(message: string): void {
  if (listener) listener(message)
  else waiting.push(message)
}

/** Electron puts the channel name in front of errors from the main process. */
export function errorText(err: unknown): string {
  const text = err instanceof Error ? err.message : String(err)
  return text.replace(/^Error invoking remote method '[^']*': (Error: )?/, '')
}

export function reportError(err: unknown): void {
  showNotice(`เกิดข้อผิดพลาด: ${errorText(err)}`)
}

export function listenNotices(next: Listener): () => void {
  listener = next
  waiting.forEach(next)
  waiting = []
  return () => {
    listener = null
  }
}
