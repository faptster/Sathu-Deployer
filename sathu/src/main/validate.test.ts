import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseServerInput, parseNoteName, parseRemoteUrl, parseRepoPath } from './validate.ts'

const input = {
  id: null,
  name: ' Prod ',
  host: ' 10.0.0.5 ',
  port: 22,
  username: ' root ',
  auth: 'password',
  keyPath: 'C:\\old',
  savePassword: true,
  password: ' keep spaces '
}

test('trims everything but the password and drops an unused key path', () => {
  assert.deepEqual(parseServerInput(input), {
    ...input,
    name: 'Prod',
    host: '10.0.0.5',
    username: 'root',
    keyPath: ''
  })
  assert.equal(parseServerInput({ ...input, name: '' }).name, 'root@10.0.0.5')
})

test('accepts host names and IPv6, refuses addresses with extra parts', () => {
  for (const host of ['a.example.com', 'my_host-1', 'fe80::1%eth0', 'เซิร์ฟเวอร์.ไทย']) {
    assert.equal(parseServerInput({ ...input, host }).host, host)
  }
  for (const host of ['', 'me@host', 'ssh://host', 'a b', 'host/x']) {
    assert.throws(() => parseServerInput({ ...input, host }), /host/)
  }
})

test('refuses bad ports, users, key logins without a file and wrong types', () => {
  for (const port of [0, 65536, 1.5, '22', NaN]) assert.throws(() => parseServerInput({ ...input, port }), /port/)
  assert.throws(() => parseServerInput({ ...input, username: '  ' }), /username/)
  assert.throws(() => parseServerInput({ ...input, auth: 'key', keyPath: '' }), /private key/)
  for (const change of [{ id: 'x' }, { auth: 'agent' }, { savePassword: 1 }, { password: null }]) {
    assert.throws(() => parseServerInput({ ...input, ...change }))
  }
})

test('note names cannot point outside the notes folder', () => {
  for (const name of ['ขึ้น server', '..', 'v1.2', 'console', 'com10', 'a'.repeat(200)]) assert.equal(parseNoteName(name), name)
  const bad = ['', '  ', '../a', '..\\a', 'C:a', 'a:b', 'a/b', 'a\0', 'a\n', 'a*', 'CON', 'nul.txt', 'com1', 'a'.repeat(201), null, 5]
  for (const name of bad) assert.throws(() => parseNoteName(name), `accepted ${JSON.stringify(name)}`)
})

test('repo paths cannot point outside the repo', () => {
  for (const path of ['a.txt', 'ไฟล์ ก/b c.txt', '..a/b..', '-x']) assert.equal(parseRepoPath(path), path)
  const bad = ['', '/a', '\\a', 'C:/a', 'c:a', '../a', 'a/../../b', 'a\\..\\b', 'a\0b', 'nested/', null]
  for (const path of bad) assert.throws(() => parseRepoPath(path), `accepted ${JSON.stringify(path)}`)
})

test('remote addresses are plain, and never hold a token', () => {
  const good = ['https://github.com/me/app.git', 'https://github.com/me/app', 'git@github.com:me/app.git', 'ssh://git@github.com:22/me/app.git']
  for (const url of good) assert.equal(parseRemoteUrl(` ${url} `), url)
  for (const url of ['https://ghp_abc@github.com/me/app', 'https://me:pw@github.com/me/app']) assert.throws(() => parseRemoteUrl(url), /token/)
  const bad = ['', 'github.com/me/app', '--upload-pack=calc', 'ext::sh -c calc', 'file:///c:/x', 'C:\\x', '-oProxyCommand=calc:x', '-o@h:x', 'http://github.com/a/b', 'git@github.com:a b', null]
  for (const url of bad) assert.throws(() => parseRemoteUrl(url), `accepted ${url}`)
})
