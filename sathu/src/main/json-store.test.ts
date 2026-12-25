import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, test } from 'node:test'
import { readJson, writeJson } from './json-store.ts'

let dir: string
let file: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'sathu-test-'))
  file = join(dir, 'data.json')
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const parse = (data: unknown): { name: string } => {
  const name = (data as { name?: unknown } | null)?.name
  if (typeof name !== 'string') throw new Error('name must be a string')
  return { name }
}
const fallback = { name: 'default' }

test('a missing file gives the fallback without a problem', () => {
  assert.deepEqual(readJson(file, parse, fallback), { value: fallback })
})

test('writes, overwrites and reads back, leaving no temporary file', () => {
  writeJson(file, { name: 'เก่า' })
  writeJson(file, { name: 'สาธุ' })
  assert.deepEqual(readJson(file, parse, fallback), { value: { name: 'สาธุ' } })
  assert.deepEqual(readdirSync(dir), ['data.json'])
})

test('creates the parent folder', () => {
  const nested = join(dir, 'a', 'b.json')
  writeJson(nested, { name: 'x' })
  assert.equal(readJson(nested, parse, fallback).value.name, 'x')
})

for (const [label, content] of [
  ['truncated JSON', '{"name": "sa'],
  ['the wrong shape', '{"name": 5}'],
  ['an empty file', '']
]) {
  test(`${label} gives the fallback, reports it and keeps the original`, () => {
    writeFileSync(file, content)
    const result = readJson(file, parse, fallback)
    assert.deepEqual(result.value, fallback)
    assert.ok(result.problem)
    const [backup, ...rest] = readdirSync(dir)
    assert.equal(rest.length, 0)
    assert.match(backup, /^data\.json\.broken-\d+$/)
    assert.equal(readFileSync(join(dir, backup), 'utf8'), content)
  })
}

test('a failed write throws, keeps the old file and cleans up', () => {
  writeJson(file, { name: 'old' })
  const circular: Record<string, unknown> = {}
  circular.self = circular
  assert.throws(() => writeJson(file, circular))
  assert.equal(readJson(file, parse, fallback).value.name, 'old')
  assert.deepEqual(readdirSync(dir), ['data.json'])
})

test('a failed rename throws and cleans up', () => {
  mkdirSync(join(file, 'child'), { recursive: true })
  assert.throws(() => writeJson(file, { name: 'x' }))
  assert.deepEqual(readdirSync(dir), ['data.json'])
})
