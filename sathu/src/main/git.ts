import { execFile } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { delimiter, isAbsolute, join } from 'node:path'
import type {
  ChangedFile,
  ChangeKind,
  CommitFile,
  CommitInfo,
  DiffArea,
  FileDiff,
  PushResult,
  RepoStatus
} from '../shared/api'
import { ignoreLine, type IgnoreScope } from '../shared/ignore.ts'
import { writeText } from './json-store.ts'

const MINUTE = 60_000
/** A diff longer than this is cut, because nobody reads it and the window would slow down. */
const MAX_DIFF_BYTES = 500_000
const LOG_PAGE = 100

interface Output {
  code: number
  stdout: string
  stderr: string
  /** The output was longer than `maxBytes` and has been cut. */
  cut: boolean
}

interface Options {
  input?: string
  timeout?: number
  maxBytes?: number
  /** Exit codes that are not a failure. */
  okCodes?: number[]
}

/**
 * Finds git on PATH. Starting just `git` is not safe: Windows would first look in the
 * folder the command runs in, which is the repo, and run a git.exe found there.
 */
function findGit(): string {
  for (const folder of (process.env['PATH'] ?? '').split(delimiter)) {
    const file = join(folder.replaceAll('"', ''), 'git.exe')
    if (isAbsolute(file) && existsSync(file)) return file
  }
  throw new Error('ไม่พบ git ในเครื่อง ติดตั้ง Git for Windows ก่อน แล้วเปิดแอปใหม่')
}

/** Variables that would point git at another repo, or send its questions to another program such as an editor. */
const DROPPED_VARIABLES =
  /^(electron_.*|npm_.*|git_(dir|work_tree|index_file|object_directory|common_dir|namespace|prefix|askpass|editor|pager|external_diff)|ssh_askpass)$/i

function gitEnv(): NodeJS.ProcessEnv {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !DROPPED_VARIABLES.test(name)))
  // No console questions, because nobody could answer them. Git Credential Manager has its own window.
  // English, because the reason for a rejected push is only given as text.
  return { ...env, GIT_TERMINAL_PROMPT: '0', LANGUAGE: 'en' }
}

/** What git said, without its hints and without a password or token that is part of an address. */
function describe(stderr: string): string {
  const lines = stderr.split(/\r?\n/).filter((line) => line.trim() && !/^(hint|warning):/.test(line))
  return lines
    .join('\n')
    .replace(/(\w+:\/\/)[^/\s@]*@/g, '$1')
    .slice(-2000)
}

function endTree(pid: number): void {
  // git starts further programs, and ending only git would leave those running.
  const taskkill = join(process.env['SystemRoot'] ?? 'C:\\Windows', 'System32', 'taskkill.exe')
  execFile(taskkill, ['/PID', String(pid), '/T', '/F'], { windowsHide: true }, () => {})
}

function git(cwd: string, args: string[], options: Options = {}): Promise<Output> {
  const { input = '', timeout = MINUTE, maxBytes = 64_000_000, okCodes = [0] } = options
  if (!existsSync(cwd)) throw new Error(`ไม่พบโฟลเดอร์ ${cwd} อาจถูกย้ายหรือลบไปแล้ว`)
  const exe = findGit()
  return new Promise((resolve, reject) => {
    let timedOut = false
    const child = execFile(
      exe,
      args,
      { cwd, env: gitEnv(), windowsHide: true, maxBuffer: maxBytes, encoding: 'utf8' },
      (error, stdout, stderr) => {
        clearTimeout(timer)
        const cut = error?.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER'
        // Anything but a number means that git did not run, or was ended from outside.
        const code = !error || cut ? 0 : typeof error.code === 'number' ? error.code : -1
        if (timedOut) reject(new Error(`git ใช้เวลานานเกิน ${timeout / MINUTE} นาที จึงหยุดไว้`))
        else if (!okCodes.includes(code)) {
          reject(new Error(describe(stderr) || `git ${args[0]} ไม่สำเร็จ (${error?.code ?? error?.signal})`))
        } else resolve({ code, stdout, stderr, cut })
      }
    )
    const timer = setTimeout(() => {
      timedOut = true
      if (child.pid) endTree(child.pid)
    }, timeout)
    // Git may end without reading its input. The callback above reports why.
    child.stdin?.on('error', () => {})
    child.stdin?.end(input)
  })
}

/** Paths go through stdin, so there can be any number of them. `literal` keeps `[` and `*` from being patterns. */
const PATHS_FROM_STDIN = ['--pathspec-from-file=-', '--pathspec-file-nul']
const literal = (...args: string[]): string[] => ['--literal-pathspecs', ...args]
const nulList = (paths: string[]): string => paths.map((path) => `${path}\0`).join('')

export async function findRepoRoot(folder: string): Promise<string> {
  let output: Output
  try {
    output = await git(folder, ['rev-parse', '--show-toplevel'])
  } catch (err) {
    if (err instanceof Error && /not a git repository/i.test(err.message)) {
      throw new Error(`${folder} ไม่ใช่ git repo`)
    }
    throw err
  }
  return output.stdout.replace(/\r?\n$/, '').replaceAll('/', '\\')
}

const kind = (code: string): ChangeKind | null => (code === '.' ? null : (code as ChangeKind))

/** Reads `git status --porcelain=v2 -z --branch`. */
export function parseStatus(output: string): Pick<RepoStatus, 'branch' | 'upstream' | 'head' | 'files'> & {
  ahead: number | null
  behind: number
} {
  const status = {
    branch: null as string | null,
    upstream: null as string | null,
    head: null as string | null,
    ahead: null as number | null,
    behind: 0,
    files: [] as ChangedFile[]
  }
  const records = output.split('\0')
  for (let i = 0; i < records.length; i++) {
    const record = records[i]
    const fields = record.split(' ')
    /** Paths can hold spaces, and are always last. */
    const pathFrom = (field: number): string => fields.slice(field).join(' ')
    switch (record[0]) {
      case '#': {
        const value = pathFrom(2)
        if (fields[1] === 'branch.oid' && value !== '(initial)') status.head = value
        if (fields[1] === 'branch.head' && value !== '(detached)') status.branch = value
        if (fields[1] === 'branch.upstream') status.upstream = value
        if (fields[1] === 'branch.ab') {
          status.ahead = Number(fields[2])
          status.behind = -Number(fields[3])
        }
        break
      }
      case '1':
        status.files.push({ path: pathFrom(8), origPath: null, staged: kind(record[2]), unstaged: kind(record[3]) })
        break
      case '2':
        // The old path is a record of its own.
        status.files.push({
          path: pathFrom(9),
          origPath: records[++i],
          staged: kind(record[2]),
          unstaged: kind(record[3])
        })
        break
      case 'u':
        status.files.push({ path: pathFrom(10), origPath: null, staged: null, unstaged: 'U' })
        break
      case '?':
        status.files.push({ path: pathFrom(1), origPath: null, staged: null, unstaged: '?' })
        break
    }
  }
  return status
}

export async function getStatus(repo: string): Promise<RepoStatus> {
  const [{ stdout }, remotes, refs] = await Promise.all([
    // No optional locks, so that looking never gets in the way of a git command in a terminal.
    git(repo, ['--no-optional-locks', 'status', '--porcelain=v2', '-z', '--branch', '--untracked-files=all']),
    git(repo, ['remote']),
    git(repo, ['for-each-ref', '--format=%(refname)', 'refs/heads', 'refs/remotes/origin'])
  ])
  const { ahead, ...status } = parseStatus(stdout)
  let unpushed = ahead ?? 0
  if (ahead === null && status.head) {
    // Nothing to compare the branch with, so count what is on no remote at all.
    unpushed = Number((await git(repo, ['rev-list', '--count', 'HEAD', '--not', '--remotes'])).stdout)
  }
  const namesIn = (folder: string): string[] =>
    refs.stdout
      .split(/\r?\n/)
      .filter((ref) => ref.startsWith(folder))
      .map((ref) => ref.slice(folder.length))
  const branches = namesIn('refs/heads/')
  return {
    ...status,
    unpushed,
    hasOrigin: remotes.stdout.split(/\r?\n/).includes('origin'),
    branches,
    remoteBranches: namesIn('refs/remotes/origin/').filter((name) => name !== 'HEAD' && !branches.includes(name))
  }
}

const PLAIN_DIFF = ['--no-color', '--no-ext-diff', '--no-textconv']
/** Without this, names that are not English are shown as numbers. */
const READABLE_NAMES = ['-c', 'core.quotepath=false']

export async function getDiff(
  repo: string,
  { path, origPath, area }: { path: string; origPath: string | null; area: DiffArea }
): Promise<FileDiff> {
  const paths = origPath === null ? [path] : [origPath, path]
  const args = {
    staged: literal('diff', '--cached', '--find-renames', ...PLAIN_DIFF, '--', ...paths),
    unstaged: literal('diff', '--find-renames', ...PLAIN_DIFF, '--', ...paths),
    // Not in git yet, so compare it with nothing.
    untracked: ['diff', '--no-index', ...PLAIN_DIFF, '--', '/dev/null', path]
  }[area]
  const { stdout, cut } = await git(repo, ['--no-optional-locks', ...READABLE_NAMES, ...args], {
    maxBytes: MAX_DIFF_BYTES,
    okCodes: area === 'untracked' ? [0, 1] : [0]
  })
  return { text: stdout, cut }
}

export async function getLog(repo: string, skip: number): Promise<{ commits: CommitInfo[]; more: boolean }> {
  // One more than a page, to know whether there is another.
  const { stdout } = await git(repo, [
    ...['log', '-z', '--no-show-signature', '--no-color', '--format=%H%x1f%P%x1f%an%x1f%aI%x1f%B'],
    ...[`--max-count=${LOG_PAGE + 1}`, `--skip=${skip}`, 'HEAD', '--']
  ])
  const commits = stdout
    .split('\0')
    .filter(Boolean)
    .map((record) => {
      const [hash, parents, author, date, ...message] = record.split('\x1f')
      return { hash, parents: parents.split(' ').filter(Boolean), author, date, message: message.join('\x1f').trim() }
    })
  return { commits: commits.slice(0, LOG_PAGE), more: commits.length > LOG_PAGE }
}

/** The commits that `unpushed` in the status counts, by the same rule. */
export async function getUnpushed(repo: string): Promise<string[]> {
  // Fails if there is no upstream, or if it was never fetched.
  const upstream = await git(repo, ['rev-parse', '--quiet', '--verify', '@{upstream}'], { okCodes: [0, 1, 128] })
  const known = upstream.code === 0 ? upstream.stdout.trim() : '--remotes'
  const { stdout } = await git(repo, ['rev-list', 'HEAD', '--not', known, '--'])
  return stdout.split(/\r?\n/).filter(Boolean)
}

const SHOW = ['show', '--diff-merges=first-parent', '--no-show-signature', '--format=', '--find-renames']

export async function getCommitFiles(repo: string, hash: string): Promise<CommitFile[]> {
  const { stdout } = await git(repo, [...SHOW, '--name-status', '-z', hash, '--'])
  const fields = stdout.split('\0')
  const files: CommitFile[] = []
  for (let i = 0; i + 1 < fields.length; ) {
    // Such as `M`, or `R087` followed by both the old and the new path.
    const code = fields[i++].trim()[0] as ChangeKind
    const origPath = code === 'R' || code === 'C' ? fields[i++] : null
    files.push({ path: fields[i++], origPath, kind: code })
  }
  return files
}

export async function getCommitDiff(
  repo: string,
  hash: string,
  { path, origPath }: Pick<CommitFile, 'path' | 'origPath'>
): Promise<FileDiff> {
  const paths = origPath === null ? [path] : [origPath, path]
  const { stdout, cut } = await git(repo, [...READABLE_NAMES, ...literal(...SHOW, ...PLAIN_DIFF, hash, '--', ...paths)], {
    maxBytes: MAX_DIFF_BYTES
  })
  return { text: stdout, cut }
}

/** Switches branch, keeping changes that are not committed. Git refuses if it would have to overwrite them. */
async function switchTo(repo: string, args: string[]): Promise<void> {
  try {
    await git(repo, ['switch', '--quiet', ...args], { timeout: 10 * MINUTE })
  } catch (err) {
    if (err instanceof Error && /would be overwritten/i.test(err.message)) {
      const files = err.message.split('\n').filter((line) => line.startsWith('\t'))
      throw new Error(`ไฟล์ที่แก้ค้างอยู่จะถูกทับ ให้ commit ไฟล์เหล่านี้ก่อน\n${files.join('\n')}`)
    }
    throw err
  }
}

export async function switchBranch(repo: string, branch: string, fromOrigin: boolean): Promise<void> {
  const { branches, remoteBranches } = await getStatus(repo)
  if (!(fromOrigin ? remoteBranches : branches).includes(branch)) throw new Error(`ไม่พบ branch ${branch}`)
  await switchTo(repo, fromOrigin ? ['--track', '--create', branch, `refs/remotes/origin/${branch}`] : ['--no-guess', branch])
}

export async function createBranch(repo: string, branch: string): Promise<void> {
  const { branches, remoteBranches } = await getStatus(repo)
  const taken = [...branches, ...remoteBranches].find((name) => name.toLowerCase() === branch.toLowerCase())
  if (taken) throw new Error(`มี branch ชื่อ ${taken} อยู่แล้ว`)
  // Git prints the name back, or what a shorthand such as @{-1} stands for.
  const check = await git(repo, ['check-ref-format', '--branch', branch], { okCodes: [0, 1, 128] })
  if (check.code !== 0 || check.stdout.trim() !== branch) {
    throw new Error('ชื่อ branch ใช้ไม่ได้ ห้ามมีช่องว่าง, .. หรือ ~ ^ : ? * [ \\ และห้ามขึ้นต้นด้วย -')
  }
  await switchTo(repo, ['--no-track', '--create', branch])
}

export async function stage(repo: string, paths: string[]): Promise<void> {
  await git(repo, literal('add', '--all', ...PATHS_FROM_STDIN), { input: nulList(paths) })
}

export async function unstage(repo: string, paths: string[]): Promise<void> {
  await git(repo, literal('reset', '--quiet', ...PATHS_FROM_STDIN), { input: nulList(paths) })
}

/** Commits what is staged and nothing else. */
export async function commit(repo: string, message: string): Promise<void> {
  try {
    // Hooks run here, and may take a while. `whitespace` keeps lines that start with #.
    await git(repo, ['commit', '--quiet', '--file=-', '--cleanup=whitespace'], { input: message, timeout: 10 * MINUTE })
  } catch (err) {
    if (err instanceof Error && /tell me who you are|unable to auto-detect email/i.test(err.message)) {
      throw new Error(
        'git ยังไม่รู้ชื่อและอีเมลของคุณ ตั้งใน terminal ด้วย git config --global user.name "ชื่อ" และ git config --global user.email "อีเมล" แล้วลองใหม่'
      )
    }
    throw err
  }
}

/** Undoes the newest commit and returns its message. Its changes stay staged, and no file is touched. */
export async function uncommit(repo: string, hash: string): Promise<string> {
  const [{ head, branch }, merging] = await Promise.all([
    getStatus(repo),
    git(repo, ['rev-parse', '--quiet', '--verify', 'MERGE_HEAD'], { okCodes: [0, 1] })
  ])
  if (head !== hash) throw new Error('commit ล่าสุดเปลี่ยนไปแล้ว ดูข้อมูลล่าสุดแล้วลองใหม่')
  // No branch usually means that a rebase is going on.
  if (branch === null || merging.code === 0) throw new Error('กำลัง merge หรือ rebase อยู่ หรือไม่ได้อยู่บน branch ให้จัดการใน terminal ก่อน')
  const onRemote = await git(repo, ['for-each-ref', '--count=1', `--contains=${hash}`, '--format=%(refname:short)', 'refs/remotes'])
  if (onRemote.stdout.trim()) {
    throw new Error(`commit นี้ push ไปที่ ${onRemote.stdout.trim()} แล้ว ถ้ายกเลิกจะต้อง force push ซึ่งแอปไม่ทำ`)
  }
  const [{ parents, message }] = (await getLog(repo, 0)).commits
  if (parents.length > 1) throw new Error('commit ล่าสุดเกิดจากการ merge จึงยกเลิกจากที่นี่ไม่ได้ ให้ทำใน terminal')
  // The old value is given too, so that git refuses if a commit was made in the meantime.
  await git(repo, parents.length === 1 ? ['update-ref', '-m', 'uncommit', 'HEAD', parents[0], hash] : ['update-ref', '-d', 'HEAD', hash])
  return message
}

/** Adds a line to the .gitignore of the repo. Only has an effect on files that git does not track yet. */
export async function ignore(repo: string, path: string, scope: IgnoreScope): Promise<void> {
  const file = join(repo, '.gitignore')
  const line = ignoreLine(path, scope)
  let text = ''
  if (existsSync(file)) {
    try {
      text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(readFileSync(file))
    } catch {
      text = '\0'
    }
    // Such as UTF-16 from an old PowerShell. Git cannot read that either, and adding to it would break it.
    if (text.includes('\0')) throw new Error('.gitignore ไม่ได้บันทึกแบบ UTF-8 จึงเพิ่มไม่ได้ ให้บันทึกไฟล์ใหม่เป็น UTF-8 ก่อน')
  }
  if (!text.split(/\r?\n/).includes(line)) {
    const lineBreak = text.includes('\r\n') ? '\r\n' : '\n'
    const before = text === '' || text.endsWith('\n') ? text : text + lineBreak
    writeText(file, before + line + lineBreak)
  }
  const { code } = await git(repo, ['check-ignore', '--quiet', '--', scope === 'folder' ? `${path}/` : path], { okCodes: [0, 1] })
  if (code === 1) throw new Error(`เพิ่ม ${line} แล้ว แต่ยังไม่มีผล เพราะ git ติดตามไฟล์นี้อยู่ หรือมี .gitignore อื่นที่ยกเว้นไว้`)
}

async function config(repo: string, key: string): Promise<string> {
  return (await git(repo, ['config', '--get', key], { okCodes: [0, 1] })).stdout.trim()
}

/** ssh asks on a console that nobody can see. This makes it fail with a message, unless the user chose their own ssh. */
async function quietSsh(repo: string): Promise<string[]> {
  const ownSsh = process.env['GIT_SSH_COMMAND'] || process.env['GIT_SSH'] || (await config(repo, 'core.sshCommand'))
  return ownSsh ? [] : ['-c', 'core.sshCommand=ssh -o BatchMode=yes']
}

/** Fetches from origin, and from the remote that the current branch follows if that is another one. */
export async function fetchRemotes(repo: string): Promise<void> {
  const { branch, hasOrigin } = await getStatus(repo)
  const followed = branch === null ? '' : await config(repo, `branch.${branch}.remote`)
  const remotes = new Set([hasOrigin ? 'origin' : '', followed].filter((name) => name && name !== '.'))
  if (remotes.size === 0) throw new Error('repo นี้ยังไม่มี remote')
  await git(repo, [...(await quietSsh(repo)), 'fetch', '--quiet', '--multiple', ...remotes], { timeout: 10 * MINUTE })
}

/**
 * Pushes `branch` to the branch of the same name, never by force. The branch is named in full,
 * so settings such as push.default or a `+` in remote.<name>.push cannot make it do anything else.
 * `setUpstream` must be the user's explicit choice.
 */
export async function push(repo: string, branch: string, setUpstream: boolean): Promise<PushResult> {
  const status = await getStatus(repo)
  if (status.branch !== branch) return { ok: false, reason: 'other', message: 'branch เปลี่ยนไปแล้ว ดูข้อมูลล่าสุดแล้วลองใหม่' }

  const ref = `refs/heads/${branch}`
  let remote = 'origin'
  if (setUpstream) {
    if (!status.hasOrigin) return { ok: false, reason: 'other', message: 'repo นี้ไม่มี remote ชื่อ origin' }
  } else {
    remote = await config(repo, `branch.${branch}.remote`)
    const [target, pushRemote, pushDefault] = await Promise.all([
      config(repo, `branch.${branch}.merge`),
      config(repo, `branch.${branch}.pushRemote`),
      config(repo, 'remote.pushDefault')
    ])
    if (!remote || !target) return { ok: false, reason: 'no-upstream', message: `branch ${branch} ยังไม่มี upstream` }
    if (target !== ref || remote === '.' || (pushRemote || pushDefault || remote) !== remote) {
      return {
        ok: false,
        reason: 'use-terminal',
        message: `branch ${branch} ตั้ง upstream เป็น ${status.upstream ?? target} หรือตั้งให้ push ไปที่อื่น แอปไม่ push ให้เพื่อกันขึ้นผิด branch ให้ push ใน terminal แทน`
      }
    }
  }

  const args = ['push', '--porcelain', '--no-force', ...(setUpstream ? ['--set-upstream'] : []), remote, `${ref}:${ref}`]
  const { code, stdout, stderr } = await git(repo, [...(await quietSsh(repo)), ...args], {
    timeout: 10 * MINUTE,
    okCodes: [0, 1, 128]
  })
  if (code === 0) return { ok: true }

  const rejected = stdout.split(/\r?\n/).find((line) => line.startsWith('!'))
  if (rejected && /\[rejected\] \((fetch first|non-fast-forward)\)/.test(rejected)) {
    return {
      ok: false,
      reason: 'remote-newer',
      // Without an upstream, git has to be told what to pull.
      message: `remote มี commit ที่เครื่องนี้ยังไม่มี จึงยัง push ไม่ได้ ให้ดึงมารวมก่อนใน terminal ด้วย git pull --rebase${setUpstream ? ` origin ${branch}` : ''} แล้ว push อีกครั้ง`
    }
  }
  const why = rejected?.split('\t').at(-1)
  return { ok: false, reason: 'other', message: [describe(stderr), why].filter(Boolean).join('\n') || `git push ไม่สำเร็จ (exit code ${code})` }
}

export interface Credential {
  password: string
  /** All that git's credential helper said, to give back when reporting how it went. */
  raw: string
}

/** Asks the user's credential helper, normally Git Credential Manager, which shows its own login window if needed. */
export async function askCredential(repo: string, host: string): Promise<Credential> {
  let output: Output
  try {
    output = await git(repo, ['credential', 'fill'], { input: `protocol=https\nhost=${host}\n\n`, timeout: 10 * MINUTE })
  } catch {
    // The reason is not repeated here, because this is the one place where git handles the login itself.
    throw new Error(`ยังไม่ได้ login ${host} หรือปิดหน้าต่าง login ไปก่อน กด Push เพื่อลองใหม่`)
  }
  const password = /^password=(.+)$/m.exec(output.stdout)?.[1].trim()
  if (!password) throw new Error(`ไม่ได้รับ login ของ ${host} จาก Git Credential Manager`)
  return { password, raw: output.stdout }
}

/** Tells the credential helper to keep a login that worked, or to forget one that did not. */
export async function reportCredential(repo: string, action: 'approve' | 'reject', { raw }: Credential): Promise<void> {
  await git(repo, ['credential', action], { input: `${raw.trimEnd()}\n\n` })
}

/** The first push of a repo that has no origin yet. `keepOrigin` is for an address that is known to be right. */
export async function publish(repo: string, branch: string, url: string, keepOrigin = false): Promise<PushResult> {
  const status = await getStatus(repo)
  if (status.hasOrigin) return { ok: false, reason: 'other', message: 'repo นี้มี remote ชื่อ origin อยู่แล้ว' }
  if (!status.head) return { ok: false, reason: 'other', message: 'ยังไม่มี commit ให้ push' }

  await git(repo, ['remote', 'add', 'origin', url])
  let result: PushResult
  try {
    result = await push(repo, branch, true)
  } catch (err) {
    result = { ok: false, reason: 'other', message: err instanceof Error ? err.message : String(err) }
  }
  // If the new repo already has files, such as a README, the address is right and is needed to pull them.
  if (result.ok || keepOrigin || result.reason === 'remote-newer') return result
  // The address may be wrong, so let the user enter it again.
  await git(repo, ['remote', 'remove', 'origin'])
  return result
}
