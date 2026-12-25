import { useState } from 'react'
import { extensionOf, ignoreLine, type IgnoreScope } from '../../../shared/ignore'
import { Dialog } from '../Dialog'

interface Choice {
  path: string
  scope: IgnoreScope
  label: string
}

function choicesFor(path: string): Choice[] {
  // Another repo inside this one is listed as a folder.
  const isFolder = path.endsWith('/')
  const parts = path.replace(/\/$/, '').split('/')
  const folders = parts.slice(0, isFolder ? undefined : -1).map((_, index) => parts.slice(0, index + 1).join('/'))
  const extension = isFolder ? null : extensionOf(path)
  return [
    ...(isFolder ? [] : [{ path, scope: 'file' as const, label: 'ไฟล์นี้' }]),
    ...folders.reverse().map((folder) => ({ path: folder, scope: 'folder' as const, label: `ทั้งโฟลเดอร์ ${folder}` })),
    ...(extension ? [{ path, scope: 'extension' as const, label: `ทุกไฟล์ ${extension}` }] : [])
  ]
}

interface Props {
  path: string
  onSubmit(path: string, scope: IgnoreScope): void
  onClose(): void
}

export function IgnoreDialog({ path, onSubmit, onClose }: Props) {
  const choices = choicesFor(path)
  const [chosen, setChosen] = useState(0)
  return (
    <Dialog title="เพิ่มใน .gitignore" onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          onSubmit(choices[chosen].path, choices[chosen].scope)
        }}
      >
        <p>git จะไม่แสดงและไม่ commit ไฟล์ที่ตรงกับที่เลือก ตัวไฟล์ในเครื่องยังอยู่เหมือนเดิม</p>
        {choices.map((choice, index) => (
          <label key={index} className="choice ignore-choice">
            <input
              type="radio"
              name="scope"
              autoFocus={index === 0}
              checked={index === chosen}
              onChange={() => setChosen(index)}
            />
            <span>
              {choice.label}
              <code>{ignoreLine(choice.path, choice.scope)}</code>
            </span>
          </label>
        ))}
        <div className="actions">
          <button type="button" className="secondary" onClick={onClose}>
            ยกเลิก
          </button>
          <button type="submit" className="primary">
            เพิ่ม
          </button>
        </div>
      </form>
    </Dialog>
  )
}
