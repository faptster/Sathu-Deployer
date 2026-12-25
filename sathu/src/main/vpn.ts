import { execFile } from 'node:child_process'
import { networkInterfaces } from 'node:os'
import { join } from 'node:path'
import type { Result, VpnInfo, VpnInput, VpnState } from '../shared/api'

interface Output {
  code: number
  stdout: string
  stderr: string
}

interface Options {
  env?: NodeJS.ProcessEnv
  timeout?: number
  /** For a program that must show its own window. */
  showWindow?: boolean
}

/** Runs a program from System32. Fails only if it did not run to its end by itself. */
export type Run = (program: string, args: string[], options?: Options) => Promise<Output>

const run: Run = (program, args, { env = process.env, timeout = 0, showWindow = false } = {}) =>
  new Promise((resolve, reject) => {
    const exe = join(process.env['SystemRoot'] ?? 'C:\\Windows', 'System32', program)
    const child = execFile(exe, args, { env, timeout, windowsHide: !showWindow, encoding: 'utf8' }, (error, stdout, stderr) => {
      if (!error) resolve({ code: 0, stdout, stderr })
      else if (typeof error.code === 'number') resolve({ code: error.code, stdout, stderr })
      else if (error.killed) reject(new Error(`${program} ใช้เวลานานเกิน ${timeout / 1000} วินาที จึงหยุดไว้`))
      else reject(new Error(`เปิด ${program} ไม่ได้ (${error.code ?? error.signal})`))
    })
    child.stdin?.end()
  })

/** The scripts are fixed text without double quotes. What the user typed only ever goes in through the environment. */
const LIST_SCRIPT = `
$found = @(Get-VpnConnection -ErrorAction Stop) + @(Get-VpnConnection -AllUserConnection -ErrorAction Stop)
$list = @($found | ForEach-Object { @{
  name = [string]$_.Name
  server = [string]$_.ServerAddress
  tunnel = [string]$_.TunnelType
  status = [string]$_.ConnectionStatus
  allUsers = [bool]$_.AllUserConnection
} })
ConvertTo-Json -Compress -InputObject $list`

/** -Force only answers the warning that the key is handed over as plain text. RememberCredential is what Windows Settings does. */
const ADD_SCRIPT = `
$options = @{
  Name = $env:SATHU_VPN_NAME
  ServerAddress = $env:SATHU_VPN_SERVER
  TunnelType = $env:SATHU_VPN_TUNNEL
  RememberCredential = $true
  Force = $true
  ErrorAction = 'Stop'
}
if ($env:SATHU_VPN_PSK) { $options.L2tpPsk = $env:SATHU_VPN_PSK }
Add-VpnConnection @options`

/** This Windows PowerShell must not load the modules of a newer PowerShell that the app was started from. */
const DROPPED_VARIABLES = /^(psmodulepath|electron_.*|npm_.*)$/i

async function powershell(run: Run, script: string, values: Record<string, string> = {}): Promise<string> {
  const inherited = Object.fromEntries(Object.entries(process.env).filter(([name]) => !DROPPED_VARIABLES.test(name)))
  const command = `
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = New-Object Text.UTF8Encoding $false
try {${script}
} catch {
  $_.Exception.Message
  exit 3
}`
  const { code, stdout, stderr } = await run(
    'WindowsPowerShell\\v1.0\\powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', command],
    { env: { ...inherited, ...values }, timeout: 60_000 }
  )
  if (code !== 0) throw new Error((code === 3 && stdout.trim()) || stderr.trim() || `PowerShell ทำงานไม่สำเร็จ (exit code ${code})`)
  return stdout
}

/** Windows gives these words in English in every language. */
const STATES: Record<string, VpnState> = {
  Connected: 'connected',
  Limited: 'connected',
  Connecting: 'connecting',
  Disconnected: 'disconnected',
  NotConnected: 'disconnected'
}

export function parseVpns(json: string): VpnInfo[] {
  const data: unknown = JSON.parse(json)
  if (!Array.isArray(data)) throw new Error('อ่านรายการ VPN จาก Windows ไม่ได้')
  return data.map(({ name, server, tunnel, status, allUsers }) => ({
    name: String(name),
    server: String(server),
    tunnel: String(tunnel),
    state: STATES[String(status)] ?? 'unknown',
    allUsers: allUsers === true
  }))
}

type VpnKey = Pick<VpnInfo, 'name' | 'allUsers'>

/** The VPNs that Windows itself knows, the same ones as in its Quick Settings. Nothing here needs admin rights. */
export class Vpns {
  readonly #run: Run
  readonly #wait: (ms: number) => Promise<unknown>

  /** The arguments are only given by tests. */
  constructor(runProgram: Run = run, wait = (ms: number): Promise<unknown> => new Promise((done) => setTimeout(done, ms))) {
    this.#run = runProgram
    this.#wait = wait
  }

  async list(): Promise<VpnInfo[]> {
    return parseVpns(await powershell(this.#run, LIST_SCRIPT))
  }

  async #find({ name, allUsers }: VpnKey): Promise<VpnInfo> {
    const vpn = (await this.list()).find((item) => item.name === name && item.allUsers === allUsers)
    if (!vpn) throw new Error(`ไม่พบ VPN ชื่อ ${name} อาจถูกลบไปแล้ว`)
    return vpn
  }

  /** Windows can take a moment to show what a program that has already ended did. */
  async #settledState(key: VpnKey, isSettled: (state: VpnState) => boolean): Promise<VpnState> {
    for (let tries = 1; ; tries++) {
      const { state } = await this.#find(key)
      if (isSettled(state) || tries === 5) return state
      await this.#wait(1000)
    }
  }

  /** Opens the window of Windows that asks for the password, and answers when that window is done. */
  async connect(key: VpnKey): Promise<Result> {
    if ((await this.#find(key)).state === 'connected') return { ok: true }
    const { code } = await this.#run('rasphone.exe', ['-d', key.name], { showWindow: true })
    const state = await this.#settledState(key, (now) => now !== 'connecting')
    if (state === 'connected') return { ok: true }
    return { ok: false, message: `ยังไม่ได้ต่อ ${key.name} หน้าต่างของ Windows ถูกปิดหรือต่อไม่สำเร็จ (exit code ${code})` }
  }

  async disconnect(key: VpnKey): Promise<Result> {
    await this.#find(key)
    const { code } = await this.#run('rasdial.exe', [key.name, '/disconnect'], { timeout: 60_000 })
    // The exit code alone proves nothing: it is 0 even for a VPN that does not exist.
    const state = await this.#settledState(key, (now) => code !== 0 || now === 'disconnected')
    if (state === 'disconnected') return { ok: true }
    return { ok: false, message: `ตัด ${key.name} ไม่สำเร็จ (exit code ${code}) ลองตัดจาก Quick Settings ของ Windows` }
  }

  async add({ name, server, tunnel, psk }: VpnInput): Promise<void> {
    if ((await this.list()).some((item) => item.name.toLowerCase() === name.toLowerCase())) {
      throw new Error(`มี VPN ชื่อ ${name} อยู่แล้ว`)
    }
    await powershell(this.#run, ADD_SCRIPT, {
      SATHU_VPN_NAME: name,
      SATHU_VPN_SERVER: server,
      SATHU_VPN_TUNNEL: tunnel,
      SATHU_VPN_PSK: psk
    })
  }
}

/**
 * Calls back when a network adapter comes or goes. A connected VPN is one, so this notices
 * a change made outside the app without starting PowerShell all the time.
 */
export function watchNetworks(onChange: () => void): void {
  const names = (): string => Object.keys(networkInterfaces()).sort().join('\n')
  let last = names()
  setInterval(() => {
    const now = names()
    if (now === last) return
    last = now
    onChange()
  }, 3000).unref()
}
