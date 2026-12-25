import { closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, statSync } from 'node:fs'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { SaveResult } from '../shared/api'
import { writeText } from './json-store.ts'

const errorCode = (err: unknown): string | undefined => (err as NodeJS.ErrnoException).code

/**
 * A folder of `.md` files. Names passed in must already be safe file names.
 * Everything that changes a file is synchronous, so calls cannot overtake each other.
 */
export class Notes {
  readonly #folder: string
  readonly #onProblem: (message: string) => void
  /** When each file was last changed by the app or read by it. Anything newer came from another program. */
  readonly #known = new Map<string, number>()

  constructor(folder: string, onProblem: (message: string) => void) {
    this.#folder = folder
    this.#onProblem = onProblem
  }

  pathOf(name: string): string {
    return join(this.#folder, `${name}.md`)
  }

  ensureFolder(): string {
    mkdirSync(this.#folder, { recursive: true })
    return this.#folder
  }

  /** Names of the notes that have `query` in their name or text, sorted. */
  async list(query: string): Promise<string[]> {
    const entries = await readdir(this.ensureFolder(), { withFileTypes: true })
    const names = entries
      .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.md'))
      .map((entry) => entry.name.slice(0, -3))
      .sort((a, b) => a.localeCompare(b, 'th', { numeric: true }))

    const wanted = query.trim().toLowerCase()
    if (!wanted) return names
    const matches = await Promise.all(
      names.map(async (name) => {
        if (name.toLowerCase().includes(wanted)) return true
        try {
          return (await readFile(this.pathOf(name), 'utf8')).toLowerCase().includes(wanted)
        } catch (err) {
          this.#onProblem(`ค้นใน note "${name}" ไม่ได้: ${(err as Error).message}`)
          return false
        }
      })
    )
    return names.filter((_, index) => matches[index])
  }

  read(name: string): string {
    const file = this.pathOf(name)
    // Taken before reading, so a change in between counts as unknown instead of being missed.
    const changed = this.#changedAt(file)
    if (changed === undefined) throw new Error(`ไม่พบ note "${name}" อาจถูกลบหรือเปลี่ยนชื่อไปแล้ว`)
    const data = readFileSync(file)
    let text: string
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(data)
    } catch {
      // Showing it with replacement characters would destroy the original on the next save.
      throw new Error(`เปิด note "${name}" ไม่ได้ เพราะไฟล์ไม่ได้บันทึกแบบ UTF-8`)
    }
    this.#known.set(name, changed)
    return text
  }

  create(name: string): void {
    this.ensureFolder()
    try {
      closeSync(openSync(this.pathOf(name), 'wx'))
    } catch (err) {
      throw errorCode(err) === 'EEXIST' ? new Error(`มี note ชื่อ "${name}" อยู่แล้ว`) : err
    }
  }

  rename(name: string, newName: string): void {
    // Windows treats names that differ only in case as the same file, and would replace any other file silently.
    const sameFile = name.toLowerCase() === newName.toLowerCase()
    if (!sameFile && existsSync(this.pathOf(newName))) throw new Error(`มี note ชื่อ "${newName}" อยู่แล้ว`)
    renameSync(this.pathOf(name), this.pathOf(newName))
    const known = this.#known.get(name)
    this.#known.delete(name)
    if (known !== undefined) this.#known.set(newName, known)
  }

  save(name: string, text: string, overwrite: boolean): SaveResult {
    const file = this.pathOf(name)
    const changed = this.#changedAt(file)
    // A file that is gone cannot be overwritten, so writing it again only brings the text back.
    if (!overwrite && changed !== undefined && changed !== this.#known.get(name)) {
      return { ok: false, changedOutside: true, message: 'ไฟล์นี้ถูกแก้จากโปรแกรมอื่นหลังจากเปิดในแอป' }
    }
    writeText(file, text)
    this.#known.set(name, statSync(file).mtimeMs)
    return { ok: true }
  }

  #changedAt(file: string): number | undefined {
    return statSync(file, { throwIfNoEntry: false })?.mtimeMs
  }
}
