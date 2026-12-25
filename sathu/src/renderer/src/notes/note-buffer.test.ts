import assert from 'node:assert/strict'
import { beforeEach, mock, test } from 'node:test'
import type { SaveResult } from '../../../shared/api'
import { NoteBuffer } from './note-buffer.ts'

let files: Map<string, string>
let saveResult: SaveResult
/** While set, saves wait for `release`. */
let held: Promise<void> | null
let saves: string[]
let buffer: NoteBuffer

function store(name: string, text: string): SaveResult {
  saves.push(text)
  if (saveResult.ok) files.set(name, text)
  return saveResult
}

const api = {
  readNote: async (name: string) => {
    const text = files.get(name)
    if (text === undefined) throw new Error('missing')
    return text
  },
  // Like the real one, this takes effect in the order of the calls. Only the answer can be late.
  saveNote: async (name: string, text: string, overwrite: boolean) => {
    if (overwrite) saveResult = { ok: true }
    const result = store(name, text)
    await held
    return result
  },
  saveNoteNow: store,
  renameNote: async (name: string, newName: string) => {
    files.set(newName, files.get(name)!)
    files.delete(name)
    return { ok: true as const }
  },
  deleteNote: async (name: string) => {
    files.delete(name)
    return { ok: true as const }
  }
}

beforeEach(async () => {
  files = new Map([['a', 'A'], ['b', 'B'], ['c', 'C']])
  saveResult = { ok: true }
  held = null
  saves = []
  buffer = new NoteBuffer(api, String)
  await buffer.open('a')
})

test('typing is saved once, after a pause', async () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  try {
    buffer.edit('A1')
    mock.timers.tick(400)
    buffer.edit('A12')
    mock.timers.tick(400)
    assert.deepEqual(saves, [])
    mock.timers.tick(100)
    assert.deepEqual(saves, ['A12'])
  } finally {
    mock.timers.reset()
  }
  await buffer.save()
  assert.equal(buffer.getNote()?.status, 'saved')
})

test('switching notes saves the first one, including text typed meanwhile', async () => {
  buffer.edit('A1')
  const opening = buffer.open('b')
  buffer.edit('A2')
  await opening
  assert.equal(files.get('a'), 'A2')
  assert.equal(buffer.getNote()?.text, 'B')
})

test('the note clicked last wins', async () => {
  await Promise.all([buffer.open('b'), buffer.open('c')])
  assert.equal(buffer.getNote()?.name, 'c')
  await Promise.all([buffer.open('b'), buffer.open('c')])
  assert.equal(buffer.getNote()?.name, 'c')
})

test('closing during a save still writes the newest text, even if it was changed back', async () => {
  let release = (): void => {}
  held = new Promise((resolve) => (release = resolve))
  buffer.edit('A1')
  const saving = buffer.save()
  buffer.edit('A')
  assert.equal(buffer.saveNow(), null)
  assert.equal(files.get('a'), 'A')
  release()
  await saving
})

test('a failed save keeps the text, blocks leaving the note and can be retried', async () => {
  saveResult = { ok: false, message: 'disk full' }
  buffer.edit('A1')
  await buffer.open('b')
  assert.deepEqual({ ...buffer.getNote(), key: 0 }, { key: 0, name: 'a', text: 'A1', status: 'failed', problem: 'disk full' })
  assert.equal(buffer.saveNow(), 'disk full')
  assert.equal(await buffer.rename('z'), 'disk full')
  assert.equal(await buffer.remove(), 'disk full')
  assert.ok(files.has('a'))
  saveResult = { ok: true }
  assert.equal(await buffer.save(), true)
  assert.equal(buffer.getNote()?.problem, undefined)
  assert.equal(files.get('a'), 'A1')
})

test('in a conflict nothing is saved until the user picks a version', async () => {
  saveResult = { ok: false, changedOutside: true, message: 'changed' }
  buffer.edit('mine')
  assert.equal(await buffer.save(), false)
  const before = saves.length
  buffer.edit('mine 2')
  assert.equal(await buffer.save(), false)
  assert.equal(buffer.saveNow(), 'changed')
  assert.equal(saves.length, before)
  await buffer.overwrite()
  assert.equal(files.get('a'), 'mine 2')
  assert.equal(buffer.getNote()?.status, 'saved')

  saveResult = { ok: false, changedOutside: true, message: 'changed' }
  buffer.edit('mine 3')
  await buffer.save()
  files.set('a', 'theirs')
  await buffer.discard()
  assert.equal(buffer.getNote()?.text, 'theirs')
  assert.equal(buffer.getNote()?.status, 'saved')
})

test('refresh loads outside changes, but not over text being typed', async () => {
  files.set('a', 'outside')
  await buffer.refresh()
  assert.equal(buffer.getNote()?.text, 'outside')

  files.set('a', 'outside 2')
  const refreshing = buffer.refresh()
  buffer.edit('typing')
  await refreshing
  assert.equal(buffer.getNote()?.status, 'conflict')
  assert.equal(buffer.getNote()?.text, 'typing')
  await buffer.discard()

  files.delete('a')
  await assert.rejects(buffer.refresh())
  assert.equal(buffer.getNote(), null)
})

test('rename keeps the editor, remove closes it', async () => {
  const key = buffer.getNote()?.key
  buffer.edit('A1')
  assert.equal(await buffer.rename('z'), null)
  assert.deepEqual(buffer.getNote(), { key, name: 'z', text: 'A1', status: 'saved' })
  assert.equal(await buffer.remove(), null)
  assert.equal(buffer.getNote(), null)
})
