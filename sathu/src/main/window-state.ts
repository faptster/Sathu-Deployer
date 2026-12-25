import { app, screen, type BrowserWindow, type Rectangle } from 'electron'
import { join } from 'node:path'
import { readJson, writeJson, type ReadResult } from './json-store'

export const MIN_WIDTH = 800
export const MIN_HEIGHT = 500

interface WindowState {
  width: number
  height: number
  x?: number
  y?: number
  maximized: boolean
}

const DEFAULT_STATE: WindowState = { width: 1200, height: 760, maximized: false }

const stateFile = (): string => join(app.getPath('userData'), 'window-state.json')

function parseState(data: unknown): WindowState {
  if (typeof data !== 'object' || data === null) throw new Error('window state must be an object')
  const { width, height, x, y, maximized } = data as Record<string, unknown>
  if (!Number.isInteger(width) || !Number.isInteger(height) || typeof maximized !== 'boolean') {
    throw new Error('invalid window size')
  }
  const state: WindowState = {
    width: Math.max(width as number, MIN_WIDTH),
    height: Math.max(height as number, MIN_HEIGHT),
    maximized
  }
  if (Number.isInteger(x) && Number.isInteger(y)) {
    state.x = x as number
    state.y = y as number
  }
  return state
}

/** True if enough of the title bar is on a connected display for the user to grab it. */
function isReachable({ x, y, width }: Rectangle): boolean {
  return screen.getAllDisplays().some(({ workArea: area }) => {
    const visibleWidth = Math.min(x + width, area.x + area.width) - Math.max(x, area.x)
    return visibleWidth >= 100 && y >= area.y - 10 && y <= area.y + area.height - 40
  })
}

export function loadWindowState(): ReadResult<WindowState> {
  const result = readJson(stateFile(), parseState, DEFAULT_STATE)
  const { x, y, width, height, maximized } = result.value
  if (x !== undefined && y !== undefined && !isReachable({ x, y, width, height })) {
    return { ...result, value: { width, height, maximized } }
  }
  return result
}

export function saveWindowState(win: BrowserWindow): void {
  // Normal bounds, so that un-maximizing after a restart returns to the previous size.
  writeJson(stateFile(), { ...win.getNormalBounds(), maximized: win.isMaximized() })
}

/**
 * Gives a new window exactly the saved bounds. With fractional display scaling Electron rounds
 * sizes up, so passing them to the constructor makes the window grow on every start.
 */
export function restoreBounds(win: BrowserWindow, state: WindowState): void {
  const initial = win.getBounds()
  const target = {
    x: state.x ?? initial.x,
    y: state.y ?? initial.y,
    width: state.width,
    height: state.height
  }
  win.setBounds(target)
  const actual = win.getBounds()
  win.setBounds({
    x: 2 * target.x - actual.x,
    y: 2 * target.y - actual.y,
    width: 2 * target.width - actual.width,
    height: 2 * target.height - actual.height
  })
}
