import { useState, type FormEvent } from 'react'
import type { ServerInfo, ServerInput, SshAuth } from '../../../shared/api'
import { Dialog } from '../Dialog'
import { errorText } from '../notices'

interface Props {
  /** Null adds a new server. */
  server: ServerInfo | null
  canSavePassword: boolean
  onSaved(): void
  /** Something outside the form changed, such as the host key. */
  onChanged(): void
  onClose(): void
}

export function ServerForm({ server, canSavePassword, onSaved, onChanged, onClose }: Props) {
  const [name, setName] = useState(server?.name ?? '')
  const [host, setHost] = useState(server?.host ?? '')
  const [port, setPort] = useState(String(server?.port ?? 22))
  const [username, setUsername] = useState(server?.username ?? '')
  const [auth, setAuth] = useState<SshAuth>(server?.auth ?? 'password')
  const [keyPath, setKeyPath] = useState(server?.keyPath ?? '')
  const [savePassword, setSavePassword] = useState(canSavePassword && (server?.hasPassword ?? true))
  const [password, setPassword] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const secretName = auth === 'key' ? 'passphrase' : 'password'
  const hasSaved = server !== null && server.hasPassword && server.auth === auth

  const run = async (action: () => Promise<{ ok: true } | { ok: false; message: string }>, done: () => void) => {
    setBusy(true)
    setProblem(null)
    try {
      const result = await action()
      if (result.ok) done()
      else setProblem(result.message)
    } catch (err) {
      setProblem(errorText(err))
    }
    setBusy(false)
  }

  const submit = (event: FormEvent): void => {
    event.preventDefault()
    const input: ServerInput = {
      id: server?.id ?? null,
      name,
      host,
      port: Number(port),
      username,
      auth,
      keyPath,
      savePassword,
      password: savePassword ? password : ''
    }
    void run(() => window.sathu.saveServer(input), onSaved)
  }

  const chooseKeyFile = (): void =>
    void window.sathu.chooseKeyFile().then(
      (path) => path && setKeyPath(path),
      (err: unknown) => setProblem(errorText(err))
    )

  return (
    <Dialog title={server ? 'แก้ไข server' : 'เพิ่ม server'} onClose={onClose}>
      <form onSubmit={submit}>
        <label className="field">
          ชื่อ
          <input autoFocus value={name} placeholder="เช่น Production" onChange={(event) => setName(event.target.value)} />
        </label>
        <div className="field-row">
          <label className="field">
            Host
            <input required value={host} placeholder="10.0.0.5" onChange={(event) => setHost(event.target.value)} />
          </label>
          <label className="field field-port">
            Port
            <input
              required
              type="number"
              min={1}
              max={65535}
              value={port}
              onChange={(event) => setPort(event.target.value)}
            />
          </label>
        </div>
        <label className="field">
          Username
          <input required autoComplete="off" value={username} onChange={(event) => setUsername(event.target.value)} />
        </label>
        <fieldset className="field">
          <legend>วิธี login</legend>
          <label className="choice">
            <input type="radio" name="auth" checked={auth === 'password'} onChange={() => setAuth('password')} />
            Password
          </label>
          <label className="choice">
            <input type="radio" name="auth" checked={auth === 'key'} onChange={() => setAuth('key')} />
            Private key
          </label>
        </fieldset>
        {auth === 'key' && (
          <div className="field-row">
            <label className="field">
              ไฟล์ private key
              <input required value={keyPath} onChange={(event) => setKeyPath(event.target.value)} />
            </label>
            <button type="button" className="secondary" onClick={chooseKeyFile}>
              เลือกไฟล์
            </button>
          </div>
        )}
        <label className="choice">
          <input
            type="checkbox"
            checked={savePassword}
            disabled={!canSavePassword}
            onChange={(event) => setSavePassword(event.target.checked)}
          />
          บันทึก {secretName} (เข้ารหัสด้วยบัญชี Windows ของคุณ)
        </label>
        {savePassword ? (
          <label className="field">
            {auth === 'key' ? 'Passphrase (ถ้ามี)' : 'Password'}
            <input
              type="password"
              autoComplete="off"
              required={auth === 'password' && !hasSaved}
              value={password}
              placeholder={hasSaved ? 'บันทึกไว้แล้ว เว้นว่างถ้าไม่เปลี่ยน' : ''}
              onChange={(event) => setPassword(event.target.value)}
            />
          </label>
        ) : (
          <p className="hint">
            {canSavePassword
              ? `จะถาม ${secretName} ทุกครั้งที่เชื่อมต่อ`
              : `Windows เข้ารหัสไม่ได้ตอนนี้ จึงบันทึก ${secretName} ไม่ได้ และจะถามทุกครั้งแทน`}
          </p>
        )}
        {server?.hostFingerprint && (
          <div className="field">
            Host key ที่ยืนยันแล้ว
            <div className="field-row">
              <span className="fingerprint">{server.hostFingerprint}</span>
              <button
                type="button"
                className="secondary"
                disabled={busy}
                onClick={() => void run(() => window.sathu.forgetHostKey(server.id), onChanged)}
              >
                ลืม host key
              </button>
            </div>
          </div>
        )}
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
            บันทึก
          </button>
        </div>
      </form>
    </Dialog>
  )
}
