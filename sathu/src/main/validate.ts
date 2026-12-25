import type { TerminalSize } from '../shared/api'

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/

export function parseSessionId(value: unknown): string {
  if (typeof value !== 'string' || !UUID.test(value)) throw new Error('invalid session id')
  return value
}

export function parseString(value: unknown): string {
  if (typeof value !== 'string') throw new Error('expected a string')
  return value
}

export function parseInteger(value: unknown, min: number, max: number): number {
  if (!Number.isInteger(value) || (value as number) < min || (value as number) > max) {
    throw new Error(`expected an integer from ${min} to ${max}`)
  }
  return value as number
}

export function parseSize(value: unknown): TerminalSize {
  if (typeof value !== 'object' || value === null) throw new Error('invalid terminal size')
  const { cols, rows } = value as Record<string, unknown>
  return { cols: parseInteger(cols, 1, 2000), rows: parseInteger(rows, 1, 2000) }
}
