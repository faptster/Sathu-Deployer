import { useEffect, useMemo, useState } from 'react'
import type { ChangedFile, CommitFile, CommitInfo, FileDiff } from '../../../shared/api'
import { errorText, reportError } from '../notices'
import { DiffView } from './DiffView'
import { FileList } from './FileList'

const dateFormat = new Intl.DateTimeFormat('th-TH-u-ca-gregory', { dateStyle: 'medium', timeStyle: 'short' })

/** The commits from `head` back. Needs a new key when `head` changes. */
export function History({ repoId }: { repoId: string }) {
  const [commits, setCommits] = useState<CommitInfo[] | null>(null)
  const [more, setMore] = useState(false)
  const [loading, setLoading] = useState(false)
  const [selected, setSelected] = useState<CommitInfo | null>(null)

  const load = async (known: CommitInfo[]): Promise<void> => {
    setLoading(true)
    try {
      const page = await window.sathu.getLog(repoId, known.length)
      setCommits([...known, ...page.commits])
      setMore(page.more)
    } catch (err) {
      reportError(err)
    }
    setLoading(false)
  }
  useEffect(() => void load([]), [])

  return (
    <div className="git-body">
      <aside className="changes commit-list" aria-label="รายการ commit">
        <ul>
          {commits?.map((commit) => (
            <li key={commit.hash}>
              <button
                type="button"
                aria-current={commit.hash === selected?.hash ? 'true' : undefined}
                onClick={() => setSelected(commit)}
              >
                <strong>{commit.message.split('\n')[0] || '(ไม่มีข้อความ)'}</strong>
                <span>
                  {commit.hash.slice(0, 7)} · {commit.author} · {dateFormat.format(new Date(commit.date))}
                </span>
              </button>
            </li>
          ))}
        </ul>
        {more && (
          <button type="button" className="secondary" disabled={loading} onClick={() => void load(commits ?? [])}>
            ดู commit ก่อนหน้านี้
          </button>
        )}
      </aside>
      {selected ? (
        <CommitView key={selected.hash} repoId={repoId} commit={selected} />
      ) : (
        <p className="diff-empty">กดที่ commit เพื่อดูว่าแก้ไฟล์อะไรบ้าง</p>
      )}
    </div>
  )
}

function CommitView({ repoId, commit }: { repoId: string; commit: CommitInfo }) {
  const [files, setFiles] = useState<CommitFile[] | null>(null)
  const [path, setPath] = useState<string | null>(null)
  const [diff, setDiff] = useState<FileDiff | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const selected = files?.find((file) => file.path === path)

  useEffect(() => {
    window.sathu.getCommitFiles(repoId, commit.hash).then(
      (list) => {
        setFiles(list)
        setPath(list[0]?.path ?? null)
      },
      (err: unknown) => setProblem(errorText(err))
    )
  }, [repoId, commit.hash])

  useEffect(() => {
    if (!selected) return
    let current = true
    window.sathu.getCommitDiff(repoId, commit.hash, selected).then(
      (next) => {
        if (!current) return
        setDiff(next)
        setProblem(null)
      },
      (err: unknown) => current && setProblem(errorText(err))
    )
    return () => {
      current = false
    }
  }, [repoId, commit.hash, selected])

  // The list shows files of the working folder too, where they have two sides. Here there is only one.
  const rows = useMemo(
    () => files?.map((file): ChangedFile => ({ path: file.path, origPath: file.origPath, staged: file.kind, unstaged: null })),
    [files]
  )
  return (
    <div className="commit-view">
      <div className="commit-info">
        <p className="commit-message">{commit.message || '(ไม่มีข้อความ)'}</p>
        <p className="hint">
          {commit.hash} · {commit.author} · {dateFormat.format(new Date(commit.date))}
          {commit.parents.length > 1 && ' · commit ที่เกิดจากการ merge (เทียบกับ branch ที่รับ merge)'}
        </p>
        {rows && (
          <FileList
            title="ไฟล์ใน commit นี้"
            files={rows}
            staged
            selectedPath={path}
            onSelect={(file) => setPath(file.path)}
          />
        )}
      </div>
      <div className="diff-pane" aria-label="diff" role="region">
        {selected && <h2>{selected.path}</h2>}
        {problem ? <p className="problem">{problem}</p> : selected && diff && <DiffView diff={diff} />}
      </div>
    </div>
  )
}
