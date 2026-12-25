import { useState, type FormEvent } from 'react'
import type { RepoStatus, Result } from '../../../shared/api'
import { Dialog } from '../Dialog'
import { errorText } from '../notices'

interface Props {
  status: RepoStatus
  busy: boolean
  onSwitch(branch: string, fromOrigin: boolean): void
  onCreate(branch: string): Promise<Result>
}

export function BranchPicker({ status, busy, onSwitch, onCreate }: Props) {
  const { branch, branches, remoteBranches } = status
  const [creating, setCreating] = useState(false)
  // Before the first commit, the current branch does not exist yet.
  const local = branch !== null && !branches.includes(branch) ? [branch, ...branches] : branches

  return (
    <>
      <select
        className="branch-select"
        aria-label="branch"
        title="เลือก branch"
        disabled={busy}
        value={branch === null ? '' : `local:${branch}`}
        onChange={(event) => {
          const [from, ...name] = event.target.value.split(':')
          onSwitch(name.join(':'), from === 'origin')
        }}
      >
        {branch === null && (
          <option value="" disabled>
            ไม่ได้อยู่บน branch
          </option>
        )}
        <optgroup label="ในเครื่อง">
          {local.map((name) => (
            <option key={name} value={`local:${name}`}>
              {name}
            </option>
          ))}
        </optgroup>
        {remoteBranches.length > 0 && (
          <optgroup label="มีบน origin เท่านั้น">
            {remoteBranches.map((name) => (
              <option key={name} value={`origin:${name}`}>
                {name}
              </option>
            ))}
          </optgroup>
        )}
      </select>
      <button type="button" className="secondary" disabled={busy} onClick={() => setCreating(true)}>
        สร้าง branch
      </button>
      {creating && <CreateBranch from={branch} onCreate={onCreate} onClose={() => setCreating(false)} />}
    </>
  )
}

function CreateBranch({ from, onCreate, onClose }: { from: string | null; onCreate: Props['onCreate']; onClose(): void }) {
  const [name, setName] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault()
    setBusy(true)
    const result = await onCreate(name.trim()).catch((err: unknown) => ({ ok: false as const, message: errorText(err) }))
    setBusy(false)
    if (result.ok) onClose()
    else setProblem(result.message)
  }

  return (
    <Dialog title="สร้าง branch ใหม่" onClose={onClose}>
      <form onSubmit={(event) => void submit(event)}>
        <p>เริ่มจาก {from ?? 'commit ปัจจุบัน'} แล้วสลับไปทันที ไฟล์ที่แก้ค้างอยู่จะตามไปด้วย</p>
        <label className="field">
          ชื่อ branch
          <input autoFocus required value={name} placeholder="เช่น fix/login" onChange={(event) => setName(event.target.value)} />
        </label>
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
            สร้าง
          </button>
        </div>
      </form>
    </Dialog>
  )
}
