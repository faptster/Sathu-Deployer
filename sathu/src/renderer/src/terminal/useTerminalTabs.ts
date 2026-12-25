import { useState } from 'react'
import type { OpenSession } from './TerminalView'

export interface TerminalTab {
  id: string
  title: string
  open: OpenSession
}

/** The open tabs of one page and which of them is showing. */
export function useTerminalTabs() {
  const [tabs, setTabs] = useState<TerminalTab[]>([])
  const [activeTabId, setActiveTabId] = useState<string | null>(null)

  return {
    tabs,
    activeTabId,
    select: setActiveTabId,
    add(title: string, open: OpenSession): void {
      const id = crypto.randomUUID()
      setTabs((current) => [...current, { id, title, open }])
      setActiveTabId(id)
    },
    close(id: string): void {
      const index = tabs.findIndex((tab) => tab.id === id)
      const remaining = tabs.filter((tab) => tab.id !== id)
      setTabs(remaining)
      if (id === activeTabId) setActiveTabId((remaining[index] ?? remaining.at(-1))?.id ?? null)
    },
    rename(id: string, title: string): void {
      setTabs((current) => current.map((tab) => (tab.id === id ? { ...tab, title } : tab)))
    }
  }
}

export type TerminalTabsState = ReturnType<typeof useTerminalTabs>
