import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, beforeEach, test } from 'node:test'
import { getStatus } from './git.ts'
import { createAndPublish } from './github.ts'

const TOKEN = 'gho_FAKE'
let base: string
let repo: string
let remote: string
let log: string
let calls: { url: string; init: RequestInit }[]
let count = 0

const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
const slashes = (path: string): string => path.replaceAll('\\', '/')

/** Neither the user's settings nor their credential manager is used. The helper only writes down what it is asked. */
function useConfig(helper: string): void {
  writeFileSync(
    join(base, 'config'),
    `[user]\nname = T\nemail = t@example.invalid\n[init]\ndefaultBranch = main\n[credential]\nhelper = ${helper}\n` +
      `[url "${slashes(remote)}"]\ninsteadOf = https://github.com/me/app.git\n`
  )
}

before(() => {
  base = mkdtempSync(join(tmpdir(), 'sathu-git-'))
  process.env['GIT_CONFIG_GLOBAL'] = join(base, 'config')
  process.env['GIT_CONFIG_NOSYSTEM'] = '1'
})
after(() => rmSync(base, { recursive: true, force: true, maxRetries: 5 }))

beforeEach(() => {
  const folder = join(base, String(++count))
  repo = join(folder, 'repo')
  remote = join(folder, 'remote.git')
  log = join(folder, 'helper.log')
  calls = []
  mkdirSync(repo, { recursive: true })
  writeFileSync(
    join(folder, 'helper.sh'),
    `{ echo "== $1"; cat; } >> '${slashes(log)}'\nif [ "$1" = get ]; then echo username=me; echo password=${TOKEN}; fi\n`
  )
  useConfig(`"!sh '${slashes(join(folder, 'helper.sh'))}'"`)
  git(folder, 'init', '-q', '--bare', 'remote.git')
  git(repo, 'init', '-q')
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'first')
})

const answer = (status: number, body: unknown): typeof fetch =>
  (async (url, init) => {
    calls.push({ url: String(url), init: init! })
    return new Response(JSON.stringify(body), { status })
  }) as typeof fetch
const created = answer(201, { clone_url: 'https://github.com/me/app.git' })
const create = (request: typeof fetch) => createAndPublish(repo, 'main', { name: 'app', isPrivate: true }, request)
const helperCalls = (): string[] => (existsSync(log) ? (readFileSync(log, 'utf8').match(/^== \w+$/gm) ?? []) : [])

test('makes the repo with the login git already has, and pushes', async () => {
  assert.deepEqual(await create(created), { ok: true })
  assert.equal(calls.length, 1)
  assert.equal(calls[0].url, 'https://api.github.com/user/repos')
  assert.equal(calls[0].init.redirect, 'error')
  assert.equal(new Headers(calls[0].init.headers).get('authorization'), `Bearer ${TOKEN}`)
  assert.deepEqual(JSON.parse(String(calls[0].init.body)), { name: 'app', private: true })
  assert.equal(git(remote, 'log', '--format=%s', 'main').trim(), 'first')
  assert.equal((await getStatus(repo)).upstream, 'origin/main')
  assert.deepEqual(helperCalls(), ['== get', '== store'])
  assert.ok(!readFileSync(join(repo, '.git/config'), 'utf8').includes(TOKEN))
})

test('a login that no longer works is forgotten, and nothing changes', async () => {
  const result = await create(answer(401, { message: 'Bad credentials' }))
  assert.ok(!result.ok && /login ใหม่/.test(result.message))
  assert.deepEqual(helperCalls(), ['== get', '== erase'])
  assert.equal((await getStatus(repo)).hasOrigin, false)
})

test('other refusals are explained, and never show the login', async () => {
  const cases: [number, unknown, RegExp][] = [
    [422, { message: 'Repository creation failed.', errors: [{ message: 'name already exists on this account' }] }, /ชื่อ app อยู่แล้ว/],
    [403, { message: 'Resource not accessible by personal access token' }, /ไม่มีสิทธิ์/],
    [500, {}, /500/]
  ]
  for (const [status, body, expected] of cases) {
    const result = await create(answer(status, body))
    assert.ok(!result.ok && expected.test(result.message) && !result.message.includes(TOKEN), JSON.stringify(result))
  }
  const offline = await create((async () => Promise.reject(new Error('net::ERR_INTERNET_DISCONNECTED'))) as typeof fetch)
  assert.ok(!offline.ok && /ติดต่อ GitHub ไม่ได้/.test(offline.message))
  assert.equal((await getStatus(repo)).hasOrigin, false)
})

test('if only the push fails, the new repo stays connected for another try', async () => {
  writeFileSync(join(remote, 'hooks/pre-receive'), '#!/bin/sh\nexit 1\n')
  const result = await create(created)
  assert.ok(!result.ok && /สร้าง https:\/\/github.com\/me\/app.git แล้ว/.test(result.message))
  assert.equal((await getStatus(repo)).hasOrigin, true)
})

test('nothing is asked or made if there is nothing to push, or no login', async () => {
  useConfig('""')
  await assert.rejects(create(created), /ยังไม่ได้ login/)
  git(repo, 'remote', 'add', 'origin', 'x')
  assert.ok(!(await create(created)).ok)
  git(repo, 'remote', 'remove', 'origin')
  git(repo, 'switch', '-q', '--orphan', 'empty')
  assert.ok(!(await createAndPublish(repo, 'empty', { name: 'app', isPrivate: true }, created)).ok)
  assert.equal(calls.length, 0)
})
