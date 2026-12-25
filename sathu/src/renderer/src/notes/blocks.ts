import { Marked, type Token } from 'marked'

const marked = new Marked({ gfm: true })

/** A part of a note that is shown and edited on its own: a heading, a paragraph, a list, a table and so on. */
export interface Block {
  /** Where `source` is in the note. */
  start: number
  /** The Markdown of the block, without the line breaks after it. */
  source: string
  /** Not sanitized. */
  html: string
}

/** Counts HTML tags that a piece of HTML opens but does not close. */
function openTags(html: string): number {
  let open = 0
  for (const [, close, name, selfClose] of html.matchAll(/<(\/?)([a-z][a-z0-9]*)\b[^>]*?(\/?)>/gi)) {
    if (selfClose || /^(br|hr|img|input|wbr)$/i.test(name)) continue
    open += close ? -1 : 1
  }
  return open
}

/** How many tokens from `first` belong together. HTML such as `<details>` can wrap Markdown that follows it. */
function groupLength(tokens: Token[], first: number): number {
  let open = 0
  for (let i = first; i < tokens.length; i++) {
    if (tokens[i].type === 'html') open += openTags(tokens[i].raw)
    if (open <= 0) return i - first + 1
  }
  // Never closed, so there is nothing to keep together.
  return 1
}

/** Splits a note, which must use `\n` line breaks. Parts that show nothing, such as blank lines, are left out. */
export function splitBlocks(text: string): Block[] {
  const tokens = marked.lexer(text)
  if (tokens.map((token) => token.raw).join('') !== text) {
    // Positions would be wrong, and an edit could end up in the wrong place. One big block is always right.
    return text.trim() ? [{ start: 0, source: text.trimEnd(), html: marked.parser(tokens) }] : []
  }

  const blocks: Block[] = []
  let start = 0
  for (let i = 0; i < tokens.length; ) {
    const group = tokens.slice(i, i + groupLength(tokens, i))
    const raw = group.map((token) => token.raw).join('')
    const html = marked.parser(group)
    if (html.trim()) blocks.push({ start, source: raw.replace(/\n+$/, ''), html })
    start += raw.length
    i += group.length
  }
  return blocks
}

export type BlockKind = 'text' | 'h1' | 'h2' | 'h3' | 'code' | 'list' | 'tasks'

/** Null if it is something else, or more than one block. */
export function kindOf(source: string): BlockKind | null {
  const tokens = marked.lexer(source).filter((token) => token.type !== 'space')
  if (tokens.length === 0) return 'text'
  if (tokens.length > 1) return null
  const [token] = tokens
  if (token.type === 'paragraph') return 'text'
  if (token.type === 'code') return 'code'
  if (token.type === 'heading' && token.depth <= 3) return `h${token.depth as 1 | 2 | 3}`
  if (token.type === 'list' && !token.ordered) {
    // An empty checkbox is not a task to the parser yet.
    return /^\s*[-*+]\s+\[[ xX]\]/.test(token.raw) ? 'tasks' : 'list'
  }
  return null
}

const LIST_MARKER = /^(\s*)(?:[-*+]|\d+[.)])(?:\s+\[[ xX]\])?(?:\s+|$)/

/** The text of a block without the marks that make it a heading, code or a list. */
function withoutMarks(source: string): string {
  const [token] = marked.lexer(source)
  if (token?.type === 'code') return token.text
  if (token?.type === 'list') return source.replace(/^.*$/gm, (line) => line.replace(LIST_MARKER, '$1'))
  if (token?.type === 'heading') return source.replace(/^ {0,3}#{1,6}(?:\s+|$)/, '').replace(/\n {0,3}(?:=+|-+)\s*$/, '')
  return source
}

/** Turns a block into another kind. Keeps all lines; a heading takes only the first one. */
export function convertBlock(source: string, kind: BlockKind): string {
  const text = withoutMarks(source)
  const eachLine = (mark: string): string =>
    text.trim() ? text.replace(/^([ \t]*)(?=\S)/gm, `$1${mark}`) : mark
  switch (kind) {
    case 'text':
      return text
    case 'h1':
    case 'h2':
    case 'h3':
      return `${'#'.repeat(Number(kind[1]))} ${text.trimStart()}`
    case 'list':
      return eachLine('- ')
    case 'tasks':
      return eachLine('- [ ] ')
    case 'code': {
      // The fence must be longer than any run of backticks in the code.
      const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map(([run]) => run.length))
      const fence = '`'.repeat(longest + 1)
      return `${fence}\n${text}\n${fence}`
    }
  }
}

/** Joins a block with what is around it, with blank lines between so that they cannot merge. */
export function separate(before: string, after: string): { before: string; after: string } {
  return {
    before: before.trim() ? before.replace(/\n*$/, (end) => end.padEnd(2, '\n')) : before,
    after: after.trim() ? after.replace(/^\n*/, (end) => end.padEnd(2, '\n')) : after
  }
}

/** Cuts Markdown in two. A cut inside a code block closes it and opens it again, so both halves stay code. */
function cut(source: string, at: number): [string, string] {
  let start = 0
  for (const { type, raw } of marked.lexer(source)) {
    const end = start + raw.length
    const fence = type === 'code' ? /^ {0,3}(`{3,}|~{3,})/.exec(raw)?.[1] : undefined
    if (fence && at > start && at < end) {
      const lines = raw.trimEnd().split('\n')
      const closed = lines.length > 1 && lines.at(-1)!.trim().startsWith(fence)
      const codeStart = start + lines[0].length + 1
      const codeEnd = start + raw.trimEnd().length - (closed ? lines.at(-1)!.length + 1 : 0)
      const head = source.slice(codeStart, at).replace(/\n$/, '')
      const tail = source.slice(at, codeEnd).replace(/^\n/, '')
      if (at > codeStart && at < codeEnd && head.trim() && tail.trim()) {
        return [
          `${source.slice(0, codeStart)}${head}\n${fence}`,
          `${lines[0]}\n${tail}${closed ? '' : `\n${fence}`}${source.slice(codeEnd)}`
        ]
      }
      // Nothing to cut between a fence and the code next to it, so cut outside the block.
      at = at <= codeStart || !head.trim() ? start : end
    }
    start = end
  }
  const tail = source.slice(at)
  const midLine = at > 0 && source[at - 1] !== '\n'
  return [source.slice(0, at).trimEnd(), tail.replace(midLine ? /^\s+/ : /^\n+/, '')]
}

/**
 * Takes a part out of a block. `from` and `to` are the selection in it. Without a selection,
 * the part is everything after the cursor. Null if that leaves nothing behind.
 */
export function splitOff(source: string, from: number, to: number): { before: string; part: string; after: string } | null {
  const [rest, after] = from === to ? [source, ''] : cut(source, to)
  const [before, part] = cut(rest, Math.min(from, rest.length))
  return before.trim() || after.trim() ? { before, part, after } : null
}
