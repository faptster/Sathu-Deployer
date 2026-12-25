import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { Sessions, type SessionEvents } from './sessions.ts'

let log: string[]
let events: SessionEvents
let sessions: Sessions
let killed: Promise<void>

const start = (e: SessionEvents) => {
  events = e
  return {
    write: (data: string) => log.push(`write ${data}`),
    resize: () => log.push('resize'),
    pause: () => log.push('pause'),
    resume: () => log.push('resume'),
    kill: () => {
      log.push('kill')
      return killed
    }
  }
}

beforeEach(() => {
  log = []
  killed = Promise.resolve()
  sessions = new Sessions({
    data: (id, data) => log.push(`data ${id} ${data.length}`),
    exit: (id, message) => log.push(`exit ${id} ${message}`)
  })
  sessions.open('a', start)
})

test('pauses once when the renderer falls behind and resumes after it catches up', () => {
  events.onData('x'.repeat(200_000))
  assert.deepEqual(log, ['data a 200000'])
  events.onData('x')
  events.onData('x')
  sessions.ack('a', 150_000)
  assert.deepEqual(log.slice(1), ['pause', 'data a 1', 'data a 1'])
  sessions.ack('a', 10_000)
  sessions.ack('a', 10_000)
  assert.deepEqual(log.slice(4), ['resume'])
})

test('closing kills the backend once and silences later events', () => {
  sessions.close('a')
  sessions.close('a')
  events.onData('late')
  events.onExit('late')
  sessions.write('a', 'late')
  assert.deepEqual(log, ['kill'])
})

test('an exit is reported once and the ended session ignores requests', () => {
  events.onExit('done')
  events.onExit('done')
  sessions.write('a', 'x')
  sessions.resize('a', { cols: 1, rows: 1 })
  sessions.ack('a', 1)
  sessions.closeAll()
  assert.deepEqual(log, ['exit a done'])
})

test('refuses a duplicate id, and a failed start leaves no session behind', () => {
  assert.throws(() => sessions.open('a', start), /already in use/)
  const fail = () => {
    throw new Error('spawn failed')
  }
  assert.throws(() => sessions.open('b', fail), /spawn failed/)
  sessions.open('b', start)
  sessions.closeAll()
  assert.deepEqual(log, ['kill', 'kill'])
})

test('closeAll waits for sessions to end, including one that was closed before', async () => {
  let endKill = (): void => {}
  killed = new Promise((resolve) => {
    endKill = resolve
  })
  sessions.close('a')
  let done = false
  const all = sessions.closeAll().then(() => {
    done = true
  })
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.equal(done, false)
  endKill()
  await all
})

test('closeAll gives up on a session that does not end', async () => {
  killed = new Promise(() => {})
  await sessions.closeAll(20)
  assert.deepEqual(log, ['kill'])
})
