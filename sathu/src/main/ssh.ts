import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { connect, type Socket } from 'node:net'
import { StringDecoder } from 'node:string_decoder'
import ssh2, { type AnyAuthMethod, type ClientChannel, type ParsedKey } from 'ssh2'
import type { PromptRequest, SshAuth, TerminalSize } from '../shared/api'
import type { SessionBackend, SessionEvents } from './sessions'

export interface SshTarget {
  host: string
  port: number
  username: string
  auth: SshAuth
  keyPath: string
  /** The saved password, or the passphrase of the key. */
  secret?: string
}

export interface SshHooks {
  /** Asks the user. Null means cancelled. */
  ask(request: PromptRequest): Promise<string[] | null>
  /** Drops any question that is still open. */
  cancelQuestions(): void
  knownFingerprint(): string | null
  /** Called after the user has confirmed a host key that was not known. */
  trustFingerprint(fingerprint: string): void
}

// ssh2 is CommonJS, and Node cannot see its named exports when it runs the tests.
const { Client, utils } = ssh2

/** Covers the network and the login, but not the time the user takes to answer. */
const CONNECT_TIMEOUT_MS = 20_000
const KEEPALIVE_MS = 15_000
const KEEPALIVE_MISSES = 3

const VPN_HINT = 'ถ้า server อยู่หลัง VPN ให้เช็คว่าต่อ VPN แล้ว'

/** Ends a login attempt with a message for the user. */
class LoginError extends Error {}

/** Same format as `ssh-keygen -l`. */
export const fingerprintOf = (hostKey: Buffer): string =>
  `SHA256:${createHash('sha256').update(hostKey).digest('base64').replace(/=+$/, '')}`

/** An SSH key starts with the length and the name of its type. */
const keyTypeOf = (hostKey: Buffer): string => hostKey.subarray(4, 4 + hostKey.readUInt32BE(0)).toString('latin1')

function describeError(err: Error & { code?: string; level?: string }, { host, port }: SshTarget): string {
  switch (err.code) {
    case 'ENOTFOUND':
    case 'EAI_AGAIN':
    case 'ENODATA':
      return `หา host ไม่เจอ: ${host} เช็คตัวสะกดและอินเทอร์เน็ต ${VPN_HINT}`
    case 'ECONNREFUSED':
      return `ต่อไม่ติด: ${host} ไม่รับการเชื่อมต่อที่ port ${port} เช็ค port และดูว่า SSH บน server ทำงานอยู่ ${VPN_HINT}`
    case 'ETIMEDOUT':
    case 'EHOSTUNREACH':
    case 'ENETUNREACH':
      return `ต่อไม่ติด: ${host}:${port} ไม่ตอบ (${err.code}) ${VPN_HINT}`
    case 'ECONNRESET':
    case 'EPIPE':
    case 'ECONNABORTED':
      return `การเชื่อมต่อหลุด (${err.code})`
  }
  if (err.message === 'Keepalive timeout') return 'การเชื่อมต่อหลุด: server ไม่ตอบสนอง'
  if (err.message === 'Connection lost before handshake') {
    return `ต่อไม่ติด: ${host} ปิดการเชื่อมต่อก่อนเริ่ม SSH เช็ค port ${port} เพราะอาจไม่ใช่ SSH`
  }
  return `SSH ผิดพลาด: ${err.message}`
}

export function startSsh(target: SshTarget, initialSize: TerminalSize, events: SessionEvents, hooks: SshHooks): SessionBackend {
  const { host, port, username } = target
  const address = `${host}:${port}`
  const client = new Client()
  let size = initialSize
  let socket: Socket | null = null
  let shell: ClientChannel | null = null
  let finished = false

  let timer: NodeJS.Timeout | undefined
  const startTimer = (): void => {
    clearTimeout(timer)
    timer = setTimeout(
      () => finish(`ต่อไม่ติด: ${address} ไม่ตอบภายใน ${CONNECT_TIMEOUT_MS / 1000} วินาที ${VPN_HINT}`),
      CONNECT_TIMEOUT_MS
    )
  }

  const closed = new Promise<void>((resolve) => client.once('close', () => resolve()))
  const disconnect = async (): Promise<void> => {
    client.end()
    await Promise.race([closed, new Promise((resolve) => setTimeout(resolve, 500))])
    // Not client.destroy(), which does nothing after end() and leaves the socket to a silent server.
    socket?.destroy()
  }

  /** Only the first call counts, so the cause is reported and not its consequences. */
  const finish = (message: string): void => {
    if (finished) return
    finished = true
    clearTimeout(timer)
    hooks.cancelQuestions()
    events.onExit(message)
    void disconnect()
  }

  const ask = async (request: PromptRequest): Promise<string[]> => {
    clearTimeout(timer)
    const answers = await hooks.ask(request)
    if (!answers) throw new LoginError('ยกเลิกการเชื่อมต่อแล้ว')
    if (!finished) startTimer()
    return answers
  }
  const askSecret = async (title: string, label: string): Promise<string> =>
    (await ask({ kind: 'input', title, fields: [{ label, secret: true }] }))[0] ?? ''

  // Host key

  let confirmed: string | null = null
  const checkHostKey = async (hostKey: Buffer): Promise<void> => {
    const fingerprint = fingerprintOf(hostKey)
    const rejectIfChanged = (known: string | null): void => {
      if (known === null || known === fingerprint) return
      if (finished) return
      events.onData(
        `\r\n\x1b[1;91mคำเตือน: host key ของ ${address} ไม่ตรงกับที่เคยยืนยันไว้\x1b[0m\r\n` +
          `  เดิม:   ${known}\r\n  ตอนนี้:  ${fingerprint}\r\n` +
          'อาจมีคนดักกลางทาง หรือ server ถูกติดตั้งใหม่ ให้ถามผู้ดูแล server ก่อน\r\n' +
          'ถ้าแน่ใจว่าถูกต้อง กดแก้ไข server แล้วเลือก "ลืม host key"\r\n'
      )
      throw new LoginError('หยุดการเชื่อมต่อแล้ว เพราะ host key ไม่ตรง ยังไม่ได้ส่ง password')
    }

    // The server may exchange keys again later in the same connection.
    if (confirmed !== null) return rejectIfChanged(confirmed)
    const known = hooks.knownFingerprint()
    rejectIfChanged(known)
    if (known === null) {
      await ask({ kind: 'host-key', address, keyType: keyTypeOf(hostKey), fingerprint })
      // Another tab may have confirmed a different key in the meantime.
      const knownNow = hooks.knownFingerprint()
      rejectIfChanged(knownNow)
      if (knownNow === null) hooks.trustFingerprint(fingerprint)
    }
    confirmed = fingerprint
  }

  // Login

  let savedPassword = target.auth === 'password' ? target.secret : undefined
  /** Gives the saved password once. A second question for a password is not one it can answer. */
  const takeSavedPassword = (): string | undefined => {
    const password = savedPassword
    savedPassword = undefined
    return password
  }

  const loadKey = async (): Promise<ParsedKey> => {
    let data: Buffer
    try {
      data = await readFile(target.keyPath)
    } catch (err) {
      throw new LoginError(`อ่านไฟล์ private key ไม่ได้: ${(err as Error).message}`)
    }
    let key = utils.parseKey(data, target.secret)
    for (let retry = false; key instanceof Error; retry = true) {
      if (!/passphrase|decrypt|integrity/i.test(key.message)) {
        throw new LoginError(`ใช้ไฟล์ ${target.keyPath} ไม่ได้: ต้องเป็น private key แบบ OpenSSH หรือ PEM (${key.message})`)
      }
      const label = retry || target.secret ? 'passphrase ไม่ถูกต้อง ลองใหม่' : 'passphrase'
      key = utils.parseKey(data, await askSecret(`ไฟล์ ${target.keyPath} มี passphrase`, label))
    }
    if (!key.isPrivateKey()) throw new LoginError(`${target.keyPath} เป็น public key ต้องเลือกไฟล์ private key`)
    return key
  }

  const answerQuestions = async (
    name: string,
    instructions: string,
    questions: { prompt: string; echo?: boolean }[]
  ): Promise<string[]> => {
    const [first] = questions
    if (questions.length === 1 && first && !first.echo && /password/i.test(first.prompt)) {
      const password = takeSavedPassword()
      if (password !== undefined) return [password]
    }
    return ask({
      kind: 'input',
      title: `${username}@${host} ถามว่า`,
      text: [name, instructions].filter(Boolean).join('\n'),
      fields: questions.map(({ prompt, echo }) => ({ label: prompt.trim(), secret: !echo }))
    })
  }

  let lastMethod: 'password' | 'publickey' | 'keyboard-interactive' | null = null
  const nextLogin = async (accepted: string[] | null, partial: boolean | null): Promise<AnyAuthMethod> => {
    // The answer to "none" tells which methods the server accepts.
    if (!accepted) return { type: 'none', username }

    const list = accepted.join(', ') || 'ไม่มี'
    if (lastMethod && !partial) {
      throw new LoginError(
        lastMethod === 'publickey'
          ? `login ไม่ผ่าน: server ไม่ยอมรับ key นี้สำหรับ user ${username}`
          : 'login ไม่ผ่าน: username หรือ password ไม่ถูกต้อง'
      )
    }
    // With `partial`, the server accepted one method and wants another one as well.
    const wanted =
      target.auth === 'key' && !lastMethod
        ? (['publickey'] as const)
        : partial
          ? (['keyboard-interactive', 'password'] as const)
          : (['password', 'keyboard-interactive'] as const)
    const method = wanted.find((name) => accepted.includes(name))
    if (!method) {
      const tried = target.auth === 'key' && !lastMethod ? 'private key' : 'password'
      throw new LoginError(`login ไม่ได้: server ไม่รับ ${tried} (วิธีที่รับ: ${list})`)
    }
    lastMethod = method

    switch (method) {
      case 'publickey':
        return { type: 'publickey', username, key: await loadKey() }
      case 'password':
        return {
          type: 'password',
          username,
          password: takeSavedPassword() ?? (await askSecret(`login ${username}@${host}`, 'password'))
        }
      case 'keyboard-interactive':
        return {
          type: 'keyboard-interactive',
          username,
          prompt: (name, instructions, _lang, questions, respond) => {
            answerQuestions(name, instructions, questions).then((answers) => {
              if (!finished) respond(answers)
            }, fail)
          }
        }
    }
  }

  const fail = (err: Error): void => finish(err instanceof LoginError ? err.message : describeError(err, target))

  // Connection

  client.on('banner', (message) => events.onData(`${message.replace(/\r?\n/g, '\r\n').trimEnd()}\r\n`))
  client.on('change password', () => finish('login ไม่ได้: password หมดอายุ ต้องเปลี่ยน password บน server ก่อน'))
  client.on('error', fail)
  client.on('close', () => finish(shell ? 'การเชื่อมต่อหลุด' : 'server ปิดการเชื่อมต่อก่อน login เสร็จ'))
  client.on('ready', () => {
    client.shell({ term: 'xterm-256color', cols: size.cols, rows: size.rows, width: 0, height: 0 }, (err, channel) => {
      if (err) return finish(`login ผ่าน แต่ server ไม่ให้เปิด terminal: ${err.message}`)
      clearTimeout(timer)
      shell = channel
      // The window may have changed size while the server was opening the shell.
      channel.setWindow(size.rows, size.cols, 0, 0)

      const decoder = new StringDecoder('utf8')
      channel.on('data', (data: Buffer) => events.onData(decoder.write(data)))
      let ending = 'การเชื่อมต่อหลุด'
      channel.on('exit', (code: number | null, signal?: string) => {
        ending = `จบการทำงานแล้ว (${code === null ? `signal ${signal}` : `exit code ${code}`})`
      })
      channel.on('close', () => finish(ending))
    })
  })

  // Events must not fire before the caller has the backend.
  queueMicrotask(() => {
    if (finished) return
    events.onData(`\x1b[2mกำลังต่อ ${username}@${address} ...\x1b[0m\r\n`)
    startTimer()
    try {
      socket = connect({ host, port, noDelay: true })
      client.connect({
        sock: socket,
        username,
        readyTimeout: 0,
        keepaliveInterval: KEEPALIVE_MS,
        keepaliveCountMax: KEEPALIVE_MISSES,
        hostVerifier: (hostKey: Buffer, verify: (ok: boolean) => void) => {
          checkHostKey(hostKey).then(
            () => {
              if (!finished) verify(true)
            },
            (err: Error) => {
              fail(err)
              verify(false)
            }
          )
        },
        authHandler: (accepted, partial, next) => {
          nextLogin(accepted as string[] | null, partial).then((method) => {
            if (!finished) next(method)
          }, fail)
        }
      })
    } catch (err) {
      fail(err as Error)
    }
  })

  return {
    // Before the shell is open there is nothing to type into.
    write: (data) => void shell?.write(data),
    resize: (next) => {
      size = next
      shell?.setWindow(next.rows, next.cols, 0, 0)
    },
    pause: () => void shell?.pause(),
    resume: () => void shell?.resume(),
    kill: async () => {
      finished = true
      clearTimeout(timer)
      hooks.cancelQuestions()
      await disconnect()
    }
  }
}
