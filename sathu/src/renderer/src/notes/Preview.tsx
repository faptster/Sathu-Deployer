import { memo, useDeferredValue, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { errorText, showNotice } from '../notices'
import { convertBlock, kindOf, separate, splitBlocks, splitOff, type Block, type BlockKind } from './blocks'
import { toSafeNodes } from './markdown'

const KINDS: { id: BlockKind; label: string }[] = [
  { id: 'text', label: 'ข้อความ' },
  { id: 'h1', label: 'หัวข้อ 1 (#)' },
  { id: 'h2', label: 'หัวข้อ 2 (##)' },
  { id: 'h3', label: 'หัวข้อ 3 (###)' },
  { id: 'code', label: 'Code (```)' },
  { id: 'list', label: 'รายการ (-)' },
  { id: 'tasks', label: 'Checkbox (- [ ])' }
]

/** One block that is being edited as Markdown. The others stay as they were when it was opened. */
interface Editing {
  id: number
  blocks: Block[]
  /** The block in `blocks` that is being edited. Equal to `blocks.length` for a new one at the end. */
  index: number
  before: string
  source: string
  after: string
  /** The whole note after the last change made here. */
  text: string
  /** How long the note is according to the positions in `blocks`. */
  originalLength: number
  cursor: 'start' | 'end'
}

let lastId = 0

const BlockView = memo(function BlockView({ html, index }: { html: string; index: number }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => ref.current!.replaceChildren(...toSafeNodes(html)), [html])
  return <div ref={ref} className="block" data-index={index} tabIndex={0} />
})

/** Shows a note. A click on a block opens its Markdown for editing in place. */
export function Preview({ text, onEdit }: { text: string; onEdit(text: string): void }) {
  const [lastEditing, setEditing] = useState<Editing | null>(null)
  // If the note was changed anywhere else, the text around the block is out of date.
  const editing = lastEditing?.text === text ? lastEditing : null
  const shownText = useDeferredValue(text)
  const blocks = useMemo(() => editing?.blocks ?? splitBlocks(shownText), [editing?.blocks, shownText])
  const container = useRef<HTMLDivElement>(null)

  const openAt = (index: number): void => {
    // Editing may have moved the blocks after the edited one, and changed how the text is split.
    const moved = editing && index > editing.index ? text.length - editing.originalLength : 0
    const offset = (blocks[index]?.start ?? 0) + moved
    const current = splitBlocks(text)
    const target = current.findLastIndex((block) => block.start <= offset)
    if (target === -1) return
    const { start, source } = current[target]
    setEditing({
      id: ++lastId,
      blocks: current,
      index: target,
      before: text.slice(0, start),
      source,
      after: text.slice(start + source.length),
      text,
      originalLength: text.length,
      cursor: 'end'
    })
  }

  const addAtEnd = (): void => {
    const current = splitBlocks(text)
    const { before } = separate(text, '')
    setEditing({
      id: ++lastId,
      blocks: current,
      index: current.length,
      before,
      source: '',
      after: '',
      text,
      originalLength: text.length,
      cursor: 'end'
    })
  }

  /** Takes the selection, or what is after the cursor, out of the edited block and goes on with editing that. */
  const splitEdited = (from: number, to: number): void => {
    const parts = editing && splitOff(editing.source, from, to)
    if (!parts) return
    const behind = parts.after ? parts.after + separate(parts.after, editing.after).after : editing.after
    const { before, after } = separate(editing.before + parts.before, behind)
    // The new block is shown apart even if it is empty, or a list that Markdown would join with the one before.
    const blocksBefore = splitBlocks(before)
    const afterStart = before.length + parts.part.length
    const newText = before + parts.part + after
    // An empty block is not worth a change to the file until something is typed.
    const changed = parts.part !== ''
    setEditing({
      id: ++lastId,
      blocks: [
        ...blocksBefore,
        { start: before.length, source: parts.part, html: '' },
        ...splitBlocks(after).map((block) => ({ ...block, start: afterStart + block.start }))
      ],
      index: blocksBefore.length,
      before,
      source: parts.part,
      after,
      text: changed ? newText : text,
      originalLength: newText.length,
      cursor: from === to ? 'start' : 'end'
    })
    if (changed) onEdit(newText)
  }

  const change = (next: Pick<Editing, 'source'> & Partial<Editing>): void => {
    if (!editing) return
    const merged = { ...editing, ...next }
    const newText = merged.before + merged.source + merged.after
    setEditing({ ...merged, text: newText })
    onEdit(newText)
  }

  const close = (): void => {
    const index = editing?.index
    flushSync(() => setEditing(null))
    container.current?.querySelector<HTMLElement>(`.block[data-index="${index}"]`)?.focus({ preventScroll: true })
  }

  // One listener for the whole window, so that a click elsewhere closes the editor and a click on
  // another block moves it. Links need no code: the main process sends them to the system browser.
  const onClick = useEffectEvent((event: MouseEvent): void => {
    const target = event.target as Element
    if (target.closest('.block-editor, .add-block')) return
    const block = container.current?.contains(target) ? target.closest<HTMLElement>('.block') : null
    const copy = block && target.closest<HTMLElement>('.code-block > button')
    if (copy) void copyCode(copy)
    if (block && !target.closest('a[href], button, summary') && getSelection()?.isCollapsed !== false) {
      openAt(Number(block.dataset['index']))
    } else if (editing) {
      setEditing(null)
    }
  })
  useEffect(() => {
    const listener = (event: MouseEvent): void => onClick(event)
    window.addEventListener('click', listener)
    return () => window.removeEventListener('click', listener)
  }, [])

  const parts = blocks.map((block, index) => <BlockView key={index} html={block.html} index={index} />)
  if (editing) {
    parts[editing.index] = (
      <BlockEditor
        key={`editor-${editing.id}`}
        source={editing.source}
        cursor={editing.cursor}
        onSplit={splitEdited}
        onChange={(source) => change({ source })}
        onConvert={(kind) =>
          change({ source: convertBlock(editing.source, kind), ...separate(editing.before, editing.after) })
        }
        onClose={close}
      />
    )
  }
  return (
    <div
      ref={container}
      className="preview"
      aria-label="Preview"
      role="region"
      onKeyDown={(event) => {
        const { index } = (event.target as HTMLElement).dataset
        if (event.key !== 'Enter' || index === undefined) return
        event.preventDefault()
        openAt(Number(index))
      }}
    >
      {parts}
      {/* Not while a new block is still empty: this would only open another empty one. */}
      {editing?.source !== '' && (
        <button type="button" className="secondary add-block" onClick={addAtEnd}>
          + เพิ่มส่วนใหม่
        </button>
      )}
    </div>
  )
}

interface BlockEditorProps {
  source: string
  cursor: 'start' | 'end'
  onChange(source: string): void
  /** Takes the selection from `from` to `to`, or what is after the cursor, out of this block. */
  onSplit(from: number, to: number): void
  onConvert(kind: BlockKind): void
  onClose(): void
}

function BlockEditor({ source, cursor, onChange, onSplit, onConvert, onClose }: BlockEditorProps) {
  const input = useRef<HTMLTextAreaElement>(null)
  const kind = useMemo(() => kindOf(source), [source])

  useEffect(() => {
    const { current } = input
    current!.focus({ preventScroll: true })
    const position = cursor === 'start' ? 0 : current!.value.length
    current!.setSelectionRange(position, position)
    current!.parentElement!.scrollIntoView({ block: 'nearest' })
    // Only when it opens.
  }, [])

  const split = (): void => onSplit(input.current!.selectionStart, input.current!.selectionEnd)

  return (
    <div
      className="block-editor"
      onKeyDown={(event) => {
        if (event.key === 'Escape') onClose()
      }}
    >
      <div className="block-bar">
        <label>
          ชนิด
          <select
            value={kind ?? ''}
            onChange={(event) => {
              onConvert(event.target.value as BlockKind)
              input.current?.focus()
            }}
          >
            {kind === null && (
              <option value="" disabled>
                อื่นๆ
              </option>
            )}
            {KINDS.map(({ id, label }) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className="secondary"
          title="แยกข้อความที่เลือก หรือข้อความหลังเคอร์เซอร์ ออกเป็นอีกส่วน (Shift+Enter)"
          onClick={split}
        >
          แยกส่วน
        </button>
        <button type="button" className="secondary" onClick={onClose}>
          เสร็จ
        </button>
      </div>
      <textarea
        ref={input}
        aria-label="แก้ไขส่วนนี้"
        spellCheck={false}
        value={source}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || !event.shiftKey || event.nativeEvent.isComposing) return
          event.preventDefault()
          split()
        }}
      />
    </div>
  )
}

async function copyCode(button: HTMLElement): Promise<void> {
  const code = button.previousElementSibling?.textContent ?? ''
  try {
    await navigator.clipboard.writeText(code.replace(/\n$/, ''))
    button.textContent = 'Copied'
    setTimeout(() => (button.textContent = 'Copy'), 1500)
  } catch (err) {
    showNotice(`copy ไม่ได้: ${errorText(err)}`)
  }
}
