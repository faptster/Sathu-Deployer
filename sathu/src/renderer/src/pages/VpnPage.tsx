import { useState } from 'react'
import type { VpnInfo, VpnState } from '../../../shared/api'
import { errorText, reportError } from '../notices'
import type { VpnsState } from '../vpn'
import { VpnForm } from './VpnForm'

const STATE_TEXT: Record<VpnState, string> = {
  connected: 'ต่ออยู่',
  connecting: 'กำลังต่อ',
  disconnected: 'ไม่ได้ต่อ',
  unknown: 'ไม่ทราบสถานะ'
}

export function VpnPage({ state: { list, problem, refresh } }: { state: VpnsState }) {
  const [adding, setAdding] = useState(false)
  const [reading, setReading] = useState(false)

  const reload = async (): Promise<void> => {
    setReading(true)
    await refresh()
    setReading(false)
  }
  const openSettings = (): void =>
    void window.sathu.openVpnSettings().then((result) => result.ok || reportError(result.message), reportError)

  return (
    <div className="vpn-page">
      <header className="vpn-header">
        <h1>VPN</h1>
        <button type="button" className="secondary" disabled={reading} onClick={() => void reload()}>
          รีเฟรช
        </button>
        <button type="button" className="secondary" onClick={openSettings}>
          เปิดหน้า VPN ของ Windows
        </button>
        <button type="button" className="secondary" onClick={() => setAdding(true)}>
          เพิ่ม VPN
        </button>
      </header>
      {problem && (
        <p className="problem" role="alert">
          อ่านรายการ VPN ไม่ได้: {problem}
        </p>
      )}
      {!list && !problem && <p className="hint">กำลังอ่านรายการ VPN จาก Windows</p>}
      {list?.length === 0 && <p className="hint">ยังไม่มี VPN ใน Windows กด "เพิ่ม VPN" เพื่อเริ่ม</p>}
      <ul className="vpn-list">
        {list?.map((vpn) => (
          <VpnRow key={`${vpn.allUsers} ${vpn.name}`} vpn={vpn} refresh={refresh} />
        ))}
      </ul>
      {adding && (
        <VpnForm
          onAdded={() => {
            setAdding(false)
            void refresh()
          }}
          onClose={() => setAdding(false)}
        />
      )}
    </div>
  )
}

function VpnRow({ vpn, refresh }: { vpn: VpnInfo; refresh(): Promise<void> }) {
  /** `login` waits for the user in the window of Windows. */
  const [busy, setBusy] = useState<'connect' | 'login' | 'disconnect' | null>(null)
  const [problem, setProblem] = useState<{ text: string; offerLogin: boolean } | null>(null)

  const run = async (action: () => Promise<void>): Promise<void> => {
    setProblem(null)
    try {
      await action()
    } catch (err) {
      setProblem({ text: errorText(err), offerLogin: false })
    }
    await refresh()
    setBusy(null)
  }
  const login = async (): Promise<void> => {
    setBusy('login')
    const result = await window.sathu.connectVpn(vpn.name, vpn.allUsers, true)
    if (!result.ok) setProblem({ text: result.message, offerLogin: false })
  }
  const connect = async (): Promise<void> => {
    setBusy('connect')
    const result = await window.sathu.connectVpn(vpn.name, vpn.allUsers, false)
    if (result.ok) return
    if (result.needsLogin) await login()
    else setProblem({ text: result.message, offerLogin: true })
  }
  const disconnect = async (): Promise<void> => {
    setBusy('disconnect')
    const result = await window.sathu.disconnectVpn(vpn.name, vpn.allUsers)
    if (!result.ok) setProblem({ text: result.message, offerLogin: false })
  }

  return (
    <li className="vpn">
      <div className="vpn-name">
        <strong>{vpn.name}</strong>
        <span>
          {vpn.server} · {vpn.tunnel}
          {vpn.allUsers && ' · ใช้ได้ทุกบัญชีในเครื่อง'}
        </span>
      </div>
      <span className="vpn-state" data-state={vpn.state}>
        {busy === 'connect' && vpn.state !== 'connected' ? STATE_TEXT.connecting : STATE_TEXT[vpn.state]}
      </span>
      {vpn.state === 'disconnected' || vpn.state === 'unknown' ? (
        <button
          type="button"
          className="primary"
          aria-label={`ต่อ ${vpn.name}`}
          disabled={busy !== null}
          onClick={() => void run(connect)}
        >
          ต่อ
        </button>
      ) : (
        <button
          type="button"
          className="secondary"
          aria-label={`ตัด ${vpn.name}`}
          disabled={busy !== null}
          onClick={() => void run(disconnect)}
        >
          ตัด
        </button>
      )}
      {busy === 'login' && vpn.state !== 'connected' && (
        <p className="hint">
          ใส่รหัสในหน้าต่างของ Windows ที่เปิดขึ้นมา ถ้าไม่เห็น ให้ดูที่ taskbar ถ้าเลือกให้จำรหัสไว้ในหน้าต่างนั้น ครั้งหน้าจะกดต่อได้เลย
        </p>
      )}
      {problem && (
        <div className="problem" role="alert">
          <span>{problem.text}</span>
          {problem.offerLogin && (
            <button type="button" className="secondary" disabled={busy !== null} onClick={() => void run(login)}>
              ลองผ่านหน้าต่าง login ของ Windows
            </button>
          )}
        </div>
      )}
    </li>
  )
}
