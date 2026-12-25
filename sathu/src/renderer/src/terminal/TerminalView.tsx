import { FitAddon } from '@xterm/addon-fit'
import { Terminal } from '@xterm/xterm'
import '@xterm/xterm/css/xterm.css'
import { useEffect, useRef } from 'react'
import type { OpenResult, TerminalSize } from '../../../shared/api'
import { reportError } from '../notices'

const THEME = {
  background: '#16181d',
  foreground: '#e4e6eb',
  cursor: '#f0b03f',
  cursorAccent: '#16181d',
  selectionBackground: '#4a4632'
}

export type OpenSession = (id: string, size: TerminalSize) => Promise<OpenResult>

/**
 * A terminal connected to one session, which lives exactly as long as this component.
 * `open` starts the session and is only used once, when the component mounts.
 */
export function TerminalView({ open, active }: { open: OpenSession; active: boolean }) {
  const containerRef = useRef<HTMLDivElement>(null)
  const termRef = useRef<Terminal | null>(null)

  useEffect(() => {
    const container = containerRef.current!
    const id = crypto.randomUUID()
    const api = window.sathu
    let ended = false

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

    const end = (message: string): void => {
      ended = true
      term.write(`\r\n\x1b[2m[${message}]\x1b[0m\r\n\x1b[?25l`)
    }

    const stopListening = api.listenSession(id, {
      onData: (data) => term.write(data, () => void api.ackSession(id, data.length).catch(reportError)),
      onExit: end
    })
    const opened = open(id, { cols: term.cols, rows: term.rows }).then(
      (result) => {
        if (!result.ok) end(result.message)
        else if (result.conptyBuild) {
          term.options.windowsPty = { backend: 'conpty', buildNumber: result.conptyBuild }
        }
      },
      (err: Error) => end(err.message)
    )

    // Requests wait for the session to exist. `then` keeps them in order.
    term.onData((data) => {
      if (!ended) void opened.then(() => api.writeSession(id, data)).catch(reportError)
    })
    term.onResize(({ cols, rows }) => {
      if (!ended) void opened.then(() => api.resizeSession(id, { cols, rows })).catch(reportError)
    })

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
      stopListening()
      void opened.then(() => api.closeSession(id)).catch(reportError)
      term.dispose()
      termRef.current = null
    }
  }, [])

  useEffect(() => {
    if (active) termRef.current?.focus()
  }, [active])

  return <div ref={containerRef} className="terminal" />
}
