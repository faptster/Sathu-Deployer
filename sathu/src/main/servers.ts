import { safeStorage } from 'electron'
import { randomUUID } from 'node:crypto'
import type { ServerInput, ServerList, SshAuth } from '../shared/api'
import { forgetFingerprint, getFingerprint } from './known-hosts'
import { addNotice } from './notices'
import type { SshTarget } from './ssh'
import { Store } from './store'

interface SavedServer {
  id: string
  name: string
  host: string
  port: number
  username: string
  auth: SshAuth
  keyPath: string
  /** Password or passphrase, encrypted by safeStorage, in base64. */
  secret?: string
}

function parseServers(data: unknown): SavedServer[] {
  if (!Array.isArray(data)) throw new Error('servers must be a list')
  return data.map((item: Record<string, unknown> | null) => {
    const strings = [item?.['id'], item?.['name'], item?.['host'], item?.['username'], item?.['keyPath']]
    const valid =
      strings.every((value) => typeof value === 'string') &&
      Number.isInteger(item?.['port']) &&
      (item?.['auth'] === 'password' || item?.['auth'] === 'key') &&
      ['string', 'undefined'].includes(typeof item['secret'])
    if (!valid) throw new Error('invalid server entry')
    return item as unknown as SavedServer
  })
}

const store = new Store<SavedServer[]>('servers.json', parseServers, [])

function findServer(id: string): SavedServer {
  const server = store.read().find((item) => item.id === id)
  if (!server) throw new Error('ไม่พบ server นี้ อาจถูกลบไปแล้ว')
  return server
}

export async function listServers(): Promise<ServerList> {
  const canSavePassword = await safeStorage.isAsyncEncryptionAvailable()
  const servers = store.read().map(({ secret, ...server }) => ({
    ...server,
    hasPassword: secret !== undefined,
    hostFingerprint: getFingerprint(server.host, server.port)
  }))
  return { servers, canSavePassword }
}

export async function saveServer({ savePassword, password, ...input }: ServerInput): Promise<void> {
  let newSecret: string | undefined
  if (savePassword && password) {
    if (!(await safeStorage.isAsyncEncryptionAvailable())) {
      throw new Error('Windows เข้ารหัส password ไม่ได้ตอนนี้ จึงบันทึกไม่ได้ ให้เลือกถามทุกครั้งแทน')
    }
    newSecret = (await safeStorage.encryptStringAsync(password)).toString('base64')
  }

  // Nothing below waits, so two saves cannot overwrite each other's changes.
  const servers = store.read()
  const index = servers.findIndex((item) => item.id === input.id)
  if (input.id !== null && index === -1) throw new Error('ไม่พบ server นี้ อาจถูกลบไปแล้ว')
  const old = servers[index]
  const secret = savePassword ? (newSecret ?? (old?.auth === input.auth ? old.secret : undefined)) : undefined
  if (savePassword && !secret && input.auth === 'password') {
    throw new Error('ต้องใส่ password หรือเลือกให้ถามทุกครั้ง')
  }

  const server: SavedServer = { ...input, id: input.id ?? randomUUID(), ...(secret && { secret }) }
  store.write(old ? servers.with(index, server) : [...servers, server])
}

export function deleteServer(id: string): void {
  store.write(store.read().filter((item) => item.id !== id))
}

export function forgetHostKey(serverId: string): void {
  const { host, port } = findServer(serverId)
  forgetFingerprint(host, port)
}

export async function getSshTarget(id: string): Promise<SshTarget> {
  const { secret, host, port, username, auth, keyPath } = findServer(id)
  const target: SshTarget = { host, port, username, auth, keyPath }
  if (!secret) return target
  try {
    const { result } = await safeStorage.decryptStringAsync(Buffer.from(secret, 'base64'))
    return { ...target, secret: result }
  } catch {
    addNotice(`ถอดรหัส password ที่บันทึกไว้ของ ${username}@${host} ไม่ได้ จึงต้องใส่ใหม่ แก้ได้ที่หน้าแก้ไข server`)
    return target
  }
}
