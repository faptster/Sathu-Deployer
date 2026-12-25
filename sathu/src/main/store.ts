import { app } from 'electron'
import { join } from 'node:path'
import { readJson, writeJson } from './json-store'
import { addNotice } from './notices'

/** A JSON file in the app's data folder, read again on every use. */
export class Store<T> {
  readonly #name: string
  readonly #parse: (data: unknown) => T
  readonly #fallback: T

  constructor(name: string, parse: (data: unknown) => T, fallback: T) {
    this.#name = name
    this.#parse = parse
    this.#fallback = fallback
  }

  get #file(): string {
    return join(app.getPath('userData'), this.#name)
  }

  /** Throws if the file cannot be read, so that a read-change-write cannot wipe it. */
  read(): T {
    const { value, problem, unreadable } = readJson(this.#file, this.#parse, this.#fallback)
    if (unreadable) throw new Error(problem)
    if (problem) addNotice(problem)
    return value
  }

  write(value: T): void {
    writeJson(this.#file, value)
  }
}
