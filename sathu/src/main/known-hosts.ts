import { Store } from './store'

/** Maps host:port to the SHA256 fingerprint the user confirmed. */
type KnownHosts = Record<string, string>

function parseKnownHosts(data: unknown): KnownHosts {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) throw new Error('known hosts must be an object')
  for (const value of Object.values(data)) {
    if (typeof value !== 'string') throw new Error('fingerprint must be a string')
  }
  return data as KnownHosts
}

const store = new Store<KnownHosts>('known-hosts.json', parseKnownHosts, {})

const keyFor = (host: string, port: number): string => `${host.toLowerCase()}:${port}`

export function getFingerprint(host: string, port: number): string | null {
  const known = store.read()
  const key = keyFor(host, port)
  return Object.hasOwn(known, key) ? (known[key] ?? null) : null
}

export function saveFingerprint(host: string, port: number, fingerprint: string): void {
  store.write({ ...store.read(), [keyFor(host, port)]: fingerprint })
}

export function forgetFingerprint(host: string, port: number): void {
  const { [keyFor(host, port)]: _forgotten, ...rest } = store.read()
  store.write(rest)
}
