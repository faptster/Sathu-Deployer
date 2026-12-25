import { memo } from 'react'
import type { FileDiff } from '../../../shared/api'

/** Lines before the first hunk that only repeat what the page already shows. */
const NOISE = /^(diff |index |--- |\+\+\+ |similarity |dissimilarity )/

function lineKind(line: string, combined: boolean): string {
  if (line.startsWith('@@')) return 'hunk'
  // In a conflict, the first two columns compare with each side.
  const mark = combined ? line.slice(0, 2) : line[0]
  if (mark?.includes('+')) return 'added'
  if (mark?.includes('-')) return 'removed'
  if (line.startsWith('\\')) return 'info'
  return 'same'
}

export const DiffView = memo(function DiffView({ diff }: { diff: FileDiff }) {
  const lines = diff.text.split('\n')
  if (lines.at(-1) === '') lines.pop()
  const firstHunk = lines.findIndex((line) => line.startsWith('@@'))
  const header = (firstHunk === -1 ? lines : lines.slice(0, firstHunk)).filter((line) => !NOISE.test(line))
  const body = firstHunk === -1 ? [] : lines.slice(firstHunk)
  const combined = body[0]?.startsWith('@@@') ?? false

  if (lines.length === 0) return <p className="diff-empty">ไม่มีความต่างในเนื้อหา อาจต่างแค่ตัวขึ้นบรรทัดใหม่</p>
  return (
    <>
      {diff.cut && <p className="diff-empty">diff ยาวมาก แสดงเฉพาะส่วนแรก</p>}
      <pre className="diff">
        {header.map((line, index) => (
          <div key={`header-${index}`} className="diff-info">
            {line}
          </div>
        ))}
        {body.map((line, index) => (
          <div key={index} className={`diff-${lineKind(line, combined)}`}>
            {line.replace(/\r$/, '') || ' '}
          </div>
        ))}
        {header.length + body.length === 0 && <div className="diff-info">ไฟล์ว่าง</div>}
      </pre>
    </>
  )
})
