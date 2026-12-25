import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, before, beforeEach, test } from 'node:test'
import {
  commit,
  createBranch,
  fetchRemotes,
  findRepoRoot,
  getCommitDiff,
  getCommitFiles,
  getDiff,
  getLog,
  getStatus,
  getUnpushed,
  ignore,
  parseStatus,
  publish,
  push,
  stage,
  switchBranch,
  uncommit,
  unstage
} from './git.ts'

let base: string
let repo: string
let remote: string
let count = 0

/** Runs git directly, to prepare a repo and to check the result independently. */
const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
const write = (path: string, text: string): void => {
  mkdirSync(dirname(join(repo, path)), { recursive: true })
  writeFileSync(join(repo, path), text)
}
const files = async (): Promise<string[]> =>
  (await getStatus(repo)).files.map((file) => `${file.staged ?? '.'}${file.unstaged ?? '.'} ${file.path}`).sort()

before(() => {
  base = mkdtempSync(join(tmpdir(), 'sathu-git-'))
  // Not the user's settings or name.
  const config = join(base, 'config')
  writeFileSync(config, '[user]\nname = Test\nemail = test@example.invalid\n[init]\ndefaultBranch = main\n[core]\nautocrlf = false\n')
  process.env['GIT_CONFIG_GLOBAL'] = config
  process.env['GIT_CONFIG_NOSYSTEM'] = '1'
})
after(() => rmSync(base, { recursive: true, force: true, maxRetries: 5 }))

beforeEach(() => {
  const folder = join(base, `โฟลเดอร์ ${++count}`)
  repo = join(folder, 'repo')
  remote = join(folder, 'remote.git')
  mkdirSync(repo, { recursive: true })
  git(folder, 'init', '-q', '--bare', 'remote.git')
  git(repo, 'init', '-q')
  git(repo, 'remote', 'add', 'origin', remote)
})

/** Makes a first commit and pushes it. */
async function publishRepo(): Promise<void> {
  write('a.txt', 'one\n')
  await stage(repo, ['a.txt'])
  await commit(repo, 'first')
  assert.deepEqual(await push(repo, 'main', true), { ok: true })
}

/** Someone else pushes a commit. */
function pushFromElsewhere(branch = 'main'): void {
  const other = join(dirname(repo), 'other')
  git(dirname(repo), 'clone', '-q', remote, 'other')
  if (branch !== 'main') git(other, 'switch', '-qc', branch)
  writeFileSync(join(other, 'theirs.txt'), 'x')
  git(other, 'add', '.')
  git(other, 'commit', '-qm', 'theirs')
  git(other, 'push', '-q', 'origin', branch)
}

test('names with Thai, spaces and pattern characters survive status, stage and unstage', async () => {
  const names = ['ไฟล์ ทดสอบ.txt', 'a b/c  d.txt', 'x[1].txt', '-dash.txt', ':colon-like'.replace(':', '('), "quote'.txt"]
  names.forEach((name) => write(name, 'x'))
  write('x1.txt', 'must not match x[1].txt')
  assert.deepEqual(await files(), [...names, 'x1.txt'].map((name) => `.? ${name}`).sort())
  await stage(repo, names)
  assert.deepEqual(await files(), [...names.map((name) => `A. ${name}`), '.? x1.txt'].sort())
  await unstage(repo, ['x[1].txt', 'ไฟล์ ทดสอบ.txt'])
  assert.deepEqual((await files()).filter((line) => line.startsWith('.?')).length, 3)
})

test('commits only what is staged, with the message as it was typed', async () => {
  await publishRepo()
  write('a.txt', 'one\nstaged\n')
  await stage(repo, ['a.txt'])
  write('a.txt', 'one\nstaged\nlater\n')
  write('b.txt', 'other')
  assert.deepEqual(await files(), ['.? b.txt', 'MM a.txt'])
  await commit(repo, '# หัวข้อ "x" $HOME\n\nรายละเอียด\n')
  assert.equal(git(repo, 'show', 'HEAD:a.txt'), 'one\nstaged\n')
  assert.equal(git(repo, 'log', '-1', '--format=%B').trimEnd(), '# หัวข้อ "x" $HOME\n\nรายละเอียด')
  assert.equal(git(repo, 'show', '--name-only', '--format=', 'HEAD'), 'a.txt\n')
  assert.deepEqual(await files(), ['.? b.txt', '.M a.txt'])
})

test('deleted and renamed files', async () => {
  write('old name.txt', 'a\nb\nc\nd\ne\n')
  write('gone.txt', 'x')
  await stage(repo, ['old name.txt', 'gone.txt'])
  await commit(repo, 'one')
  rmSync(join(repo, 'gone.txt'))
  renameSync(join(repo, 'old name.txt'), join(repo, 'ชื่อใหม่.txt'))
  await stage(repo, ['gone.txt', 'old name.txt', 'ชื่อใหม่.txt'])
  const status = await getStatus(repo)
  const renamed = status.files.find((file) => file.staged === 'R')
  assert.deepEqual([renamed?.path, renamed?.origPath], ['ชื่อใหม่.txt', 'old name.txt'])
  assert.match((await getDiff(repo, { path: 'ชื่อใหม่.txt', origPath: 'old name.txt', area: 'staged' })).text, /rename from old name.txt/)
  await unstage(repo, ['ชื่อใหม่.txt', 'old name.txt'])
  assert.deepEqual(await files(), ['.? ชื่อใหม่.txt', '.D old name.txt', 'D. gone.txt'].sort())
})

test('diffs of each area, of binary and of very long files', async () => {
  await publishRepo()
  write('a.txt', 'two\n')
  await stage(repo, ['a.txt'])
  write('a.txt', 'three\n')
  write('ใหม่ [1].txt', 'บรรทัด\n')
  write('bin.dat', 'a\0b')
  write('long.txt', 'ยาวมาก\n'.repeat(100_000))
  const text = async (path: string, area: 'staged' | 'unstaged' | 'untracked'): Promise<string> =>
    (await getDiff(repo, { path, origPath: null, area })).text
  assert.match(await text('a.txt', 'staged'), /-one\n\+two\n/)
  assert.match(await text('a.txt', 'unstaged'), /-two\n\+three\n/)
  assert.match(await text('ใหม่ [1].txt', 'untracked'), /\+บรรทัด\n/)
  assert.match(await text('bin.dat', 'untracked'), /Binary files/)
  const long = await getDiff(repo, { path: 'long.txt', origPath: null, area: 'untracked' })
  assert.ok(long.cut && long.text.length > 100_000)
})

test('counts commits that are not pushed, with and without an upstream', async () => {
  let status = await getStatus(repo)
  assert.deepEqual([status.branch, status.head, status.unpushed, status.upstream], ['main', null, 0, null])
  write('a.txt', '1')
  await stage(repo, ['a.txt'])
  await commit(repo, '1')
  assert.equal((await getStatus(repo)).unpushed, 1)
  assert.deepEqual(await push(repo, 'main', false), { ok: false, reason: 'no-upstream', message: 'branch main ยังไม่มี upstream' })
  assert.equal(git(remote, 'for-each-ref'), '')
  assert.deepEqual(await push(repo, 'main', true), { ok: true })
  write('a.txt', '2')
  await stage(repo, ['a.txt'])
  await commit(repo, '2')
  status = await getStatus(repo)
  assert.deepEqual([status.upstream, status.unpushed, status.behind], ['origin/main', 1, 0])
  git(repo, 'switch', '-qc', 'งาน/ใหม่')
  status = await getStatus(repo)
  assert.deepEqual([status.branch, status.upstream, status.unpushed], ['งาน/ใหม่', null, 1])
  git(repo, 'switch', '-q', '--detach')
  assert.equal((await getStatus(repo)).branch, null)
})

test('a push never replaces newer work on the remote, whatever the settings say', async () => {
  await publishRepo()
  pushFromElsewhere()
  const theirs = git(remote, 'rev-parse', 'main')
  write('a.txt', 'mine')
  await stage(repo, ['a.txt'])
  await commit(repo, 'mine')
  git(repo, 'config', 'remote.origin.push', '+refs/heads/*:refs/heads/*')
  git(repo, 'config', 'push.default', 'matching')
  // Both before and after git knows about the newer commit.
  for (let round = 0; round < 2; round++) {
    const result = await push(repo, 'main', false)
    assert.ok(!result.ok && result.reason === 'remote-newer', JSON.stringify(result))
    assert.equal(git(remote, 'rev-parse', 'main'), theirs)
    git(repo, 'fetch', '-q')
  }
  assert.equal((await getStatus(repo)).behind, 1)
  git(repo, 'pull', '-q', '--rebase')
  assert.deepEqual(await push(repo, 'main', false), { ok: true })
})

test('a push goes only to the branch of the same name', async () => {
  await publishRepo()
  git(repo, 'switch', '-qc', 'feature', '--track', 'origin/main')
  write('a.txt', 'feature')
  await stage(repo, ['a.txt'])
  await commit(repo, 'feature')
  const result = await push(repo, 'feature', false)
  assert.ok(!result.ok && result.reason === 'use-terminal')
  assert.equal(git(remote, 'log', '--format=%s', 'main').trim(), 'first')
  const wrong = await push(repo, 'main', false)
  assert.ok(!wrong.ok && /branch เปลี่ยน/.test(wrong.message))
})

test('reasons given by a hook reach the user', async () => {
  await publishRepo()
  writeFileSync(join(repo, '.git/hooks/pre-commit'), '#!/bin/sh\necho "lint ไม่ผ่าน" >&2\nexit 1\n')
  write('a.txt', 'x')
  await stage(repo, ['a.txt'])
  await assert.rejects(commit(repo, 'x'), /lint ไม่ผ่าน/)
  rmSync(join(repo, '.git/hooks/pre-commit'))
  await commit(repo, 'x')
  writeFileSync(join(remote, 'hooks/pre-receive'), '#!/bin/sh\necho "branch ถูกล็อก" >&2\nexit 1\n')
  const result = await push(repo, 'main', false)
  assert.ok(!result.ok && result.reason === 'other' && /branch ถูกล็อก/.test(result.message))
})

test('a server that wants a login fails at once, and the token in the address stays private', async () => {
  await publishRepo()
  const server = createServer((_request, response) => response.writeHead(401, { 'WWW-Authenticate': 'Basic' }).end())
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  git(repo, 'remote', 'set-url', 'origin', `http://127.0.0.1:${port}/r.git`)
  const started = Date.now()
  const result = await push(repo, 'main', false)
  assert.ok(!result.ok && /could not read Username|terminal prompts disabled/.test(result.message), JSON.stringify(result))
  assert.ok(Date.now() - started < 20_000)
  git(repo, 'remote', 'set-url', 'origin', `http://me:SECRET@127.0.0.1:${port}/r.git`)
  const second = await push(repo, 'main', false)
  assert.ok(!second.ok && !second.message.includes('SECRET'), JSON.stringify(second))
  server.close()
})

test('a conflict is reported, and cannot be committed', async () => {
  await publishRepo()
  git(repo, 'switch', '-qc', 'x')
  write('a.txt', 'x\n')
  git(repo, 'commit', '-qam', 'x')
  git(repo, 'switch', '-q', 'main')
  write('a.txt', 'y\n')
  git(repo, 'commit', '-qam', 'y')
  assert.throws(() => git(repo, 'merge', '-q', 'x'))
  assert.deepEqual(await files(), ['.U a.txt'])
  assert.match((await getDiff(repo, { path: 'a.txt', origPath: null, area: 'unstaged' })).text, /@@@/)
  await assert.rejects(commit(repo, 'no'), /unmerged/i)
  await assert.rejects(uncommit(repo, (await getStatus(repo)).head!), /กำลัง merge/)
  git(repo, 'merge', '--abort')
  git(repo, 'switch', '-q', '--detach')
  await assert.rejects(uncommit(repo, (await getStatus(repo)).head!), /ไม่ได้อยู่บน branch/)
})

test('a git.exe inside the repo is not run', async () => {
  await publishRepo()
  // whoami.exe as a stand-in: its output would not look like git's at all.
  copyFileSync(join(process.env['SystemRoot'] ?? 'C:\\Windows', 'System32\\whoami.exe'), join(repo, 'git.exe'))
  assert.equal((await getStatus(repo)).branch, 'main')
})

test('finds the root of a repo, and says so if there is none', async () => {
  mkdirSync(join(repo, 'ย่อย'))
  assert.ok(existsSync(join(await findRepoRoot(join(repo, 'ย่อย')), '.git')))
  assert.equal((await findRepoRoot(join(repo, 'ย่อย'))).toLowerCase().endsWith(`\\โฟลเดอร์ ${count}\\repo`), true)
  await assert.rejects(findRepoRoot(base), /ไม่ใช่ git repo/)
  await assert.rejects(getStatus(join(base, 'missing')), /ไม่พบโฟลเดอร์/)
})

test('a missing name or email is explained', async () => {
  const config = process.env['GIT_CONFIG_GLOBAL']!
  const saved = readFileSync(config, 'utf8')
  writeFileSync(config, '[user]\nuseConfigOnly = true\n')
  try {
    write('a.txt', 'x')
    await stage(repo, ['a.txt'])
    await assert.rejects(commit(repo, 'x'), /git config --global user.email/)
  } finally {
    writeFileSync(config, saved)
  }
})

test('an upstream that is gone has no ahead and behind', () => {
  const status = parseStatus('# branch.oid abc\0# branch.head main\0# branch.upstream origin/main\0')
  assert.deepEqual([status.upstream, status.ahead, status.behind], ['origin/main', null, 0])
})

test('old commits, their files and diffs', async () => {
  await publishRepo()
  write('ไฟล์ ก.txt', 'a\nb\nc\nd\n')
  await stage(repo, ['ไฟล์ ก.txt'])
  await commit(repo, 'สอง\n\nรายละเอียด')
  git(repo, 'switch', '-qc', 'side', 'HEAD~1')
  write('side.txt', 's')
  await stage(repo, ['side.txt'])
  await commit(repo, 'side')
  git(repo, 'switch', '-q', 'main')
  git(repo, 'mv', 'ไฟล์ ก.txt', 'ข.txt')
  git(repo, 'rm', '-q', 'a.txt')
  await commit(repo, 'ย้ายและลบ')
  git(repo, 'merge', '-q', '-m', 'merge', 'side')

  const { commits, more } = await getLog(repo, 0)
  assert.equal(more, false)
  const by = (subject: string) => commits.find((item) => item.message.startsWith(subject))!
  assert.equal(by('สอง').message, 'สอง\n\nรายละเอียด')
  assert.equal(by('สอง').author, 'Test')
  assert.equal(commits[0].parents.length, 2)
  assert.deepEqual(await getCommitFiles(repo, commits[0].hash), [{ path: 'side.txt', origPath: null, kind: 'A' }])
  assert.deepEqual(await getCommitFiles(repo, by('first').hash), [{ path: 'a.txt', origPath: null, kind: 'A' }])
  const moved = await getCommitFiles(repo, by('ย้าย').hash)
  assert.deepEqual(moved, [
    { path: 'a.txt', origPath: null, kind: 'D' },
    { path: 'ข.txt', origPath: 'ไฟล์ ก.txt', kind: 'R' }
  ])
  assert.match((await getCommitDiff(repo, by('ย้าย').hash, moved[1])).text, /rename from ไฟล์ ก.txt/)
  assert.match((await getCommitDiff(repo, by('ย้าย').hash, moved[0])).text, /^-one$/m)
  assert.match((await getCommitDiff(repo, commits[0].hash, { path: 'side.txt', origPath: null })).text, /^\+s$/m)
  assert.deepEqual((await getLog(repo, 4)).commits.map((item) => item.message), ['first'])
})

test('tells which commits are not pushed, by the same rule as the count', async () => {
  const subjects = async (): Promise<string[]> => {
    const local = await getUnpushed(repo)
    assert.equal(local.length, (await getStatus(repo)).unpushed)
    return (await getLog(repo, 0)).commits.filter(({ hash }) => local.includes(hash)).map(({ message }) => message)
  }
  await publishRepo()
  assert.deepEqual(await subjects(), [])
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'one')
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'two')
  assert.deepEqual(await subjects(), ['two', 'one'])
  // A new branch has no upstream. What is on any remote counts as pushed then.
  git(repo, 'switch', '-q', '-c', 'side')
  assert.deepEqual(await subjects(), ['two', 'one'])
  git(repo, 'switch', '-q', 'main')
  assert.equal((await push(repo, 'main', false)).ok, true)
  assert.deepEqual(await subjects(), [])
  // An upstream that is set but does not exist, and no remote at all.
  git(repo, 'config', 'branch.main.merge', 'refs/heads/gone')
  assert.deepEqual(await subjects(), [])
  git(repo, 'remote', 'remove', 'origin')
  assert.deepEqual(await subjects(), ['two', 'one', 'first'])
})

test('a long history comes in pages', async () => {
  const stream = Array.from({ length: 150 }, (_, i) => `commit refs/heads/main\ncommitter T <t@example.invalid> ${1e9 + i} +0000\ndata <<E\nc${i}\nE\n\n`)
  execFileSync('git', ['fast-import', '--quiet'], { cwd: repo, input: stream.join('') })
  const first = await getLog(repo, 0)
  const second = await getLog(repo, first.commits.length)
  assert.deepEqual([first.commits.length, first.more, second.commits.length, second.more], [100, true, 50, false])
  assert.deepEqual([first.commits[0].message, second.commits[49].message], ['c149', 'c0'])
})

test('branches can be created and switched without losing changes', async () => {
  await publishRepo()
  write('a.txt', 'changed\n')
  await createBranch(repo, 'งาน/ใหม่')
  let status = await getStatus(repo)
  assert.deepEqual([status.branch, status.upstream, status.branches], ['งาน/ใหม่', null, ['main', 'งาน/ใหม่']])
  assert.equal(readFileSync(join(repo, 'a.txt'), 'utf8'), 'changed\n')
  await stage(repo, ['a.txt'])
  await commit(repo, 'on new')
  write('a.txt', 'not committed\n')
  await assert.rejects(switchBranch(repo, 'main', false), /จะถูกทับ[^]*a\.txt/)
  assert.equal(readFileSync(join(repo, 'a.txt'), 'utf8'), 'not committed\n')
  assert.equal((await getStatus(repo)).branch, 'งาน/ใหม่')
  git(repo, 'checkout', '-q', '--', 'a.txt')
  await switchBranch(repo, 'main', false)
  assert.equal(readFileSync(join(repo, 'a.txt'), 'utf8'), 'one\n')

  for (const name of ['', '-f', 'a b', 'a..b', '@{-1}', 'MAIN', 'x~1', '--detach']) {
    await assert.rejects(createBranch(repo, name), Error, name)
  }
  await assert.rejects(switchBranch(repo, '--detach', false), /ไม่พบ branch/)
  await assert.rejects(switchBranch(repo, 'HEAD~0', false), /ไม่พบ branch/)
  status = await getStatus(repo)
  assert.deepEqual([status.branch, status.branches], ['main', ['main', 'งาน/ใหม่']])
})

test('a branch that is only on origin gets a local one that follows it', async () => {
  await publishRepo()
  pushFromElsewhere('theirs')
  git(repo, 'fetch', '-q')
  assert.deepEqual((await getStatus(repo)).remoteBranches, ['theirs'])
  await switchBranch(repo, 'theirs', true)
  const status = await getStatus(repo)
  assert.deepEqual([status.branch, status.upstream, status.remoteBranches], ['theirs', 'origin/theirs', []])
})

test('the first push of a repo without origin', async () => {
  git(repo, 'remote', 'remove', 'origin')
  assert.ok(!(await publish(repo, 'main', remote)).ok)
  write('a.txt', 'one\n')
  await stage(repo, ['a.txt'])
  await commit(repo, 'first')
  // A wrong address is not kept.
  const wrong = await publish(repo, 'main', `${remote}-missing`)
  assert.ok(!wrong.ok && wrong.reason === 'other')
  assert.equal((await getStatus(repo)).hasOrigin, false)
  assert.deepEqual(await publish(repo, 'main', remote), { ok: true })
  assert.equal((await getStatus(repo)).upstream, 'origin/main')
  assert.equal((await publish(repo, 'main', remote)).ok, false)
})

test('the first push to a repo that already has a README can be finished with the given command', async () => {
  git(repo, 'remote', 'remove', 'origin')
  pushFromElsewhere()
  write('a.txt', 'one\n')
  await stage(repo, ['a.txt'])
  await commit(repo, 'first')
  const result = await publish(repo, 'main', remote)
  assert.ok(!result.ok && result.reason === 'remote-newer' && result.message.includes('git pull --rebase origin main'))
  git(repo, 'pull', '-q', '--rebase', 'origin', 'main')
  assert.deepEqual(await push(repo, 'main', true), { ok: true })
  assert.equal(git(remote, 'log', '--format=%s', 'main').trim(), 'first\ntheirs')
})

test('fetch finds new commits and branches, and changes nothing here', async () => {
  await publishRepo()
  pushFromElsewhere()
  git(join(dirname(repo), 'other'), 'push', '-q', 'origin', 'main:ใหม่')
  write('a.txt', 'editing')
  const head = git(repo, 'rev-parse', 'main')
  assert.equal((await getStatus(repo)).behind, 0)
  await fetchRemotes(repo)
  const status = await getStatus(repo)
  assert.deepEqual([status.behind, status.remoteBranches], [1, ['ใหม่']])
  assert.equal(git(repo, 'rev-parse', 'main'), head)
  assert.equal(readFileSync(join(repo, 'a.txt'), 'utf8'), 'editing')

  // Another remote that the branch follows is fetched too.
  git(repo, 'remote', 'rename', 'origin', 'upstream')
  git(repo, 'update-ref', '-d', 'refs/remotes/upstream/ใหม่')
  await fetchRemotes(repo)
  assert.match(git(repo, 'for-each-ref', '--format=%(refname)'), /refs\/remotes\/upstream\/ใหม่/)

  git(repo, 'remote', 'set-url', 'upstream', `${remote}-missing`)
  await assert.rejects(fetchRemotes(repo), /does not (exist|appear)/)
  git(repo, 'remote', 'remove', 'upstream')
  await assert.rejects(fetchRemotes(repo), /ยังไม่มี remote/)
})

test('uncommit gives back the message and the staged files, and touches no file', async () => {
  const head = async (): Promise<string> => (await getStatus(repo)).head!
  write('a.txt', 'one\n')
  await stage(repo, ['a.txt'])
  await commit(repo, 'first')
  // The very first commit has nothing before it.
  assert.equal(await uncommit(repo, await head()), 'first')
  assert.deepEqual([(await getStatus(repo)).head, await files()], [null, ['A. a.txt']])
  await commit(repo, 'first')
  assert.deepEqual(await push(repo, 'main', true), { ok: true })
  await assert.rejects(uncommit(repo, await head()), /push ไปที่ origin\/main แล้ว/)

  write('a.txt', 'two\n')
  await stage(repo, ['a.txt'])
  await commit(repo, 'สอง\n\nรายละเอียด')
  const second = await head()
  write('a.txt', 'three\n')
  assert.equal(await uncommit(repo, second), 'สอง\n\nรายละเอียด')
  assert.deepEqual(await files(), ['MM a.txt'])
  assert.equal(readFileSync(join(repo, 'a.txt'), 'utf8'), 'three\n')
  assert.equal(git(repo, 'show', ':a.txt'), 'two\n')
  await assert.rejects(uncommit(repo, second), /เปลี่ยนไปแล้ว/)
})

test('a merge, or a commit that is on another remote branch, is not undone', async () => {
  await publishRepo()
  git(repo, 'switch', '-qc', 'side')
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'side')
  git(repo, 'push', '-q', 'origin', 'side')
  git(repo, 'switch', '-q', 'main')
  git(repo, 'merge', '-q', '--ff-only', 'side')
  await assert.rejects(uncommit(repo, (await getStatus(repo)).head!), /origin\/side/)
  git(repo, 'merge', '-q', '--no-ff', '-m', 'merge', git(repo, 'commit-tree', 'HEAD^{tree}', '-p', 'HEAD~1', '-m', 'x').trim())
  await assert.rejects(uncommit(repo, (await getStatus(repo)).head!), /merge/)
})

test('ignores exactly the file, the folder or the extension', async () => {
  const names = ['log [1] #a.txt', 'sub/log [1] #a.txt', 'log 1 #a.txt', 'ของเสีย/a/x.tmp', 'ของเสีย/y', 'b/ของเสีย/z', 'q.tmp', 'keep.txt']
  names.forEach((name) => write(name, 'x'))
  const left = async (): Promise<string[]> => (await files()).map((line) => line.slice(3)).filter((name) => name !== '.gitignore')
  await ignore(repo, 'log [1] #a.txt', 'file')
  assert.deepEqual((await left()).sort(), names.slice(1).sort())
  await ignore(repo, 'ของเสีย', 'folder')
  assert.deepEqual((await left()).sort(), ['sub/log [1] #a.txt', 'log 1 #a.txt', 'b/ของเสีย/z', 'q.tmp', 'keep.txt'].sort())
  await ignore(repo, 'q.tmp', 'extension')
  await ignore(repo, 'q.tmp', 'extension')
  assert.ok(!(await left()).includes('q.tmp'))
  assert.equal(readFileSync(join(repo, '.gitignore'), 'utf8'), '/log \\[1\\] #a.txt\n/ของเสีย/\n*.tmp\n')
})

test('an existing .gitignore keeps its content', async () => {
  write('.gitignore', '# mine\r\nnode_modules')
  write('a.log', 'x')
  await ignore(repo, 'a.log', 'file')
  assert.equal(readFileSync(join(repo, '.gitignore'), 'utf8'), '# mine\r\nnode_modules\r\n/a.log\r\n')
  // A file that git tracks already is not affected, and the user is told.
  write('t.txt', 'x')
  await stage(repo, ['t.txt'])
  await assert.rejects(ignore(repo, 't.txt', 'file'), /ยังไม่มีผล/)
  writeFileSync(join(repo, '.gitignore'), Buffer.from('\ufeffa\r\n', 'utf16le'))
  await assert.rejects(ignore(repo, 'a.log', 'file'), /UTF-8/)
  assert.equal(readFileSync(join(repo, '.gitignore')).length, 8)
})
