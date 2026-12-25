import { useEffect, useState } from 'react'
import type { ServerInfo, ServerList } from '../../../shared/api'
import { Dialog } from '../Dialog'
import { reportError } from '../notices'
import { TerminalTabs } from '../terminal/TerminalTabs'
import { useTerminalTabs } from '../terminal/useTerminalTabs'
import { ServerForm } from './ServerForm'

type OpenDialog = { kind: 'add' } | { kind: 'edit' | 'delete'; id: string }

export function SshPage({ active }: { active: boolean }) {
  const state = useTerminalTabs()
  const [list, setList] = useState<ServerList | null>(null)
  const [dialog, setDialog] = useState<OpenDialog | null>(null)

  const reload = (): void => void window.sathu.listServers().then(setList, reportError)
  useEffect(reload, [])

  const closeDialog = (): void => setDialog(null)
  const openEdit = (id: string): void => {
    // Connecting may have saved a host key since the list was loaded.
    reload()
    setDialog({ kind: 'edit', id })
  }
  const connect = (server: ServerInfo): void =>
    state.add(server.name, (id, size) => window.sathu.openSsh(id, server.id, size))
  const remove = (id: string): void => {
    closeDialog()
    window.sathu
      .deleteServer(id)
      .then((result) => (result.ok ? reload() : reportError(result.message)))
      .catch(reportError)
  }

  const servers = list?.servers ?? []
  const selected = dialog && dialog.kind !== 'add' ? servers.find((server) => server.id === dialog.id) : undefined

  return (
    <div className="ssh-page">
      <aside className="server-list" aria-label="รายการ server">
        <div className="server-list-header">
          <h1>Servers</h1>
          <button type="button" className="secondary" disabled={!list} onClick={() => setDialog({ kind: 'add' })}>
            เพิ่ม
          </button>
        </div>
        {list && servers.length === 0 && <p className="hint">ยังไม่มี server กด "เพิ่ม" เพื่อเริ่ม</p>}
        <ul>
          {servers.map((server) => (
            <li key={server.id}>
              <button type="button" className="server" title="กดเพื่อเชื่อมต่อ" onClick={() => connect(server)}>
                <strong>{server.name}</strong>
                <span>
                  {server.username}@{server.host}
                  {server.port !== 22 && `:${server.port}`}
                </span>
              </button>
              <div className="server-actions">
                <button type="button" aria-label={`แก้ไข ${server.name}`} onClick={() => openEdit(server.id)}>
                  แก้ไข
                </button>
                <button
                  type="button"
                  aria-label={`ลบ ${server.name}`}
                  onClick={() => setDialog({ kind: 'delete', id: server.id })}
                >
                  ลบ
                </button>
              </div>
            </li>
          ))}
        </ul>
      </aside>
      <div className="ssh-terminals">
        {state.tabs.length === 0 ? (
          <div className="placeholder">
            <h1>SSH</h1>
            <p>กดชื่อ server ทางซ้ายเพื่อเชื่อมต่อ</p>
          </div>
        ) : (
          <TerminalTabs state={state} pageActive={active && !dialog} canReconnect />
        )}
      </div>

      {list && (dialog?.kind === 'add' || (dialog?.kind === 'edit' && selected)) && (
        <ServerForm
          server={selected ?? null}
          canSavePassword={list.canSavePassword}
          onSaved={() => {
            closeDialog()
            reload()
          }}
          onChanged={reload}
          onClose={closeDialog}
        />
      )}
      {dialog?.kind === 'delete' && selected && (
        <Dialog title={`ลบ ${selected.name}?`} onClose={closeDialog}>
          <p>ลบข้อมูลและ password ที่บันทึกไว้ของ server นี้ แท็บที่เปิดอยู่จะยังใช้ได้ต่อ</p>
          <div className="actions">
            <button type="button" className="secondary" autoFocus onClick={closeDialog}>
              ยกเลิก
            </button>
            <button type="button" className="danger" onClick={() => remove(selected.id)}>
              ลบ
            </button>
          </div>
        </Dialog>
      )}
    </div>
  )
}
