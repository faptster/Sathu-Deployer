import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, afterEach, test } from 'node:test'
import ssh2, { type AuthContext, type Connection, type ServerChannel } from 'ssh2'
import type { PromptRequest } from '../shared/api.ts'
import type { SessionBackend } from './sessions.ts'
import { fingerprintOf, startSsh, type SshTarget } from './ssh.ts'

const { Server, utils } = ssh2
const PASSWORD = 'saved-pässwörd รหัส'

const hostKey = utils.generateKeyPairSync('ed25519')
const parsedHostKey = utils.parseKey(hostKey.private)
assert.ok(!(parsedHostKey instanceof Error))
const HOST_FINGERPRINT = fingerprintOf(parsedHostKey.getPublicSSH())

const dir = mkdtempSync(join(tmpdir(), 'sathu-ssh-test-'))
after(() => rmSync(dir, { recursive: true, force: true }))
const userKey = utils.generateKeyPairSync('ed25519', { passphrase: 'key-pass', cipher: 'aes256-ctr', rounds: 4 })
const keyPath = join(dir, 'id_test')
writeFileSync(keyPath, userKey.private)
writeFileSync(`${keyPath}.pub`, userKey.public)

const cleanups: (() => void)[] = []
afterEach(() => cleanups.splice(0).forEach((cleanup) => cleanup()))

interface FakeServer {
  port: number
  attempts: string[]
  sizes: string[]
  connection(): Connection
}

/** An SSH server that records login attempts. `auth` decides about everything but "none". */
async function fakeServer(
  methods: string[],
  auth: (context: AuthContext) => void,
  shell: (channel: ServerChannel) => void = () => {}
): Promise<FakeServer> {
  const attempts: string[] = []
  const sizes: string[] = []
  let connection: Connection | undefined
  const server = new Server({ hostKeys: [hostKey.private] }, (client) => {
    connection = client
    client.on('error', () => {})
    client.on('authentication', (context) => {
      if (context.method === 'none') return context.reject(methods as never)
      attempts.push(context.method === 'password' ? `password ${context.password}` : context.method)
      auth(context)
    })
    client.on('ready', () =>
      client.on('session', (accept) => {
        const session = accept()
        session.on('pty', (acceptPty, _reject, info) => {
          sizes.push(`${info.cols}x${info.rows}`)
          acceptPty()
        })
        session.on('window-change', (_accept, _reject, info) => void sizes.push(`${info.cols}x${info.rows}`))
        session.on('shell', (acceptShell) => shell(acceptShell()))
      })
    )
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  cleanups.push(() => server.close(), () => connection?.end())
  return { port: (server.address() as AddressInfo).port, attempts, sizes, connection: () => connection! }
}

interface Run {
  backend: SessionBackend
  output(): string
  exit: Promise<string>
  exits: string[]
  questions: PromptRequest[]
  trusted: string[]
  cancelled(): number
  until(text: string): Promise<void>
}

function run(
  target: Partial<SshTarget>,
  answers: (string[] | null | 'never')[] = [],
  known: string | null = HOST_FINGERPRINT
): Run {
  let output = ''
  let cancelled = 0
  const exits: string[] = []
  const questions: PromptRequest[] = []
  const trusted: string[] = []
  let resolveExit: (message: string) => void
  const exit = new Promise<string>((resolve) => (resolveExit = resolve))
  const full: SshTarget = { host: '127.0.0.1', port: 0, username: 'me', auth: 'password', keyPath: '', ...target }
  const backend = startSsh(
    full,
    { cols: 80, rows: 24 },
    {
      onData: (data) => (output += data),
      onExit: (message) => {
        exits.push(message)
        resolveExit(message)
      }
    },
    {
      ask: (question) => {
        questions.push(question)
        const answer = answers.shift()
        assert.notEqual(answer, undefined, `unexpected question ${JSON.stringify(question)}`)
        return answer === 'never' ? new Promise(() => {}) : Promise.resolve(answer as string[] | null)
      },
      cancelQuestions: () => void cancelled++,
      knownFingerprint: () => known ?? trusted.at(-1) ?? null,
      trustFingerprint: (fingerprint) => void trusted.push(fingerprint)
    }
  )
  cleanups.push(() => void backend.kill())
  return {
    backend,
    output: () => output,
    exit,
    exits,
    questions,
    trusted,
    cancelled: () => cancelled,
    until: async (text) => {
      const start = Date.now()
      while (!output.includes(text)) {
        assert.ok(Date.now() - start < 5000, `no "${text}" in ${JSON.stringify(output)}, exits ${exits}`)
        await new Promise((resolve) => setTimeout(resolve, 5))
      }
    }
  }
}

const acceptPassword = (context: AuthContext): void => {
  if (context.method === 'password' && context.password === PASSWORD) context.accept()
  else context.reject(['password'] as never)
}

test('saved password: shell works both ways, sizes arrive, Thai split across packets survives', async () => {
  const thai = Buffer.from('สาธุ')
  const server = await fakeServer(['password', 'keyboard-interactive'], acceptPassword, (channel) => {
    channel.write('hello ')
    channel.write(thai.subarray(0, 4))
    setTimeout(() => channel.write(thai.subarray(4)), 30)
    channel.on('data', (data: Buffer) => {
      channel.write(`got ${data}`)
      if (String(data) === 'bye') {
        channel.exit(3)
        channel.end()
      }
    })
  })
  const session = run({ port: server.port, secret: PASSWORD })
  session.backend.resize({ cols: 100, rows: 30 })
  await session.until('hello สาธุ')
  session.backend.resize({ cols: 120, rows: 40 })
  session.backend.write('ทดสอบ')
  await session.until('got ทดสอบ')
  session.backend.write('bye')
  assert.equal(await session.exit, 'จบการทำงานแล้ว (exit code 3)')
  assert.equal(server.sizes.at(-1), '120x40')
  assert.deepEqual(session.questions, [])
  assert.deepEqual(server.attempts, [`password ${PASSWORD}`])
  assert.ok(!session.output().includes(PASSWORD))
})

test('a wrong password is tried once and reported as a login problem', async () => {
  const server = await fakeServer(['password', 'keyboard-interactive'], acceptPassword)
  const session = run({ port: server.port, secret: 'wrong' })
  assert.match(await session.exit, /login ไม่ผ่าน: username หรือ password/)
  assert.equal(server.attempts.length, 1)
  await new Promise((resolve) => setTimeout(resolve, 50))
  assert.equal(session.exits.length, 1)
})

test('without a saved password the user is asked, and can cancel', async () => {
  const server = await fakeServer(['password'], acceptPassword, (channel) => channel.write('in'))
  const session = run({ port: server.port }, [[PASSWORD]])
  await session.until('in')
  assert.equal(session.questions.length, 1)

  const cancelled = run({ port: server.port }, [null])
  assert.match(await cancelled.exit, /ยกเลิก/)
  assert.equal(server.attempts.length, 1)
})

test('keyboard-interactive: fills in the saved password once, then asks for the code', async () => {
  const replies: string[][] = []
  const server = await fakeServer(
    ['keyboard-interactive'],
    (context) => {
      if (context.method !== 'keyboard-interactive') return context.reject()
      context.prompt([{ prompt: 'Password: ', echo: false }], (first) => {
        replies.push(first)
        context.prompt([{ prompt: 'Verification code: ', echo: true }], 'Two-factor', (second) => {
          replies.push(second)
          context.accept()
        })
      })
    },
    (channel) => channel.write('in')
  )
  const session = run({ port: server.port, secret: PASSWORD }, [['123456']])
  await session.until('in')
  assert.deepEqual(replies, [[PASSWORD], ['123456']])
  const [question] = session.questions
  assert.ok(question?.kind === 'input')
  assert.deepEqual(question.fields, [{ label: 'Verification code:', secret: false }])
})

test('the saved password is not given to a question that does not ask for a password', async () => {
  const server = await fakeServer(['keyboard-interactive'], (context) => {
    if (context.method !== 'keyboard-interactive') return context.reject()
    context.prompt([{ prompt: 'One-time code: ', echo: false }], () => context.reject())
  })
  const session = run({ port: server.port, secret: PASSWORD }, [['000000']])
  assert.match(await session.exit, /login ไม่ผ่าน/)
  assert.equal(session.questions.length, 1)
})

test('private key: asks for the passphrase until it is right, then a second factor', async () => {
  const server = await fakeServer(
    ['publickey'],
    (context) => {
      if (context.method === 'publickey') return context.reject(['password'] as never, true)
      acceptPassword(context)
    },
    (channel) => channel.write('in')
  )
  const session = run({ port: server.port, auth: 'key', keyPath }, [['bad'], ['key-pass'], [PASSWORD]])
  await session.until('in')
  assert.equal(session.questions.length, 3)
})

test('private key: a saved passphrase is used, and a refused key is explained', async () => {
  const server = await fakeServer(['publickey'], (context) => context.reject(['publickey'] as never))
  const session = run({ port: server.port, auth: 'key', keyPath, secret: 'key-pass' })
  assert.match(await session.exit, /server ไม่ยอมรับ key นี้/)
})

test('private key: explains a public key, a missing file and a server that takes no keys', async () => {
  const server = await fakeServer(['publickey'], (context) => context.reject())
  assert.match(await run({ port: server.port, auth: 'key', keyPath: `${keyPath}.pub` }).exit, /public key/)
  assert.match(await run({ port: server.port, auth: 'key', keyPath: join(dir, 'none') }).exit, /อ่านไฟล์ private key ไม่ได้/)
  const passwordOnly = await fakeServer(['password'], (context) => context.reject())
  assert.match(await run({ port: passwordOnly.port, auth: 'key', keyPath }).exit, /ไม่รับ private key \(วิธีที่รับ: password\)/)
})

test('unknown host key: nothing is sent before the user confirms, and then it is remembered', async () => {
  const server = await fakeServer(['password'], acceptPassword, (channel) => channel.write('in'))
  const refused = run({ port: server.port, secret: PASSWORD }, [null], null)
  assert.match(await refused.exit, /ยกเลิก/)
  assert.deepEqual(server.attempts, [])
  assert.deepEqual(refused.trusted, [])

  const accepted = run({ port: server.port, secret: PASSWORD }, [[]], null)
  await accepted.until('in')
  assert.deepEqual(accepted.questions, [
    { kind: 'host-key', address: `127.0.0.1:${server.port}`, keyType: 'ssh-ed25519', fingerprint: HOST_FINGERPRINT }
  ])
  assert.deepEqual(accepted.trusted, [HOST_FINGERPRINT])
})

test('changed host key: stops without asking and without sending the password', async () => {
  const server = await fakeServer(['password'], acceptPassword)
  const session = run({ port: server.port, secret: PASSWORD }, [], 'SHA256:other')
  assert.match(await session.exit, /หยุดการเชื่อมต่อแล้ว เพราะ host key ไม่ตรง/)
  assert.ok(session.output().includes('SHA256:other') && session.output().includes(HOST_FINGERPRINT))
  assert.deepEqual(server.attempts, [])
  assert.deepEqual(session.questions, [])
  assert.deepEqual(session.trusted, [])
})

test('a connection cut by the server is reported as lost', async () => {
  const server = await fakeServer(['password'], acceptPassword, (channel) => channel.write('in'))
  const session = run({ port: server.port, secret: PASSWORD })
  await session.until('in')
  server.connection().end()
  assert.match(await session.exit, /การเชื่อมต่อหลุด/)
})

test('tells a refused port, an unknown host and a server that is not SSH apart', async () => {
  const other = createServer((socket) => socket.resume().end('HTTP/1.1 400 Bad Request\r\n\r\n'))
  await new Promise<void>((resolve) => other.listen(0, '127.0.0.1', resolve))
  const { port } = other.address() as AddressInfo
  const notSsh = await run({ port }).exit
  await new Promise((resolve) => other.close(resolve))
  assert.match(await run({ port }).exit, /ต่อไม่ติด.*VPN/)
  assert.match(await run({ host: 'sathu-test.invalid', port: 22 }).exit, /หา host ไม่เจอ.*VPN/)
  assert.match(notSsh, /อาจไม่ใช่ SSH/)
})

test('closing cuts the connection even if the server never answers', async () => {
  // Keeps its side open. Writing then fails only if the client has let go of the socket completely.
  let closed = false
  const silent = createServer({ allowHalfOpen: true }, (socket) => {
    const timer = setInterval(() => socket.write('x'), 20)
    socket.on('error', () => {}).on('close', () => {
      clearInterval(timer)
      closed = true
    })
    socket.on('end', () => {}).resume()
  })
  await new Promise<void>((resolve) => silent.listen(0, '127.0.0.1', resolve))
  const connected = new Promise<void>((resolve) => silent.once('connection', () => resolve()))
  const session = run({ port: (silent.address() as AddressInfo).port })
  await connected
  await session.backend.kill()
  const start = Date.now()
  while (!closed && Date.now() - start < 2000) await new Promise((resolve) => setTimeout(resolve, 10))
  silent.close()
  assert.ok(closed)
  assert.deepEqual(session.exits, [])
})

test('closing during a question drops it and reports nothing', async () => {
  const server = await fakeServer(['password'], acceptPassword)
  const session = run({ port: server.port }, ['never'])
  while (session.questions.length === 0) await new Promise((resolve) => setTimeout(resolve, 5))
  await session.backend.kill()
  assert.ok(session.cancelled() > 0)
  assert.deepEqual(session.exits, [])
  assert.deepEqual(server.attempts, [])
})
