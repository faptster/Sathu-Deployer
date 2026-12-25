import { useState, type FormEvent } from 'react'
import { Dialog } from '../Dialog'
import { errorText } from '../notices'

interface Props {
  title: string
  initialName: string
  /** Returns what went wrong, if anything. */
  onSubmit(name: string): Promise<string | null>
  onClose(): void
}

export function NoteNameDialog({ title, initialName, onSubmit, onClose }: Props) {
  const [name, setName] = useState(initialName)
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault()
    setBusy(true)
    const failure = await onSubmit(name.trim()).catch(errorText)
    setBusy(false)
    if (failure === null) onClose()
    else setProblem(failure)
  }

  return (
    <Dialog title={title} onClose={onClose}>
      <form onSubmit={(event) => void submit(event)}>
        <label className="field">
          ชื่อ note
          <input
            autoFocus
            required
            value={name}
            onFocus={(event) => event.target.select()}
            onChange={(event) => setName(event.target.value)}
          />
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
            ตกลง
          </button>
        </div>
      </form>
    </Dialog>
  )
}
