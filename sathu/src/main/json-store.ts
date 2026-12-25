import { closeSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

export interface ReadResult<T> {
  value: T
  /** Set when the file existed but could not be used. Show this to the user. */
  problem?: string
  /** The file is still in place but unreadable. Writing now would destroy what is in it. */
  unreadable?: true
}

const errorCode = (err: unknown): string | undefined => (err as NodeJS.ErrnoException).code
const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err))

/**
 * Reads a JSON file. `parse` must throw if the data does not have the expected shape.
 * An unusable file is renamed, never deleted, so a later write cannot destroy its content.
 */
export function readJson<T>(file: string, parse: (data: unknown) => T, fallback: T): ReadResult<T> {
  let text: string
  try {
    text = readFileSync(file, 'utf8')
  } catch (err) {
    if (errorCode(err) === 'ENOENT') return { value: fallback }
    return { value: fallback, problem: `อ่านไฟล์ ${file} ไม่ได้: ${errorText(err)}`, unreadable: true }
  }

  try {
    return { value: parse(JSON.parse(text)) }
  } catch (err) {
    const backup = `${file}.broken-${Date.now()}`
    const problem = `ไฟล์ ${file} เสียหาย จึงใช้ค่าเริ่มต้นแทน (${errorText(err)})`
    try {
      renameSync(file, backup)
      return { value: fallback, problem: `${problem} ไฟล์เดิมเก็บไว้ที่ ${backup}` }
    } catch (renameErr) {
      return {
        value: fallback,
        problem: `${problem} และย้ายไฟล์เดิมไปเก็บไม่ได้: ${errorText(renameErr)}`,
        unreadable: true
      }
    }
  }
}

export function writeJson(file: string, value: unknown): void {
  writeText(file, `${JSON.stringify(value, null, 2)}\n`)
}

/** Writes to a temporary file, flushes it, then renames it over the target. Throws on failure. */
export function writeText(file: string, text: string): void {
  mkdirSync(dirname(file), { recursive: true })
  const temp = `${file}.${process.pid}.tmp`
  try {
    const fd = openSync(temp, 'w')
    try {
      writeFileSync(fd, text, 'utf8')
      fsyncSync(fd)
    } finally {
      closeSync(fd)
    }
    renameWithRetry(temp, file)
  } catch (err) {
    rmSync(temp, { force: true })
    throw err
  }
}

/** On Windows, antivirus or the search indexer can hold the target open for a moment. */
function renameWithRetry(from: string, to: string): void {
  for (let attempt = 1; ; attempt++) {
    try {
      renameSync(from, to)
      return
    } catch (err) {
      const transient = ['EPERM', 'EACCES', 'EBUSY'].includes(errorCode(err) ?? '')
      if (!transient || attempt === 5) throw err
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20 * attempt)
    }
  }
}
