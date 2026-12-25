import { useRef, useState } from 'react'
import type { Result } from '../../../shared/api'
import { reportError } from '../notices'
import { TerminalTabs, type TerminalTab } from '../terminal/TerminalTabs'

export function TerminalPage({ active }: { active: boolean }) {
  const [tabs, setTabs] = useState<TerminalTab[]>([])
  const [activeTabId, setActiveTabId] = useState<string | null>(null)
  const [bashProblem, setBashProblem] = useState<string | null>(null)
  const tabCount = useRef(0)

  const openTab = (bash: Result | null): void => {
    if (!bash) return
    setBashProblem(bash.ok ? null : bash.message)
    if (!bash.ok) return
    tabCount.current += 1
    const id = crypto.randomUUID()
    const title = tabCount.current === 1 ? 'Git Bash' : `Git Bash ${tabCount.current}`
    setTabs((current) => [...current, { id, title, open: window.sathu.openBash }])
    setActiveTabId(id)
  }
  const newTab = (): void => void window.sathu.prepareBash().then(openTab).catch(reportError)
  const chooseBash = (): void => void window.sathu.chooseBash().then(openTab).catch(reportError)

  const closeTab = (id: string): void => {
    const index = tabs.findIndex((tab) => tab.id === id)
    const remaining = tabs.filter((tab) => tab.id !== id)
    setTabs(remaining)
    if (id === activeTabId) setActiveTabId((remaining[index] ?? remaining.at(-1))?.id ?? null)
  }

  return (
    <div className="terminal-page">
      {bashProblem && (
        <div className="notice" role="alert">
          <span>{bashProblem}</span>
          <button type="button" onClick={chooseBash}>
            เลือก bash.exe
          </button>
        </div>
      )}
      {tabs.length === 0 ? (
        <div className="placeholder">
          <h1>Terminal</h1>
          <p>ยังไม่มี terminal เปิดอยู่</p>
          <button type="button" className="primary" onClick={newTab}>
            เปิด Git Bash
          </button>
        </div>
      ) : (
        <TerminalTabs
          tabs={tabs}
          activeTabId={activeTabId}
          pageActive={active}
          onSelect={setActiveTabId}
          onClose={closeTab}
          onRename={(id, title) =>
            setTabs((current) => current.map((tab) => (tab.id === id ? { ...tab, title } : tab)))
          }
          onNew={newTab}
        />
      )}
    </div>
  )
}
