import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, test } from 'node:test'
import { Notes } from './notes.ts'

let folder: string
let notes: Notes
let problems: string[]
const file = (name: string): string => join(folder, `${name}.md`)

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'sathu-notes-'))
  problems = []
  notes = new Notes(folder, (message) => problems.push(message))
})
afterEach(() => rmSync(folder, { recursive: true, force: true }))

/** Changes a file the way another program would, at a clearly different time. */
function changeOutside(name: string, text: string): void {
  writeFileSync(file(name), text)
  utimesSync(file(name), new Date(), new Date(Date.now() + 5000))
}

test('a note is one .md file that keeps its text', () => {
  notes.create('ขึ้น server ครั้งที่ 1')
  assert.equal(notes.read('ขึ้น server ครั้งที่ 1'), '')
  assert.deepEqual(notes.save('ขึ้น server ครั้งที่ 1', '# สวัสดี\n', false), { ok: true })
  assert.equal(readFileSync(file('ขึ้น server ครั้งที่ 1'), 'utf8'), '# สวัสดี\n')
  assert.deepEqual(readdirSync(folder), ['ขึ้น server ครั้งที่ 1.md'])
})

test('creating and renaming never replace another note', () => {
  writeFileSync(file('a'), 'keep')
  notes.create('b')
  assert.throws(() => notes.create('A'), /อยู่แล้ว/)
  assert.throws(() => notes.rename('b', 'A'), /อยู่แล้ว/)
  assert.equal(readFileSync(file('a'), 'utf8'), 'keep')
  notes.rename('a', 'A')
  assert.ok(readdirSync(folder).includes('A.md'))
})

test('a renamed note can still be saved', () => {
  notes.create('old')
  notes.read('old')
  notes.save('old', 'one', false)
  notes.rename('old', 'new')
  assert.deepEqual(notes.save('new', 'two', false), { ok: true })
  assert.equal(existsSync(file('old')), false)
})

test('a file changed by another program is not overwritten unless asked', () => {
  notes.create('n')
  notes.read('n')
  changeOutside('n', 'outside')
  const result = notes.save('n', 'mine', false)
  assert.ok(!result.ok && result.changedOutside)
  assert.equal(readFileSync(file('n'), 'utf8'), 'outside')
  assert.deepEqual(notes.save('n', 'mine', true), { ok: true })
  assert.deepEqual(notes.save('n', 'mine 2', false), { ok: true })
  assert.equal(readFileSync(file('n'), 'utf8'), 'mine 2')
})

test('saving a note whose file was deleted brings it back', () => {
  notes.create('n')
  notes.read('n')
  unlinkSync(file('n'))
  assert.deepEqual(notes.save('n', 'text', false), { ok: true })
  assert.equal(readFileSync(file('n'), 'utf8'), 'text')
})

test('search looks at names and text, and ignores other files', async () => {
  writeFileSync(file('Deploy เว็บ'), 'nginx reload')
  writeFileSync(file('ฐานข้อมูล'), 'สำรอง Postgres ก่อน')
  writeFileSync(join(folder, 'x.txt'), 'nginx')
  mkdirSync(join(folder, 'folder.md'))
  assert.equal((await notes.list('')).length, 2)
  assert.deepEqual(await notes.list('deploy'), ['Deploy เว็บ'])
  assert.deepEqual(await notes.list(' POSTGRES '), ['ฐานข้อมูล'])
  assert.deepEqual(await notes.list('สำรอง'), ['ฐานข้อมูล'])
  assert.deepEqual(await notes.list('zzz'), [])
  assert.deepEqual(problems, [])
})

test('a file that is not UTF-8 is refused, because saving would destroy it', () => {
  writeFileSync(file('ansi'), Buffer.from([0xca, 0xc7, 0xd1, 0xca, 0xb4, 0xd5]))
  assert.throws(() => notes.read('ansi'), /UTF-8/)
})
