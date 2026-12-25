import type { SathuApi, SaveResult } from '../../../shared/api'

const AUTOSAVE_MS = 500

export interface OpenNote {
  /** Changes when other text is loaded, but not when the note is renamed. */
  key: number
  name: string
  text: string
  /** `conflict`: another program changed the file. Autosave stops until the user picks a version. */
  status: 'saved' | 'unsaved' | 'failed' | 'conflict'
  problem?: string
}

type NotesApi = Pick<SathuApi, 'readNote' | 'renameNote' | 'deleteNote' | 'saveNote' | 'saveNoteNow'>

/** The one note that is open in the editor, and the only code that saves it. */
export class NoteBuffer {
  readonly #api: NotesApi
  readonly #errorText: (err: unknown) => string
  readonly #listeners = new Set<() => void>()
  #note: OpenNote | null = null
  #sending: Promise<boolean> | null = null
  #timer: ReturnType<typeof setTimeout> | undefined
  #key = 0
  #lastOpen = 0

  constructor(api: NotesApi, errorText: (err: unknown) => string) {
    this.#api = api
    this.#errorText = errorText
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener)
    return () => void this.#listeners.delete(listener)
  }

  readonly getNote = (): OpenNote | null => this.#note

  edit(text: string): void {
    if (!this.#note) return
    const conflict = this.#note.status === 'conflict'
    this.#set({ ...this.#note, text, status: conflict ? 'conflict' : 'unsaved' })
    if (conflict) return
    clearTimeout(this.#timer)
    this.#timer = setTimeout(() => void this.save(), AUTOSAVE_MS)
  }

  /** Opens a note once the current one is saved. Does nothing if that fails, so no text is lost. */
  async open(name: string): Promise<void> {
    const turn = ++this.#lastOpen
    if (name === this.#note?.name) return
    if (!(await this.save())) return
    const text = await this.#read(name)
    // The user may have typed while the other note was being read.
    if (!(await this.save()) || turn !== this.#lastOpen) return
    this.#load(name, text)
  }

  /** Resolves to true if everything typed so far is on disk. */
  async save(): Promise<boolean> {
    while (this.#sending || (this.#note && this.#note.status !== 'saved')) {
      if (this.#note?.status === 'conflict') return false
      if (!(await (this.#sending ?? this.#send(false)))) return false
    }
    return true
  }

  /** Like `save`, but blocks. For when the window is closing. Returns what went wrong, if anything. */
  saveNow(): string | null {
    if (!this.#note || this.#note.status === 'saved') return null
    const { key, name, text, status, problem } = this.#note
    if (status === 'conflict') return problem ?? null
    let result: SaveResult
    try {
      result = this.#api.saveNoteNow(name, text)
    } catch (err) {
      result = { ok: false, message: this.#errorText(err) }
    }
    this.#finish(key, text, result)
    return result.ok ? null : result.message
  }

  /** Ends a conflict by saving the app's text over the file. */
  async overwrite(): Promise<void> {
    await this.#send(true)
  }

  /** Ends a conflict by dropping the app's text. */
  async discard(): Promise<void> {
    if (!this.#note) return
    const { name } = this.#note
    const text = await this.#read(name)
    this.#load(name, text)
  }

  /** Picks up changes that other programs made to the file. */
  async refresh(): Promise<void> {
    const before = this.#note
    if (before?.status !== 'saved') return
    let text: string
    try {
      text = await this.#read(before.name)
    } catch (err) {
      if (this.#note === before) this.#set(null)
      throw err
    }
    if (this.#note === before) {
      if (text !== before.text) this.#load(before.name, text)
    } else if (this.#note?.key === before.key && text !== before.text) {
      // The user typed in the moment it took to read the changed file.
      clearTimeout(this.#timer)
      this.#set({ ...this.#note, status: 'conflict', problem: 'ไฟล์นี้ถูกแก้จากโปรแกรมอื่นหลังจากเปิดในแอป' })
    }
  }

  /** Returns what went wrong, if anything. */
  async rename(newName: string): Promise<string | null> {
    if (!this.#note) return null
    if (!(await this.save())) return this.#note.problem ?? null
    const result = await this.#api.renameNote(this.#note.name, newName)
    if (!result.ok) return result.message
    this.#set({ ...this.#note, name: newName })
    return null
  }

  /** Returns what went wrong, if anything. Saves first, so the Recycle Bin gets the latest text. */
  async remove(): Promise<string | null> {
    if (!this.#note) return null
    if (!(await this.save())) return this.#note.problem ?? null
    const result = await this.#api.deleteNote(this.#note.name)
    if (!result.ok) return result.message
    this.#set(null)
    return null
  }

  #send(overwrite: boolean): Promise<boolean> {
    const sending = this.#sendOnce(overwrite).finally(() => {
      this.#sending = null
    })
    this.#sending = sending
    return sending
  }

  async #sendOnce(overwrite: boolean): Promise<boolean> {
    clearTimeout(this.#timer)
    if (!this.#note) return true
    const { key, name, text } = this.#note
    let result: SaveResult
    try {
      result = await this.#api.saveNote(name, text, overwrite)
    } catch (err) {
      result = { ok: false, message: this.#errorText(err) }
    }
    this.#finish(key, text, result)
    return result.ok
  }

  #finish(key: number, text: string, result: SaveResult): void {
    if (this.#note?.key !== key) return
    if (result.ok) {
      const { problem: _solved, ...note } = this.#note
      this.#set({ ...note, status: note.text === text ? 'saved' : 'unsaved' })
    } else {
      this.#set({ ...this.#note, status: result.changedOutside ? 'conflict' : 'failed', problem: result.message })
    }
  }

  /** Uses `\n` only, like the editor does. */
  async #read(name: string): Promise<string> {
    return (await this.#api.readNote(name)).replace(/\r\n?/g, '\n')
  }

  #load(name: string, text: string): void {
    clearTimeout(this.#timer)
    this.#set({ key: ++this.#key, name, text, status: 'saved' })
  }

  #set(note: OpenNote | null): void {
    this.#note = note
    this.#listeners.forEach((listener) => listener())
  }
}
