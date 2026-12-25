import { useState } from 'react'
import { TerminalView } from './TerminalView'
import type { TerminalTabsState } from './useTerminalTabs'

interface Props {
  state: TerminalTabsState
  /** False while the page is hidden. */
  pageActive: boolean
  canReconnect?: boolean
  /** Shows a button for a new tab. */
  onNew?(): void
}

/** Tab bar with one terminal per tab. All terminals stay mounted, so hidden ones keep running. */
export function TerminalTabs({ state, pageActive, canReconnect = false, onNew }: Props) {
  const { tabs, activeTabId } = state
  const [renamingId, setRenamingId] = useState<string | null>(null)

  const finishRename = (id: string, title: string | null): void => {
    setRenamingId(null)
    if (title?.trim()) state.rename(id, title.trim())
  }

  return (
    <div className="terminal-tabs">
      <div
        className="tab-bar"
        onMouseDown={(event) => {
          // Clicking a tab or its close button leaves the focus in the terminal.
          // While renaming, the click has to move it, because that is what saves the name.
          if (renamingId === null) event.preventDefault()
        }}
      >
        {tabs.map((tab) => (
          <div key={tab.id} className="tab" data-active={tab.id === activeTabId}>
            {tab.id === renamingId ? (
              <input
                className="tab-rename"
                aria-label="ชื่อแท็บ"
                defaultValue={tab.title}
                autoFocus
                onFocus={(event) => event.target.select()}
                onBlur={(event) => finishRename(tab.id, event.target.value)}
                onKeyDown={(event) => {
                  if (event.nativeEvent.isComposing) return
                  if (event.key === 'Enter') finishRename(tab.id, event.currentTarget.value)
                  if (event.key === 'Escape') finishRename(tab.id, null)
                }}
              />
            ) : (
              <button
                type="button"
                className="tab-title"
                title="ดับเบิลคลิกหรือกด F2 เพื่อเปลี่ยนชื่อ"
                aria-current={tab.id === activeTabId ? 'true' : undefined}
                onClick={() => state.select(tab.id)}
                onDoubleClick={() => setRenamingId(tab.id)}
                onKeyDown={(event) => {
                  if (event.key === 'F2') setRenamingId(tab.id)
                }}
              >
                {tab.title}
              </button>
            )}
            <button type="button" className="tab-close" aria-label={`ปิดแท็บ ${tab.title}`} onClick={() => state.close(tab.id)}>
              ×
            </button>
          </div>
        ))}
        {onNew && (
          <button type="button" className="tab-new" aria-label="เปิดแท็บใหม่" title="เปิดแท็บใหม่" onClick={onNew}>
            +
          </button>
        )}
      </div>
      <div className="tab-panels">
        {tabs.map((tab) => (
          <div key={tab.id} className="tab-panel" inert={tab.id !== activeTabId}>
            <TerminalView
              open={tab.open}
              active={pageActive && tab.id === activeTabId && renamingId === null}
              canReconnect={canReconnect}
            />
          </div>
        ))}
      </div>
    </div>
  )
}
