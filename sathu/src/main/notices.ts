let pending: string[] = []
let notify: () => void = () => {}

export function onNoticeAdded(callback: () => void): void {
  notify = callback
}

/** Queues a message for the UI, which shows it until the user dismisses it. */
export function addNotice(message: string): void {
  pending.push(message)
  notify()
}

export function takeNotices(): string[] {
  const taken = pending
  pending = []
  return taken
}
