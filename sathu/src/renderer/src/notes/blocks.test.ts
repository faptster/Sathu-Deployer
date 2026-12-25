import assert from 'node:assert/strict'
import { test } from 'node:test'
import { convertBlock, kindOf, separate, splitBlocks, splitOff, type BlockKind } from './blocks.ts'

const NOTE = `
# Deploy

ย่อหน้า **หนึ่ง**
บรรทัดสอง
## ติดกัน
| a | b |
|---|---|
| 1 | 2 |

- [x] สำรอง
  - ย่อย

- [ ] restart

\`\`\`bash
# ไม่ใช่หัวข้อ

sudo reboot
\`\`\`
<details><summary>เพิ่ม</summary>

ข้างใน **หนา**

</details>

ดู [คู่มือ][doc]

---

[doc]: https://example.com
`

test('blocks point at their own text in the note', () => {
  const blocks = splitBlocks(NOTE)
  for (const { start, source } of blocks) assert.equal(NOTE.slice(start, start + source.length), source)
  assert.deepEqual(
    blocks.map(({ source }) => source.split('\n')[0]),
    ['# Deploy', 'ย่อหน้า **หนึ่ง**', '## ติดกัน', '| a | b |', '- [x] สำรอง', '```bash', '<details><summary>เพิ่ม</summary>', 'ดู [คู่มือ][doc]', '---']
  )
})

test('html that wraps Markdown stays one block, and links keep their definitions', () => {
  const html = splitBlocks(NOTE).map((block) => block.html)
  assert.match(html[6], /<details>[^]*<strong>หนา<\/strong>[^]*<\/details>/)
  assert.match(html[7], /href="https:\/\/example.com"/)
  assert.equal(splitBlocks('<div>\n\na\n\nb').length, 3)
})

test('positions are right for any mix of Markdown', () => {
  const parts = ['# h', 'text', '- a\n- b', '1. x', '```\ncode\n\n```', '```', '> q', '    indented', '\t- tab', '|a|\n|-|\n|b|', '<div>', '</div>', '<!-- c -->', '', '\n', '  ', '***', 'a\n===', '[r]: http://x', '- [ ] t', '\u00a0x', 'ไทย  ']
  let seed = 7
  const random = (max: number): number => (seed = (seed * 48271) % 2147483647) % max
  for (let round = 0; round < 3000; round++) {
    const text = Array.from({ length: 1 + random(7) }, () => parts[random(parts.length)]).join(random(2) ? '\n' : '\n\n')
    const blocks = splitBlocks(text)
    let end = 0
    for (const { start, source } of blocks) {
      assert.ok(start >= end, JSON.stringify(text))
      assert.equal(text.slice(start, start + source.length), source)
      end = start + source.length
    }
  }
})

test('every kind can become every other kind', () => {
  const samples: Record<BlockKind, string> = {
    text: 'หนึ่ง\nสอง',
    h1: '# หนึ่ง',
    h2: '## หนึ่ง',
    h3: '### หนึ่ง',
    code: '```sh\nหนึ่ง\nสอง\n```',
    list: '- หนึ่ง\n  - สอง',
    tasks: '- [x] หนึ่ง\n- [ ] สอง'
  }
  const kinds = Object.keys(samples) as BlockKind[]
  for (const from of kinds) {
    assert.equal(kindOf(samples[from]), from)
    for (const to of kinds) {
      const result = convertBlock(samples[from], to)
      // A heading is one line, so further lines become a paragraph after it.
      const split = to.startsWith('h') && samples[from].includes('สอง')
      assert.equal(kindOf(result), split ? null : to, `${from} -> ${to}: ${result}`)
      assert.ok(result.includes('หนึ่ง') && result.includes('สอง') === samples[from].includes('สอง'))
    }
  }
  for (const kind of kinds) assert.equal(kindOf(convertBlock('', kind)), kind)
  assert.equal(convertBlock('หัวข้อ\n===', 'h2'), '## หัวข้อ')
  assert.equal(convertBlock('a ``` b', 'code'), '````\na ``` b\n````')
  assert.equal(kindOf('| a |\n|---|\n| b |'), null)
})

test('separate adds only the line breaks that are missing', () => {
  assert.deepEqual(separate('a\n', '\nb'), { before: 'a\n\n', after: '\n\nb' })
  assert.deepEqual(separate('a\n\n\n', '\n\n\nb'), { before: 'a\n\n\n', after: '\n\n\nb' })
  assert.deepEqual(separate('', '\n'), { before: '', after: '\n' })
})

/** `|` marks the cursor, or both ends of the selection. */
function split(marked: string) {
  const [a, b, c] = marked.split('|')
  return splitOff(a + b + (c ?? ''), a.length, a.length + (c === undefined ? 0 : b.length))
}

test('a part can be taken out of a block', () => {
  assert.deepEqual(split('อัปเดตก่อน\n|sudo apt update\n|แล้วรอ'), { before: 'อัปเดตก่อน', part: 'sudo apt update', after: 'แล้วรอ' })
  assert.deepEqual(split('อัปเดต\n|sudo apt update\n  -y'), { before: 'อัปเดต', part: 'sudo apt update\n  -y', after: '' })
  assert.deepEqual(split('รัน |ls -la| ก่อน'), { before: 'รัน', part: 'ls -la', after: 'ก่อน' })
  assert.deepEqual(split('จบแล้ว|'), { before: 'จบแล้ว', part: '', after: '' })
  assert.deepEqual(split('- a\n|- b'), { before: '- a', part: '- b', after: '' })
  assert.deepEqual(split('a\n|  indented'), { before: 'a', part: '  indented', after: '' })
  assert.equal(split('|ทั้งหมด'), null)
  assert.equal(split('|ทั้งหมด|'), null)
})

test('both halves of a code block stay code', () => {
  assert.deepEqual(split('```sh\na\n|b\nc\n```'), { before: '```sh\na\n```', part: '```sh\nb\nc\n```', after: '' })
  assert.deepEqual(split('```sh\na\n|b\n|c\n```'), { before: '```sh\na\n```', part: '```sh\nb\n```', after: '```sh\nc\n```' })
  assert.deepEqual(split('```\na|b\n```'), { before: '```\na\n```', part: '```\nb\n```', after: '' })
  assert.deepEqual(split('```\na\n\n|b'), { before: '```\na\n\n```', part: '```\nb\n```', after: '' })
  assert.deepEqual(split('ก่อน\n```\na\n```|\nหลัง'), { before: 'ก่อน\n```\na\n```', part: 'หลัง', after: '' })
  // The cursor on a fence, or next to it, cuts outside the block.
  assert.deepEqual(split('```\na|\n```\nหลัง'), { before: '```\na\n```', part: 'หลัง', after: '' })
  assert.deepEqual(split('ก่อน\n```\n|a\n```'), { before: 'ก่อน', part: '```\na\n```', after: '' })
  assert.equal(split('```\n|a\n|```'), null)
})

test('splitting never loses text', () => {
  const words = ['หนึ่ง', 'two', '```', '# h', '- l', '', '~~~', '  x']
  let seed = 11
  const random = (max: number): number => (seed = (seed * 48271) % 2147483647) % max
  const letters = (text: string): string => text.replace(/[\s`~]/g, '')
  for (let round = 0; round < 5000; round++) {
    const source = Array.from({ length: 1 + random(7) }, () => words[random(words.length)]).join('\n')
    const ends = [random(source.length + 1), random(source.length + 1)].sort((a, b) => a - b)
    const result = splitOff(source, ends[0], ends[1])
    if (result) assert.equal(letters(result.before + result.part + result.after), letters(source), JSON.stringify([source, ends]))
  }
})
