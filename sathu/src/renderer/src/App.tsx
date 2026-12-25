import { useEffect, useState, type ReactNode } from 'react'
import { listenNotices, reportError, showNotice } from './notices'
import { NotesPage } from './pages/NotesPage'
import { Placeholder } from './pages/Placeholder'
import { SshPage } from './pages/SshPage'
import { TerminalPage } from './pages/TerminalPage'

interface Page {
  id: string
  label: string
  icon: ReactNode
  /** `show` switches to this page. */
  render: (active: boolean, show: () => void) => ReactNode
}

const PAGES: Page[] = [
  {
    id: 'git',
    label: 'Git',
    icon: <path d="M6 4v12M6 16a2 2 0 1 0 0 4 2 2 0 0 0 0-4ZM18 4a2 2 0 1 0 0 4 2 2 0 0 0 0-4ZM18 8c0 5-6 4-12 8" />,
    render: () => <Placeholder title="Git" phase={5} />
  },
  {
    id: 'notes',
    label: 'Notes',
    icon: <path d="M6 3h8l4 4v14H6ZM14 3v4h4M9 12h6M9 16h6" />,
    render: (_active, show) => <NotesPage onShow={show} />
  },
  {
    id: 'terminal',
    label: 'Terminal',
    icon: <path d="M3 5h18v14H3ZM7 9l3 3-3 3M12 15h5" />,
    render: (active) => <TerminalPage active={active} />
  },
  {
    id: 'ssh',
    label: 'SSH',
    icon: <path d="M4 4h16v6H4ZM4 14h16v6H4ZM8 7h.01M8 17h.01" />,
    render: (active) => <SshPage active={active} />
  },
  {
    id: 'vpn',
    label: 'VPN',
    icon: <path d="M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6ZM9 12l2 2 4-4" />,
    render: () => <Placeholder title="VPN" phase={6} />
  }
]

export function App() {
  const [activeId, setActiveId] = useState(PAGES[0].id)
  const [notices, setNotices] = useState<string[]>([])

  useEffect(() => {
    // The same problem can repeat with every key press, so show each message once.
    const stop = listenNotices((message) =>
      setNotices((current) => (current.includes(message) ? current : [...current, message]))
    )
    const take = (): void => void window.sathu.takeNotices().then((messages) => messages.forEach(showNotice), reportError)
    const stopMain = window.sathu.onNoticesAdded(take)
    take()
    return () => {
      stop()
      stopMain()
    }
  }, [])

  return (
    <div className="app">
      {/* Clicking the menu item of the page you are on must not take the focus out of its terminal. */}
      <nav className="sidebar" aria-label="เมนูหลัก" onMouseDown={(event) => event.preventDefault()}>
        <div className="brand">Sathu</div>
        {PAGES.map((page) => (
          <button
            key={page.id}
            type="button"
            className="nav-item"
            aria-current={page.id === activeId ? 'page' : undefined}
            onClick={() => setActiveId(page.id)}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              {page.icon}
            </svg>
            {page.label}
          </button>
        ))}
      </nav>
      <main className="main">
        {notices.map((message, index) => (
          <div key={index} className="notice" role="alert">
            <span>{message}</span>
            <button type="button" onClick={() => setNotices((current) => current.filter((_, i) => i !== index))}>
              ปิด
            </button>
          </div>
        ))}
        {/* Every page stays mounted and keeps its size, so open terminals survive switching pages. */}
        <div className="pages">
          {PAGES.map((page) => (
            <section key={page.id} className="page" aria-label={page.label} inert={page.id !== activeId}>
              {page.render(page.id === activeId, () => setActiveId(page.id))}
            </section>
          ))}
        </div>
      </main>
    </div>
  )
}
