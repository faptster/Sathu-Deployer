import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { join } from 'node:path'
import { test } from 'node:test'
import { parseVpnInput } from './validate.ts'
import { Vpns, type Run } from './vpn.ts'

const NAME = 'งาน "$(calc)"; `x` \'q'
const KEY = { name: NAME, allUsers: false }

type Row = { name: string; status: string; allUsers?: boolean }
const row = ({ name, status, allUsers = false }: Row) => ({ name, server: 's', tunnel: 'L2tp', status, allUsers })

/** Windows, as far as the class can see it. Each list takes the next state, and the last one stays. */
function fake(states: string[], code = 0) {
  const calls: { program: string; args: string[]; showWindow?: boolean }[] = []
  let waits = 0
  const run: Run = async (program, args, options) => {
    if (args.at(-1)!.includes('RasDialW')) {
      calls.push({ program: 'RasDial', args: [options!.env!['SATHU_VPN_NAME']!], showWindow: options?.showWindow })
      return { code: 0, stdout: `${code}\r\n`, stderr: '' }
    }
    if (program.endsWith('powershell.exe')) {
      const status = states.length > 1 ? states.shift()! : states[0]
      return { code: 0, stdout: JSON.stringify([row({ name: NAME, status })]), stderr: '' }
    }
    calls.push({ program, args, showWindow: options?.showWindow })
    return { code, stdout: 'ข้อความที่เปลี่ยนตามภาษา', stderr: '' }
  }
  return { vpns: new Vpns(run, async () => void waits++), calls, waits: () => waits }
}

/** The real PowerShell and the real scripts, with stand-ins for the commands that touch the VPNs of this computer. */
const withStandIns =
  (standIns: string): Run =>
  (program, args, options) =>
    new Promise((resolve) => {
      const all = [...args.slice(0, -1), `${standIns}\n${args.at(-1)}`]
      const exe = join(process.env['SystemRoot']!, 'System32', program)
      execFile(exe, all, { env: options?.env, encoding: 'utf8', windowsHide: true }, (error, stdout, stderr) =>
        resolve({ code: error ? Number(error.code) : 0, stdout, stderr })
      )
    })

const listing = (user: string, everyone: string): Run =>
  withStandIns(`
function New-Row($n, $s, $all) { [pscustomobject]@{ Name = $n; ServerAddress = 'host'; TunnelType = 'L2tp'; ConnectionStatus = $s; AllUserConnection = $all } }
function Get-VpnConnection { [CmdletBinding()] param([switch]$AllUserConnection) if ($AllUserConnection) { ${everyone} } else { ${user} } }`)

test('reads no, one and several VPNs, of the user and of everyone, with Thai names', async () => {
  const [none, one, many] = await Promise.all([
    new Vpns(listing('', '')).list(),
    new Vpns(listing('', `New-Row 'งาน ก' 'Connected' $true`)).list(),
    new Vpns(listing(`New-Row 'a' 'Disconnected' $false; New-Row 'b' 'Connecting' $false`, `New-Row 'a' 'Dormant' $true`)).list()
  ])
  assert.deepEqual(none, [])
  assert.deepEqual(one, [{ name: 'งาน ก', server: 'host', tunnel: 'L2tp', state: 'connected', allUsers: true }])
  assert.deepEqual(
    many.map((vpn) => [vpn.name, vpn.state, vpn.allUsers]),
    [['a', 'disconnected', false], ['b', 'connecting', false], ['a', 'unknown', true]]
  )
})

test('a failure of PowerShell is told, not taken for an empty list', async () => {
  await assert.rejects(new Vpns(listing(`throw 'บริการหยุดอยู่'`, '')).list(), /^Error: บริการหยุดอยู่$/)
})

test('adds a VPN with exactly what was typed, which is never part of the script', async () => {
  const input = { name: `$(exit 9) 'ก' ; %PATH%`, server: 'vpn.example.invalid', tunnel: 'L2tp', psk: `p"w' $env:PATH \`n` } as const
  const real = withStandIns(`
function Get-VpnConnection { [CmdletBinding()] param([switch]$AllUserConnection) }
function Add-VpnConnection { [CmdletBinding()] param($Name, $ServerAddress, $TunnelType, $L2tpPsk, [switch]$RememberCredential, [switch]$Force)
  throw (ConvertTo-Json -Compress @($Name, $ServerAddress, $TunnelType, $L2tpPsk)) }`)
  const scripts: string[] = []
  const run: Run = (program, args, options) => {
    scripts.push(args.join())
    return real(program, args, options)
  }
  const told = await new Vpns(run).add(input).then(() => '', (err: Error) => err.message)
  assert.deepEqual(JSON.parse(told), [input.name, input.server, input.tunnel, input.psk])
  assert.ok(scripts.every((script) => !script.includes(input.psk) && !script.includes(input.name)))
})

test('a name that is taken is refused before anything is added', async () => {
  const { vpns } = fake(['Disconnected'])
  await assert.rejects(vpns.add({ name: NAME.toUpperCase(), server: 's', tunnel: 'Automatic', psk: '' }), /อยู่แล้ว/)
})

test('connects with the saved login, without a window', async () => {
  const good = fake(['Disconnected', 'Connecting', 'Connected'])
  assert.deepEqual(await good.vpns.connect(KEY), { ok: true })
  assert.deepEqual(good.calls, [{ program: 'RasDial', args: [NAME], showWindow: undefined }])
  assert.equal(good.waits(), 1)

  const already = fake(['Connected'])
  assert.deepEqual(await already.vpns.connect(KEY), { ok: true })
  assert.deepEqual(already.calls, [])
})

test('asks for a login only if that is what is missing', async () => {
  for (const code of [691, 703]) {
    const result = await fake(['Disconnected'], code).vpns.connect(KEY)
    assert.ok(!result.ok && result.needsLogin)
  }
  for (const [code, expected] of [[868, /หาที่อยู่ของ server ไม่เจอ/], [2147952461, /2147952461/]] as const) {
    const result = await fake(['Disconnected'], code).vpns.connect(KEY)
    assert.ok(!result.ok && !result.needsLogin && expected.test(result.message))
  }
  // An exit code of 0 is not enough.
  const claimed = await fake(['Disconnected'], 0).vpns.connect(KEY)
  assert.ok(!claimed.ok && !claimed.needsLogin)
})

test('the login window is judged by the state of Windows after it is done', async () => {
  const good = fake(['Disconnected', 'Connecting', 'Connected'], 1)
  assert.deepEqual(await good.vpns.connectWithLogin(KEY), { ok: true })
  assert.deepEqual(good.calls, [{ program: 'rasphone.exe', args: ['-d', NAME], showWindow: true }])

  const cancelled = await fake(['Disconnected']).vpns.connectWithLogin(KEY)
  assert.ok(!cancelled.ok && /ยังไม่ได้ต่อ/.test(cancelled.message))
})

test('disconnecting is only a success when Windows says so', async () => {
  const good = fake(['Connected', 'Connected', 'Disconnected'])
  assert.deepEqual(await good.vpns.disconnect(KEY), { ok: true })
  assert.deepEqual(good.calls, [{ program: 'rasdial.exe', args: [NAME, '/disconnect'], showWindow: undefined }])

  assert.equal((await fake(['Connected'], 0).vpns.disconnect(KEY)).ok, false)
  const refused = fake(['Connected'], 668)
  const result = await refused.vpns.disconnect(KEY)
  assert.ok(!result.ok && /668/.test(result.message))
  assert.equal(refused.waits(), 0)
})

test('a VPN that Windows does not list is never dialled', async () => {
  const { vpns, calls } = fake(['Disconnected'])
  await assert.rejects(vpns.connect({ name: '-x', allUsers: false }), /ไม่พบ VPN/)
  await assert.rejects(vpns.connectWithLogin({ name: '-x', allUsers: false }), /ไม่พบ VPN/)
  await assert.rejects(vpns.disconnect({ name: NAME, allUsers: true }), /ไม่พบ VPN/)
  assert.deepEqual(calls, [])
})

test('the form only takes what Windows can use', () => {
  const input = { name: ' งาน ก ', server: ' vpn.example.com ', tunnel: 'L2tp', psk: ' k ' }
  assert.deepEqual(parseVpnInput(input), { name: 'งาน ก', server: 'vpn.example.com', tunnel: 'L2tp', psk: ' k ' })
  assert.equal(parseVpnInput({ ...input, tunnel: 'Ikev2' }).psk, '')
  for (const name of ['', ' ', '.x', '/disconnect', 'a:b', 'a"b', 'a\nb', '--']) assert.throws(() => parseVpnInput({ ...input, name }), name)
  for (const server of ['', 'a b', 'http://x/', '$(x)']) assert.throws(() => parseVpnInput({ ...input, server }), server)
  assert.throws(() => parseVpnInput({ ...input, tunnel: 'x' }))
  assert.throws(() => parseVpnInput({ ...input, psk: 'a\0b' }))
})

test('the dial script runs in the real Windows, and refuses a VPN that does not exist', async () => {
  const real = withStandIns('')
  // The list says that it exists, so that the script itself gets to answer.
  const run: Run = (program, args, options) =>
    args.at(-1)!.includes('RasDialW')
      ? real(program, args, options)
      : Promise.resolve({ code: 0, stdout: JSON.stringify([row({ name: 'Sathu "no such" $(1) VPN', status: 'Disconnected' })]), stderr: '' })
  const result = await new Vpns(run, async () => {}).connect({ name: 'Sathu "no such" $(1) VPN', allUsers: false })
  // 623: Windows cannot find the entry.
  assert.ok(!result.ok && !result.needsLogin && /623/.test(result.message), JSON.stringify(result))
})
