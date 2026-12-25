import { TUNNEL_TYPES, type ChangedFile, type DiffArea, type ServerInput, type TerminalSize, type VpnInput } from '../shared/api.ts'
import type { IgnoreScope } from '../shared/ignore'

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

/** A path inside a repo, as git prints it. */
export function parseRepoPath(value: unknown): string {
  const path = parseString(value)
  if (!path || /\0|^[/\\]|^[a-z]:/i.test(path) || path.split(/[/\\]/).includes('..')) throw new Error('invalid path')
  // Git would add it as a link to a commit that exists only on this computer.
  if (path.endsWith('/')) throw new Error(`${path} เป็น git repo ซ้อนอยู่ข้างใน จึง stage จากที่นี่ไม่ได้`)
  return path
}

export function parseRepoPaths(value: unknown): string[] {
  if (!Array.isArray(value) || value.length === 0) throw new Error('invalid paths')
  return value.map(parseRepoPath)
}

export function parseHash(value: unknown): string {
  if (typeof value !== 'string' || !/^[0-9a-f]{40,64}$/.test(value)) throw new Error('invalid commit')
  return value
}

/** Throws messages meant for the user, because the address comes from a form. */
export function parseRemoteUrl(value: unknown): string {
  const url = parseString(value).trim()
  if (/^https:\/\/[^/]*@/i.test(url)) {
    throw new Error('อย่าใส่ username, password หรือ token ในที่อยู่ เพราะ git จะเก็บไว้แบบไม่เข้ารหัส')
  }
  // Only plain addresses. Git also knows forms that run a program.
  const https = /^https:\/\/[\w.-]+(:\d+)?\/[^\s?#]+$/i
  const ssh = /^(ssh:\/\/([\w.-]+@)?[\w.-]+(:\d+)?\/|[\w][\w.-]*@[\w][\w.-]*:)[^\s?#]+$/i
  if (!https.test(url) && !ssh.test(url)) {
    throw new Error('ที่อยู่ไม่ถูกต้อง ตัวอย่าง https://github.com/ชื่อผู้ใช้/ชื่อ-repo.git')
  }
  return url
}

/** Throws messages meant for the user, because the name comes from a form. */
export function parseGithubName(value: unknown): string {
  const name = parseString(value).trim()
  if (!/^[\w.-]{1,100}$/.test(name) || /^\.+$|\.git$/i.test(name)) {
    throw new Error('ชื่อ repo บน GitHub ใช้ได้เฉพาะ a-z, 0-9, - _ และ . และห้ามลงท้ายด้วย .git')
  }
  return name
}

export function parseDiffFile(value: unknown): Pick<ChangedFile, 'path' | 'origPath'> {
  if (typeof value !== 'object' || value === null) throw new Error('invalid file')
  const { path, origPath } = value as Record<string, unknown>
  return { path: parseRepoPath(path), origPath: origPath === null ? null : parseRepoPath(origPath) }
}

export function parseDiffArea(value: unknown): DiffArea {
  if (value !== 'staged' && value !== 'unstaged' && value !== 'untracked') throw new Error('invalid area')
  return value
}

export function parseIgnoreScope(value: unknown): IgnoreScope {
  if (value !== 'file' && value !== 'folder' && value !== 'extension') throw new Error('invalid scope')
  return value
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

/** Letters, digits and the punctuation of host names, IPv4 and IPv6 (with a zone). */
const HOST = /^[\p{L}\p{M}\p{N}._:%-]{1,255}$/u

/** Throws messages meant for the user, because these values come from a form. */
export function parseVpnInput(value: unknown): VpnInput {
  if (typeof value !== 'object' || value === null) throw new Error('invalid VPN')
  const raw = value as Record<string, unknown>
  const name = parseString(raw['name']).trim()
  const server = parseString(raw['server']).trim()
  const psk = parseString(raw['psk'])
  const tunnel = TUNNEL_TYPES.find((type) => type === raw['tunnel'])

  if (!/[\p{L}\p{N}]/u.test(name)) throw new Error('ต้องใส่ชื่อ VPN')
  // The rules of Windows, and no quotes or control characters.
  if (name.length > 200 || /^\.|[|<>?*\\/:;"\p{Cc}]/u.test(name)) {
    throw new Error('ชื่อ VPN ห้ามขึ้นต้นด้วยจุด ห้ามมี | < > ? * \\ / : ; " และห้ามยาวเกิน 200 ตัวอักษร')
  }
  if (!HOST.test(server)) throw new Error('server ไม่ถูกต้อง ใส่เฉพาะชื่อหรือ IP เช่น vpn.example.com')
  if (!tunnel) throw new Error('invalid tunnel type')
  if (/\p{Cc}/u.test(psk)) throw new Error('pre-shared key มีตัวอักษรที่ใช้ไม่ได้')
  return { name, server, tunnel, psk: tunnel === 'L2tp' ? psk : '' }
}

/** Throws messages meant for the user, because these values come from a form. */
export function parseServerInput(value: unknown): ServerInput {
  if (typeof value !== 'object' || value === null) throw new Error('invalid server')
  const raw = value as Record<string, unknown>
  const host = parseString(raw['host']).trim()
  const username = parseString(raw['username']).trim()
  const keyPath = parseString(raw['keyPath']).trim()
  const { auth, port } = raw

  if (!HOST.test(host)) throw new Error('host ไม่ถูกต้อง ใส่เฉพาะชื่อหรือ IP เช่น 10.0.0.5')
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
