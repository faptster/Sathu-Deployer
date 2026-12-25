import { useCallback, useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from 'react'
import { Dialog } from '../Dialog'
import { errorText, reportError, showNotice } from '../notices'
import { NoteBuffer, type OpenNote } from '../notes/note-buffer'
import { NoteNameDialog } from '../notes/NoteNameDialog'
import { Preview } from '../notes/Preview'

type View = 'edit' | 'preview' | 'split'
type OpenDialog = { kind: 'create' | 'rename' | 'delete' } | { kind: 'close'; problem: string }

const VIEWS: { id: View; label: string }[] = [
  { id: 'edit', label: 'แก้ไข' },
  { id: 'preview', label: 'Preview' },
  { id: 'split', label: 'คู่กัน' }
]

const STATUS: Record<OpenNote['status'], string> = {
  saved: 'บันทึกแล้ว',
  unsaved: 'กำลังบันทึก…',
  failed: 'ยังไม่ได้บันทึก',
  conflict: 'ยังไม่ได้บันทึก'
}

export function NotesPage({ onShow }: { onShow(): void }) {
  const [buffer] = useState(() => new NoteBuffer(window.sathu, errorText))
  const note = useSyncExternalStore(buffer.subscribe, buffer.getNote)
  const [names, setNames] = useState<string[] | null>(null)
  const [query, setQuery] = useState('')
  const [view, setView] = useState<View>('split')
  const [dialog, setDialog] = useState<OpenDialog | null>(null)
  const [deleting, setDeleting] = useState(false)
  const closingAnyway = useRef(false)
  const lastList = useRef(0)

  const reload = useCallback(async (): Promise<void> => {
    const turn = ++lastList.current
    // The search reads the files, so what was just typed has to be in them.
    if (query.trim()) await buffer.save()
    const found = await window.sathu.listNotes(query)
    if (turn === lastList.current) setNames(found)
  }, [buffer, query])

  useEffect(() => {
    reload().catch(reportError)
    // Files may have changed while the user was in another program, such as the notes folder.
    const onFocus = (): void => {
      buffer.refresh().catch(reportError)
      reload().catch(reportError)
    }
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [buffer, reload])

  const showPage = useEffectEvent(onShow)
  useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent): void => {
      if (closingAnyway.current) return
      const problem = buffer.saveNow()
      if (problem === null) return
      event.preventDefault()
      // A dialog on a hidden page is hidden too.
      showPage()
      setDialog({ kind: 'close', problem })
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [buffer])

  const closeDialog = (): void => setDialog(null)

  const create = async (name: string): Promise<string | null> => {
    const result = await window.sathu.createNote(name)
    if (!result.ok) return result.message
    setQuery('')
    await Promise.all([buffer.open(name), reload()])
    return null
  }
  const rename = async (name: string): Promise<string | null> => {
    const problem = await buffer.rename(name)
    if (problem === null) await reload()
    return problem
  }
  const remove = async (): Promise<void> => {
    setDeleting(true)
    try {
      const problem = await buffer.remove()
      if (problem !== null) showNotice(`ลบ note ไม่ได้: ${problem}`)
      await reload()
    } catch (err) {
      reportError(err)
    }
    setDeleting(false)
    closeDialog()
  }
  const openFolder = (): void =>
    void window.sathu
      .openNotesFolder()
      .then((result) => result.ok || showNotice(`เปิดโฟลเดอร์ไม่ได้: ${result.message}`))
      .catch(reportError)

  return (
    <div className="notes-page">
      <aside className="server-list" aria-label="รายการ note">
        <div className="server-list-header">
          <h1>Notes</h1>
          <button type="button" className="secondary" onClick={() => setDialog({ kind: 'create' })}>
            สร้าง
          </button>
        </div>
        <div className="field">
          <input
            type="search"
            aria-label="ค้นหา note"
            placeholder="ค้นหาชื่อหรือเนื้อหา"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        {names?.length === 0 && (
          <p className="hint">{query.trim() ? 'ไม่พบ note ที่ค้นหา' : 'ยังไม่มี note กด "สร้าง" เพื่อเริ่ม'}</p>
        )}
        <ul className="note-list">
          {names?.map((name) => (
            <li key={name}>
              <button
                type="button"
                title={name}
                aria-current={name === note?.name ? 'true' : undefined}
                onClick={() => void buffer.open(name).catch(reportError)}
              >
                {name}
              </button>
            </li>
          ))}
        </ul>
        <button type="button" className="secondary" onClick={openFolder}>
          เปิดโฟลเดอร์ที่เก็บ
        </button>
      </aside>

      <div className="note">
        <p className="note-warning">อย่าใส่ password ใน note เพราะไฟล์ไม่ได้เข้ารหัส</p>
        {!note ? (
          <div className="placeholder">
            <h1>Notes</h1>
            <p>เลือก note ทางซ้าย หรือสร้างใหม่</p>
          </div>
        ) : (
          <>
            <header className="note-header">
              <h2 title={note.name}>{note.name}</h2>
              <span className="note-status" role="status">
                {STATUS[note.status]}
              </span>
              <div className="views" role="group" aria-label="มุมมอง">
                {VIEWS.map(({ id, label }) => (
                  <button key={id} type="button" aria-pressed={view === id} onClick={() => setView(id)}>
                    {label}
                  </button>
                ))}
              </div>
              <button type="button" className="secondary" onClick={() => setDialog({ kind: 'rename' })}>
                เปลี่ยนชื่อ
              </button>
              <button type="button" className="secondary" onClick={() => setDialog({ kind: 'delete' })}>
                ลบ
              </button>
            </header>
            {note.problem && (
              <div className="note-problem" role="alert">
                <span>{note.status === 'conflict' ? note.problem : `บันทึกไม่ได้: ${note.problem}`}</span>
                {note.status === 'conflict' ? (
                  <>
                    <button type="button" className="secondary" onClick={() => void buffer.discard().catch(reportError)}>
                      ใช้เนื้อหาในไฟล์
                    </button>
                    <button type="button" className="secondary" onClick={() => void buffer.overwrite()}>
                      ใช้เนื้อหาในแอป
                    </button>
                  </>
                ) : (
                  <button type="button" className="secondary" onClick={() => void buffer.save()}>
                    ลองอีกครั้ง
                  </button>
                )}
              </div>
            )}
            <div className="note-body">
              {view !== 'preview' && (
                <textarea
                  key={note.key}
                  className="editor"
                  aria-label="เนื้อหา note"
                  spellCheck={false}
                  value={note.text}
                  onChange={(event) => buffer.edit(event.target.value)}
                />
              )}
              {view !== 'edit' && <Preview key={`preview-${note.key}`} text={note.text} onEdit={(text) => buffer.edit(text)} />}
            </div>
          </>
        )}
      </div>

      {dialog?.kind === 'create' && (
        <NoteNameDialog title="สร้าง note" initialName="" onSubmit={create} onClose={closeDialog} />
      )}
      {dialog?.kind === 'rename' && note && (
        <NoteNameDialog title="เปลี่ยนชื่อ note" initialName={note.name} onSubmit={rename} onClose={closeDialog} />
      )}
      {dialog?.kind === 'delete' && note && (
        <Dialog title={`ลบ ${note.name}?`} onClose={closeDialog}>
          <p>ไฟล์จะไปอยู่ใน Recycle Bin กู้คืนได้จากที่นั่น</p>
          <div className="actions">
            <button type="button" className="secondary" autoFocus onClick={closeDialog}>
              ยกเลิก
            </button>
            <button type="button" className="danger" disabled={deleting} onClick={() => void remove()}>
              ลบ
            </button>
          </div>
        </Dialog>
      )}
      {dialog?.kind === 'close' && (
        <Dialog title="note ยังไม่ได้บันทึก" onClose={closeDialog}>
          <p>{dialog.problem}</p>
          <p>ถ้าปิดแอปตอนนี้ ข้อความที่แก้ล่าสุดใน "{note?.name}" จะหาย</p>
          <div className="actions">
            <button
              type="button"
              className="danger"
              onClick={() => {
                closingAnyway.current = true
                window.close()
              }}
            >
              ปิดโดยไม่บันทึก
            </button>
            <button type="button" className="primary" autoFocus onClick={closeDialog}>
              กลับไปที่ note
            </button>
          </div>
        </Dialog>
      )}
    </div>
  )
}
