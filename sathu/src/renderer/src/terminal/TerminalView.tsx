import { FitAddon } from '@xterm/addon-fit'
import { Terminal } from '@xterm/xterm'
import '@xterm/xterm/css/xterm.css'
import { useEffect, useRef, useState } from 'react'
import type { OpenResult, Prompt, TerminalSize } from '../../../shared/api'
import { errorText, reportError } from '../notices'
import { SessionPrompt } from './SessionPrompt'

const THEME = {
  background: '#16181d',
  foreground: '#e4e6eb',
  cursor: '#f0b03f',
  cursorAccent: '#16181d',
  selectionBackground: '#4a4632'
}

/** Undoes what a program such as vim or htop had switched on when its connection was cut. */
const RESET_MODES = '\x1b[!p\x1b[?1000l\x1b[?1002l\x1b[?1003l\x1b[?1006l\x1b[?1004l\x1b[?2004l\x1b[0m'
const LEAVE_ALTERNATE_SCREEN = '\x1b[?1049l'
const HIDE_CURSOR = '\x1b[?25l'
const SHOW_CURSOR = '\x1b[?25h'

export type OpenSession = (id: string, size: TerminalSize) => Promise<OpenResult>

interface Session {
  write(data: string): void
  resize(size: TerminalSize): void
  close(): void
}

interface Props {
  /** Starts a session. Only the value from the first render is used. */
  open: OpenSession
  active: boolean
  /** Offers to start a new session in the same terminal when this one ends. */
  canReconnect: boolean
}

/** A terminal connected to a session, which ends when this component goes away. */
export function TerminalView({ open, active, canReconnect }: Props) {
  const containerRef = useRef<HTMLDivElement>(null)
  const termRef = useRef<Terminal | null>(null)
  const connectRef = useRef<() => void>(() => {})
  const [ended, setEnded] = useState(false)
  const [prompt, setPrompt] = useState<Prompt | null>(null)

  useEffect(() => {
    const container = containerRef.current!
    const api = window.sathu

    const term = new Terminal({
      theme: THEME,
      fontFamily: "'Cascadia Mono', Consolas, 'Leelawadee UI', monospace",
      fontSize: 14,
      scrollback: 10_000,
      // The default asks to open links in a new window, which this app blocks.
      linkHandler: { activate: () => {} }
    })
    termRef.current = term
    const fit = new FitAddon()
    term.loadAddon(fit)
    term.open(container)
    fit.fit()

    // `code` and not `key`: with the Thai keyboard layout, `key` for Ctrl+C is "แ".
    // Returning false leaves the key to the browser, whose copy and paste events xterm handles.
    term.attachCustomKeyEventHandler((event) => {
      if (!event.ctrlKey || event.shiftKey || event.altKey || event.metaKey) return true
      if (event.code === 'KeyV') return false
      return !(event.code === 'KeyC' && term.hasSelection())
    })
    // Runs after xterm's own copy handler. The next Ctrl+C is then an interrupt again.
    const onCopy = (): void => term.clearSelection()
    container.addEventListener('copy', onCopy)

    const startSession = (): Session => {
      const id = crypto.randomUUID()
      let live = true

      const end = (message: string): void => {
        live = false
        setPrompt(null)
        setEnded(true)
        // Wait for the output before this to be processed, to know which screen is showing.
        term.write('', () => {
          const leave = term.buffer.active.type === 'alternate' ? LEAVE_ALTERNATE_SCREEN : ''
          term.write(`${leave}${RESET_MODES}\r\n\x1b[2m[${message}]\x1b[0m\r\n${HIDE_CURSOR}`)
        })
      }

      const stopListening = api.listenSession(id, {
        onData: (data) => term.write(data, () => void api.ackSession(id, data.length).catch(reportError)),
        onExit: end,
        onPrompt: setPrompt
      })
      const opened = open(id, { cols: term.cols, rows: term.rows }).then(
        (result) => {
          if (!result.ok) end(result.message)
          else if (result.conptyBuild) {
            term.options.windowsPty = { backend: 'conpty', buildNumber: result.conptyBuild }
          }
        },
        (err: unknown) => end(errorText(err))
      )

      // Requests wait for the session to exist. `then` keeps them in order.
      return {
        write: (data) => {
          if (live) void opened.then(() => api.writeSession(id, data)).catch(reportError)
        },
        resize: (size) => {
          if (live) void opened.then(() => api.resizeSession(id, size)).catch(reportError)
        },
        close: () => {
          stopListening()
          void opened.then(() => api.closeSession(id)).catch(reportError)
        }
      }
    }

    let session = startSession()
    connectRef.current = () => {
      session.close()
      setEnded(false)
      term.write(SHOW_CURSOR)
      session = startSession()
    }
    term.onData((data) => session.write(data))
    term.onResize(({ cols, rows }) => session.resize({ cols, rows }))

    let timer: number | undefined
    const observer = new ResizeObserver(() => {
      clearTimeout(timer)
      timer = window.setTimeout(() => fit.fit(), 50)
    })
    observer.observe(container)

    return () => {
      clearTimeout(timer)
      observer.disconnect()
      container.removeEventListener('copy', onCopy)
      session.close()
      term.dispose()
      termRef.current = null
    }
  }, [])

  const showReconnect = ended && canReconnect
  const focusTerminal = active && !prompt && !showReconnect
  useEffect(() => {
    if (focusTerminal) termRef.current?.focus()
  }, [focusTerminal])

  return (
    <div className="terminal-view">
      <div ref={containerRef} className="terminal" />
      {showReconnect && (
        <div className="reconnect">
          <span>ไม่ได้เชื่อมต่ออยู่</span>
          <button type="button" className="primary" onClick={() => connectRef.current()}>
            ต่อใหม่
          </button>
        </div>
      )}
      {prompt && (
        <SessionPrompt
          key={prompt.id}
          prompt={prompt}
          onAnswer={(answers) => {
            setPrompt(null)
            window.sathu.answerPrompt(prompt.id, answers).catch(reportError)
          }}
        />
      )}
    </div>
  )
}
