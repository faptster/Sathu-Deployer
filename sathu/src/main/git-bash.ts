import { app, dialog, type BrowserWindow } from 'electron'
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { spawn } from 'node-pty'
import type { Result, TerminalSize } from '../shared/api'
import { readJson, writeJson } from './json-store'
import { addNotice } from './notices'
import type { SessionBackend, SessionEvents } from './sessions'

const run = promisify(execFile)

interface GitBash {
  /**
   * <git root>\usr\bin\bash.exe. The better known bin\bash.exe only launches this one, and if a tab closes
   * while it does, the real shell misses the signal and is left running.
   */
  exe: string
  /** Tells the login scripts which toolchain to put on PATH. bin\bash.exe would set it. */
  msystem: string
}

let gitBash: GitBash | null = null

const settingsFile = (): string => join(app.getPath('userData'), 'settings.json')

function parseSettings(data: unknown): { bashPath?: string } {
  if (typeof data !== 'object' || data === null) throw new Error('settings must be an object')
  const path = (data as Record<string, unknown>)['bashPath']
  if (path !== undefined && typeof path !== 'string') throw new Error('bashPath must be a string')
  return { bashPath: path }
}

function gitBashIn(root: string): GitBash | null {
  const exe = join(root, 'usr', 'bin', 'bash.exe')
  if (!existsSync(exe)) return null
  const toolchain = ['ucrt64', 'mingw64', 'clangarm64', 'mingw32'].find((name) => existsSync(join(root, name, 'bin')))
  return { exe, msystem: (toolchain ?? 'msys').toUpperCase() }
}

/** Accepts both <git root>\bin\bash.exe and <git root>\usr\bin\bash.exe. */
function gitBashFromFile(path: string): GitBash | null {
  return gitBashIn(resolve(dirname(path), '..')) ?? gitBashIn(resolve(dirname(path), '..', '..'))
}

async function detectGitBash(): Promise<GitBash | null> {
  try {
    // Prints <git root>\<mingw64 or ucrt64>\libexec\git-core
    const { stdout } = await run('git', ['--exec-path'], { windowsHide: true, timeout: 10_000 })
    return gitBashIn(resolve(stdout.trim(), '../../..'))
  } catch {
    // Git is missing or broken. The caller tells the user that bash was not found.
    return null
  }
}

export async function prepareBash(): Promise<Result> {
  if (gitBash && existsSync(gitBash.exe)) return { ok: true }
  gitBash = await detectGitBash()
  if (gitBash) return { ok: true }

  const { value: settings, problem } = readJson(settingsFile(), parseSettings, {})
  if (problem) addNotice(problem)
  if (settings.bashPath) gitBash = gitBashFromFile(settings.bashPath)
  if (gitBash) return { ok: true }
  return {
    ok: false,
    message: settings.bashPath
      ? `ไม่พบ Git Bash จาก git ในเครื่อง และไม่พบไฟล์ที่เคยเลือกไว้ (${settings.bashPath})`
      : 'ไม่พบ Git Bash จาก git ในเครื่อง'
  }
}

export async function chooseBash(win: BrowserWindow): Promise<Result | null> {
  const { canceled, filePaths } = await dialog.showOpenDialog(win, {
    title: 'เลือก bash.exe ของ Git',
    filters: [{ name: 'bash.exe', extensions: ['exe'] }],
    properties: ['openFile']
  })
  const path = filePaths[0]
  if (canceled || !path) return null

  if (basename(path).toLowerCase() !== 'bash.exe') {
    return { ok: false, message: `ต้องเลือกไฟล์ชื่อ bash.exe แต่ไฟล์ที่เลือกคือ ${basename(path)}` }
  }
  const chosen = gitBashFromFile(path)
  if (!chosen) {
    return { ok: false, message: `${path} ไม่ใช่ Git Bash (อาจเป็น bash ของ WSL) ปกติอยู่ที่ <โฟลเดอร์ Git>\\bin\\bash.exe` }
  }
  try {
    writeJson(settingsFile(), { bashPath: path })
  } catch (err) {
    addNotice(`จำตำแหน่ง bash.exe ไม่ได้ ครั้งหน้าต้องเลือกใหม่: ${err instanceof Error ? err.message : err}`)
  }
  gitBash = chosen
  return { ok: true }
}

/** The shell gets the user's environment, without what Electron and npm add in development. */
function shellEnv(msystem: string): NodeJS.ProcessEnv {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(electron_|npm_)/i.test(name)))
  return { ...env, TERM: 'xterm-256color', MSYSTEM: msystem, PLINK_PROTOCOL: 'ssh' }
}

/**
 * Ends copies of the shell that its own end left behind. Bash runs $(...) in a fork of itself, and a
 * fork whose parent is killed at that moment hangs forever. A fork has the command line of its parent,
 * so the marker finds exactly these and no other terminal's shells.
 */
async function endLeftoverForks(marker: string): Promise<void> {
  const script = `
    for ($i = 0; $i -lt 3; $i++) {
      $left = @(Get-CimInstance Win32_Process -Filter "Name = 'bash.exe'" |
        Where-Object { $_.CommandLine -and $_.CommandLine.Contains($env:SATHU_SHELL) })
      if ($left.Count -eq 0) { break }
      $left | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
      Start-Sleep -Milliseconds 100
    }
    exit 0`
  const powershell = join(
    process.env['SystemRoot'] ?? 'C:\\Windows',
    'System32\\WindowsPowerShell\\v1.0\\powershell.exe'
  )
  try {
    await run(powershell, ['-NoProfile', '-NonInteractive', '-Command', script], {
      windowsHide: true,
      timeout: 15_000,
      env: { ...process.env, SATHU_SHELL: marker }
    })
  } catch (err) {
    addNotice(`เช็ค bash ที่อาจค้างหลังปิดแท็บไม่ได้: ${err instanceof Error ? err.message : err}`)
  }
}

export function startBash({ cols, rows }: TerminalSize, events: SessionEvents, folder?: string): SessionBackend {
  if (!gitBash) throw new Error('ยังไม่พบ Git Bash')
  // A login shell ignores --rcfile, which makes it a safe place for the marker.
  const marker = `sathu-shell-${randomUUID()}`
  const pty = spawn(gitBash.exe, ['--rcfile', marker, '--login', '-i'], {
    cols,
    rows,
    cwd: folder ?? app.getPath('home'),
    env: shellEnv(gitBash.msystem)
  })
  const firstOutput = new Promise<void>((resolve) => pty.onData(() => resolve()))
  pty.onData(events.onData)
  let exited = false
  const ended = new Promise<void>((resolve) => {
    pty.onExit(({ exitCode }) => {
      exited = true
      events.onExit(`จบการทำงานแล้ว (exit code ${exitCode})`)
      resolve()
    })
  })
  return {
    write: (data) => pty.write(data),
    resize: (size) => {
      try {
        pty.resize(size.cols, size.rows)
      } catch (err) {
        // node-pty reports the exit about a second after the shell has ended.
        if (!(err instanceof Error && err.message.includes('already exited'))) throw err
      }
    },
    pause: () => pty.pause(),
    resume: () => pty.resume(),
    kill: async () => {
      // Closing the pseudoconsole ends every process attached to it. node-pty can only do that after
      // the first output and while the shell is alive. The shell itself may be too new to notice.
      await Promise.race([firstOutput, ended])
      if (exited) return
      pty.kill()
      try {
        process.kill(pty.pid)
      } catch {
        // It has already ended.
      }
      await ended
      await endLeftoverForks(marker)
    }
  }
}
