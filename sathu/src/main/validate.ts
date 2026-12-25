import type { ServerInput, TerminalSize } from '../shared/api'

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/

export function parseId(value: unknown): string {
  if (typeof value !== 'string' || !UUID.test(value)) throw new Error('invalid id')
  return value
}

export function parseString(value: unknown): string {
  if (typeof value !== 'string') throw new Error('expected a string')
  return value
}

export function parseBoolean(value: unknown): boolean {
  if (typeof value !== 'boolean') throw new Error('expected true or false')
  return value
}

/**
 * A note's name is its file name without `.md`, so it must not be able to point anywhere else.
 * Throws messages meant for the user, because new names come from a form.
 */
export function parseNoteName(value: unknown): string {
  const name = parseString(value)
  if (!name.trim()) throw new Error('ต้องใส่ชื่อ note')
  if (/[<>:"/\\|?*\p{Cc}]/u.test(name)) throw new Error('ชื่อ note ห้ามมี < > : " / \\ | ? *')
  if (/^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])\s*(\.|$)/i.test(name)) throw new Error(`Windows ไม่ให้ใช้ชื่อ ${name}`)
  if (name.length > 200) throw new Error('ชื่อ note ยาวเกิน 200 ตัวอักษร')
  return name
}

export function parseInteger(value: unknown, min: number, max: number): number {
  if (!Number.isInteger(value) || (value as number) < min || (value as number) > max) {
    throw new Error(`expected an integer from ${min} to ${max}`)
  }
  return value as number
}

export function parseSize(value: unknown): TerminalSize {
  if (typeof value !== 'object' || value === null) throw new Error('invalid terminal size')
  const { cols, rows } = value as Record<string, unknown>
  return { cols: parseInteger(cols, 1, 2000), rows: parseInteger(rows, 1, 2000) }
}

export function parseAnswers(value: unknown): string[] | null {
  if (value === null) return null
  if (!Array.isArray(value)) throw new Error('invalid answers')
  return value.map(parseString)
}

/** Throws messages meant for the user, because these values come from a form. */
export function parseServerInput(value: unknown): ServerInput {
  if (typeof value !== 'object' || value === null) throw new Error('invalid server')
  const raw = value as Record<string, unknown>
  const host = parseString(raw['host']).trim()
  const username = parseString(raw['username']).trim()
  const keyPath = parseString(raw['keyPath']).trim()
  const { auth, port } = raw

  // Letters, digits and the punctuation of host names, IPv4 and IPv6 (with a zone).
  if (!/^[\p{L}\p{M}\p{N}._:%-]{1,255}$/u.test(host)) throw new Error('host ไม่ถูกต้อง ใส่เฉพาะชื่อหรือ IP เช่น 10.0.0.5')
  if (!Number.isInteger(port) || (port as number) < 1 || (port as number) > 65535) {
    throw new Error('port ต้องเป็นเลข 1 ถึง 65535')
  }
  if (!username || /[\p{Cc}]/u.test(username)) throw new Error('ต้องใส่ username')
  if (auth !== 'password' && auth !== 'key') throw new Error('invalid auth')
  if (auth === 'key' && !keyPath) throw new Error('ต้องเลือกไฟล์ private key')

  return {
    id: raw['id'] === null ? null : parseId(raw['id']),
    name: parseString(raw['name']).trim() || `${username}@${host}`,
    host,
    port: port as number,
    username,
    auth,
    keyPath: auth === 'key' ? keyPath : '',
    savePassword: parseBoolean(raw['savePassword']),
    password: parseString(raw['password'])
  }
}
