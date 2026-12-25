import { useState, type FormEvent } from 'react'
import { TUNNEL_TYPES, type TunnelType } from '../../../shared/api'
import { Dialog } from '../Dialog'
import { errorText } from '../notices'

const TUNNEL_TEXT: Record<TunnelType, string> = {
  Automatic: 'อัตโนมัติ',
  L2tp: 'L2TP/IPsec',
  Ikev2: 'IKEv2',
  Sstp: 'SSTP',
  Pptp: 'PPTP (ไม่ปลอดภัย)'
}

export function VpnForm({ onAdded, onClose }: { onAdded(): void; onClose(): void }) {
  const [name, setName] = useState('')
  const [server, setServer] = useState('')
  const [tunnel, setTunnel] = useState<TunnelType>('Automatic')
  const [psk, setPsk] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault()
    setBusy(true)
    setProblem(null)
    try {
      const result = await window.sathu.addVpn({ name, server, tunnel, psk: tunnel === 'L2tp' ? psk : '' })
      if (result.ok) return onAdded()
      setProblem(result.message)
    } catch (err) {
      setProblem(errorText(err))
    }
    setBusy(false)
  }

  return (
    <Dialog title="เพิ่ม VPN" onClose={onClose}>
      <form onSubmit={(event) => void submit(event)}>
        <label className="field">
          ชื่อ
          <input autoFocus required value={name} placeholder="เช่น VPN ที่ทำงาน" onChange={(event) => setName(event.target.value)} />
        </label>
        <label className="field">
          Server
          <input required value={server} placeholder="vpn.example.com" onChange={(event) => setServer(event.target.value)} />
        </label>
        <label className="field">
          ชนิด tunnel
          <select value={tunnel} onChange={(event) => setTunnel(event.target.value as TunnelType)}>
            {TUNNEL_TYPES.map((type) => (
              <option key={type} value={type}>
                {TUNNEL_TEXT[type]}
              </option>
            ))}
          </select>
        </label>
        {tunnel === 'L2tp' && (
          <label className="field">
            Pre-shared key (เว้นว่างถ้าใช้ certificate)
            <input type="password" autoComplete="off" value={psk} onChange={(event) => setPsk(event.target.value)} />
          </label>
        )}
        <p className="hint">
          VPN จะไปอยู่ใน Windows และเห็นใน Quick Settings ด้วย username และ password ใส่ตอนกดต่อ ค่าอื่นแก้ได้ที่หน้า VPN ของ
          Windows
        </p>
        {problem && (
          <p className="problem" role="alert">
            {problem}
          </p>
        )}
        <div className="actions">
          <button type="button" className="secondary" onClick={onClose}>
            ยกเลิก
          </button>
          <button type="submit" className="primary" disabled={busy}>
            เพิ่ม
          </button>
        </div>
      </form>
    </Dialog>
  )
}
