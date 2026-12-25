import { useState } from 'react'
import { Dialog } from '../Dialog'

interface Props {
  branch: string
  folder: string
  onCreate(name: string, isPrivate: boolean): void
  onConnect(url: string): void
  onClose(): void
}

/** GitHub only takes these characters. A name with none of them is left for the user to fill in. */
const suggestName = (folder: string): string => folder.replace(/[^\w.-]+/g, '-').replace(/^[-.]+|[-.]+$/g, '')

/** The first push of a repo that is not connected to GitHub yet. */
export function PublishDialog({ branch, folder, onCreate, onConnect, onClose }: Props) {
  const [isNew, setIsNew] = useState(true)
  const [name, setName] = useState(suggestName(folder))
  const [isPrivate, setIsPrivate] = useState(true)
  const [url, setUrl] = useState('')

  return (
    <Dialog title="push ขึ้น GitHub ครั้งแรก" onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          if (isNew) onCreate(name.trim(), isPrivate)
          else onConnect(url.trim())
        }}
      >
        <div>
          <label className="choice">
            <input type="radio" name="target" checked={isNew} onChange={() => setIsNew(true)} />
            สร้าง repo ใหม่ให้
          </label>
          <label className="choice">
            <input type="radio" name="target" checked={!isNew} onChange={() => setIsNew(false)} />
            มี repo อยู่แล้ว
          </label>
        </div>
        {isNew ? (
          <>
            <label className="field">
              ชื่อ repo บน GitHub
              <input
                autoFocus
                required
                value={name}
                placeholder="เช่น my-app"
                onChange={(event) => setName(event.target.value)}
              />
            </label>
            <fieldset className="field">
              <legend>ใครเห็นได้บ้าง</legend>
              <label className="choice">
                <input type="radio" name="access" checked={isPrivate} onChange={() => setIsPrivate(true)} />
                Private (เฉพาะคุณ)
              </label>
              <label className="choice">
                <input type="radio" name="access" checked={!isPrivate} onChange={() => setIsPrivate(false)} />
                Public (ทุกคนบนอินเทอร์เน็ต)
              </label>
            </fieldset>
            <p className="hint">
              ใช้ login GitHub ที่ Git Credential Manager จำไว้ ถ้ายังไม่มีจะขึ้นหน้าต่างให้ login แอปไม่เก็บ login นี้เอง
            </p>
          </>
        ) : (
          <label className="field">
            ที่อยู่ repo (ควรเป็น repo เปล่า)
            <input
              autoFocus
              required
              value={url}
              placeholder="https://github.com/ชื่อผู้ใช้/ชื่อ-repo.git"
              onChange={(event) => setUrl(event.target.value)}
            />
          </label>
        )}
        <p>
          แอปจะ push ทุก commit ของ branch <strong>{branch}</strong> และจำ repo นี้ไว้เป็น origin
        </p>
        <div className="actions">
          <button type="button" className="secondary" onClick={onClose}>
            ยกเลิก
          </button>
          <button type="submit" className="primary">
            {isNew ? 'สร้างและ Push' : 'Push'}
          </button>
        </div>
      </form>
    </Dialog>
  )
}
