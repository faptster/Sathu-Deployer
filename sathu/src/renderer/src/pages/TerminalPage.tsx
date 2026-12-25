import { useRef, useState } from 'react'
import type { Result } from '../../../shared/api'
import { reportError } from '../notices'
import { TerminalTabs } from '../terminal/TerminalTabs'
import type { TerminalTabsState } from '../terminal/useTerminalTabs'

export function TerminalPage({ active, state }: { active: boolean; state: TerminalTabsState }) {
  const [bashProblem, setBashProblem] = useState<string | null>(null)
  const tabCount = useRef(0)

  const openTab = (bash: Result | null): void => {
    if (!bash) return
    setBashProblem(bash.ok ? null : bash.message)
    if (!bash.ok) return
    tabCount.current += 1
    state.add(tabCount.current === 1 ? 'Git Bash' : `Git Bash ${tabCount.current}`, window.sathu.openBash)
  }
  const newTab = (): void => void window.sathu.prepareBash().then(openTab).catch(reportError)
  const chooseBash = (): void => void window.sathu.chooseBash().then(openTab).catch(reportError)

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
      {state.tabs.length === 0 ? (
        <div className="placeholder">
          <h1>Terminal</h1>
          <p>ยังไม่มี terminal เปิดอยู่</p>
          <button type="button" className="primary" onClick={newTab}>
            เปิด Git Bash
          </button>
        </div>
      ) : (
        <TerminalTabs state={state} pageActive={active} onNew={newTab} />
      )}
    </div>
  )
}
