import type { ChangedFile, ChangeKind } from '../../../shared/api'

const KIND_NAMES: Record<ChangeKind, string> = {
  M: 'แก้ไข',
  T: 'เปลี่ยนชนิดไฟล์',
  A: 'เพิ่ม',
  D: 'ลบ',
  R: 'เปลี่ยนชื่อ',
  C: 'คัดลอก',
  U: 'ติด conflict',
  '?': 'ไฟล์ใหม่'
}

/** More rows than this make the page slow, for example if node_modules is not ignored. */
const MAX_ROWS = 500

interface Props {
  title: string
  files: ChangedFile[]
  staged: boolean
  selectedPath: string | null
  busy?: boolean
  /** Shown on the buttons, such as "Stage". Without it, the files can only be looked at. */
  action?: string
  onSelect(file: ChangedFile): void
  onAction?(files: ChangedFile[]): void
  /** Offered for files that git does not track. */
  onIgnore?(file: ChangedFile): void
}

/** Conflicts have to be solved first, and git cannot take in the content of another repo. */
const canMove = (file: ChangedFile): boolean => file.unstaged !== 'U' && !file.path.endsWith('/')

export function FileList({ title, files, staged, selectedPath, busy, action, onSelect, onAction, onIgnore }: Props) {
  const movable = files.filter(canMove)
  return (
    <section className="file-group" aria-label={title}>
      <header>
        <h2>
          {title} ({files.length})
        </h2>
        {action && (
          <button type="button" disabled={busy || movable.length === 0} onClick={() => onAction?.(movable)}>
            {action} ทั้งหมด
          </button>
        )}
      </header>
      <ul>
        {files.slice(0, MAX_ROWS).map((file) => {
          const kind = (staged ? file.staged : file.unstaged)!
          const name = file.path.replace(/\/$/, '')
          const slash = name.lastIndexOf('/') + 1
          return (
            <li key={file.path} data-selected={file.path === selectedPath}>
              <button
                type="button"
                className="file"
                title={file.origPath ? `${file.origPath} → ${file.path}` : file.path}
                aria-current={file.path === selectedPath ? 'true' : undefined}
                onClick={() => onSelect(file)}
              >
                <span className="file-kind" data-kind={kind} title={KIND_NAMES[kind]}>
                  {kind === '?' ? 'N' : kind}
                </span>
                <span className="file-name">{file.path.slice(slash)}</span>
                <span className="file-folder">{file.path.slice(0, slash)}</span>
              </button>
              {onIgnore && file.unstaged === '?' && file.path !== '.gitignore' && (
                <button
                  type="button"
                  className="file-action"
                  aria-label={`Ignore ${file.path}`}
                  title="เพิ่มใน .gitignore"
                  disabled={busy}
                  onClick={() => onIgnore(file)}
                >
                  Ignore
                </button>
              )}
              {action && canMove(file) && (
                <button
                  type="button"
                  className="file-action"
                  aria-label={`${action} ${file.path}`}
                  disabled={busy}
                  onClick={() => onAction?.([file])}
                >
                  {action}
                </button>
              )}
            </li>
          )
        })}
      </ul>
      {files.length > MAX_ROWS && <p className="hint">และอีก {files.length - MAX_ROWS} ไฟล์ที่ไม่ได้แสดง</p>}
    </section>
  )
}
