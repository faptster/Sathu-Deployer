import { useEffect, useMemo, useState, type ReactNode } from 'react'
import type { ChangedFile, CommitFile, CommitInfo, FileDiff } from '../../../shared/api'
import { errorText, reportError } from '../notices'
import { DiffView } from './DiffView'
import { FileList } from './FileList'

const dateFormat = new Intl.DateTimeFormat('th-TH-u-ca-gregory', { dateStyle: 'medium', timeStyle: 'short' })

interface Props {
  repoId: string
  upstream: string | null
  /** How many commits are not pushed. The marks are read again when this changes. */
  unpushed: number
}

/** The commits from `head` back. Needs a new key when `head` changes. */
export function History({ repoId, upstream, unpushed }: Props) {
  const [commits, setCommits] = useState<CommitInfo[] | null>(null)
  const [more, setMore] = useState(false)
  const [loading, setLoading] = useState(false)
  const [selected, setSelected] = useState<CommitInfo | null>(null)
  const [local, setLocal] = useState<Set<string> | null>(null)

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

  useEffect(() => {
    let current = true
    window.sathu.getUnpushed(repoId).then(
      (hashes) => current && setLocal(new Set(hashes)),
      (err: unknown) => {
        if (!current) return
        // No marks are better than marks that may be wrong.
        setLocal(null)
        reportError(err)
      }
    )
    return () => {
      current = false
    }
  }, [repoId, upstream, unpushed])

  const mark = (commit: CommitInfo) => local && <PushMark pushed={!local.has(commit.hash)} remote={upstream ?? 'remote'} />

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
                <div className="commit-title">
                  <strong>{commit.message.split('\n')[0] || '(ไม่มีข้อความ)'}</strong>
                  {mark(commit)}
                </div>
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
        <CommitView key={selected.hash} repoId={repoId} commit={selected} mark={mark(selected)} />
      ) : (
        <p className="diff-empty">กดที่ commit เพื่อดูว่าแก้ไฟล์อะไรบ้าง</p>
      )}
    </div>
  )
}

function PushMark({ pushed, remote }: { pushed: boolean; remote: string }) {
  return (
    <span
      className="push-mark"
      data-pushed={pushed}
      title={pushed ? `อยู่บน ${remote} แล้ว` : `commit ในเครื่องแล้ว แต่ยังไม่ได้ push ขึ้น ${remote}`}
    >
      {pushed ? '✓ push แล้ว' : '↑ ยังไม่ push'}
    </span>
  )
}

function CommitView({ repoId, commit, mark }: { repoId: string; commit: CommitInfo; mark: ReactNode }) {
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
        {mark}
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
