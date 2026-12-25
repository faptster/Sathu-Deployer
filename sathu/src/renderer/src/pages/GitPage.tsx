import { useCallback, useEffect, useRef, useState } from 'react'
import type { ChangedFile, FileDiff, PushResult, RepoInfo, RepoStatus, Result } from '../../../shared/api'
import { ignoreLine, type IgnoreScope } from '../../../shared/ignore'
import { Dialog } from '../Dialog'
import { BranchPicker } from '../git/BranchPicker'
import { DiffView } from '../git/DiffView'
import { FileList } from '../git/FileList'
import { History } from '../git/History'
import { IgnoreDialog } from '../git/IgnoreDialog'
import { PublishDialog } from '../git/PublishDialog'
import { errorText, reportError } from '../notices'
import { folderName } from '../paths'

type Message = { kind: 'done'; text: string } | { kind: 'problem'; text: string; terminal?: boolean }

interface Selection {
  path: string
  staged: boolean
}

export function GitPage({ active, onOpenTerminal }: { active: boolean; onOpenTerminal(repo: RepoInfo): void }) {
  const [repos, setRepos] = useState<RepoInfo[] | null>(null)
  const [repoId, setRepoId] = useState<string | null>(null)
  const repo = repos?.find((item) => item.id === repoId)

  const loadRepos = useCallback(async (): Promise<RepoInfo[]> => {
    const list = await window.sathu.listRepos()
    setRepos(list)
    return list
  }, [])
  useEffect(() => {
    loadRepos().then((list) => setRepoId((current) => current ?? list[0]?.id ?? null), reportError)
  }, [loadRepos])

  const select = async (id: string): Promise<void> => {
    setRepoId(id)
    await window.sathu.touchRepo(id)
  }
  const choose = async (): Promise<void> => {
    const chosen = await window.sathu.chooseRepo()
    if (!chosen) return
    await loadRepos()
    setRepoId(chosen.id)
  }
  const forget = async (id: string): Promise<void> => {
    await window.sathu.forgetRepo(id)
    setRepoId((await loadRepos())[0]?.id ?? null)
  }

  if (!repos) return null
  if (!repo) {
    return (
      <div className="placeholder">
        <h1>Git</h1>
        <p>ยังไม่ได้เปิด repo</p>
        <button type="button" className="primary" onClick={() => void choose().catch(reportError)}>
          เปิด repo
        </button>
      </div>
    )
  }
  return (
    <div className="git-page">
      <div className="repo-bar">
        <select
          aria-label="repo"
          title={repo.path}
          value={repo.id}
          onChange={(event) => void select(event.target.value).catch(reportError)}
        >
          {repos.map(({ id, path }) => (
            <option key={id} value={id}>
              {folderName(path)} — {path}
            </option>
          ))}
        </select>
        <button type="button" className="secondary" onClick={() => void choose().catch(reportError)}>
          เปิด repo
        </button>
        <button type="button" className="secondary" onClick={() => onOpenTerminal(repo)}>
          เปิด terminal
        </button>
        <button
          type="button"
          className="secondary"
          title="โฟลเดอร์และไฟล์ไม่ถูกลบ"
          onClick={() => void forget(repo.id).catch(reportError)}
        >
          เอาออกจากรายการ
        </button>
      </div>
      {/* A key per repo, so nothing of one repo can show up in or be sent to another. */}
      <RepoView key={repo.id} repo={repo} active={active} onOpenTerminal={() => onOpenTerminal(repo)} />
    </div>
  )
}

/** Commit messages that were not used yet, so that looking at another repo does not lose them. */
const drafts = new Map<string, string>()

function RepoView({ repo, active, onOpenTerminal }: { repo: RepoInfo; active: boolean; onOpenTerminal(): void }) {
  const [status, setStatus] = useState<RepoStatus | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [selection, setSelection] = useState<Selection | null>(null)
  const [diff, setDiff] = useState<FileDiff | { problem: string } | null>(null)
  const [draft, setDraft] = useState(drafts.get(repo.id) ?? '')
  const [message, setMessage] = useState<Message | null>(null)
  const [working, setWorking] = useState<string | null>(null)
  const [askPush, setAskPush] = useState(false)
  const [ignoring, setIgnoring] = useState<string | null>(null)
  const [showHistory, setShowHistory] = useState(false)
  const lastRefresh = useRef(0)

  const refresh = useCallback(async (): Promise<void> => {
    const turn = ++lastRefresh.current
    try {
      const next = await window.sathu.getRepoStatus(repo.id)
      if (turn !== lastRefresh.current) return
      setStatus(next)
      setProblem(null)
    } catch (err) {
      if (turn !== lastRefresh.current) return
      setStatus(null)
      setProblem(errorText(err))
    }
  }, [repo.id])

  // Files change outside the app and in its terminals, so look again whenever the user comes back.
  useEffect(() => {
    if (!active) return
    void refresh()
    const onFocus = (): void => void refresh()
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [active, refresh])

  const files = status?.files ?? []
  const stagedFiles = files.filter((file) => file.staged)
  const unstagedFiles = files.filter((file) => file.unstaged)
  const conflicts = files.some((file) => file.unstaged === 'U')

  // A file that was just staged or unstaged stays selected on its new side.
  const inList = (staged: boolean): ChangedFile | undefined =>
    (staged ? stagedFiles : unstagedFiles).find((file) => file.path === selection?.path)
  const staged = selection ? (inList(selection.staged) ? selection.staged : !selection.staged) : false
  const selected = selection ? inList(staged) : undefined

  useEffect(() => {
    if (!selected) {
      setDiff(null)
      return
    }
    let current = true
    const area = staged ? 'staged' : selected.unstaged === '?' ? 'untracked' : 'unstaged'
    // The old path only belongs to the side where the rename is.
    const renamed = ['R', 'C'].includes((staged ? selected.staged : selected.unstaged) ?? '')
    window.sathu
      .getDiff(repo.id, { path: selected.path, origPath: renamed ? selected.origPath : null }, area)
      .then(
        (next) => current && setDiff(next),
        (err: unknown) => current && setDiff({ problem: errorText(err) })
      )
    return () => {
      current = false
    }
    // `selected` is a new object after every refresh, which is when the diff may have changed.
  }, [repo.id, selected, staged])

  const run = async (name: string, action: () => Promise<Message | null>): Promise<void> => {
    setWorking(name)
    setMessage(null)
    try {
      setMessage(await action())
    } catch (err) {
      setMessage({ kind: 'problem', text: errorText(err) })
    }
    await refresh()
    setWorking(null)
  }
  const toMessage = (what: string, result: Result): Message | null =>
    result.ok ? null : { kind: 'problem', text: `${what}ไม่ได้: ${result.message}` }

  const stage = (list: ChangedFile[]): void =>
    void run('กำลัง stage…', async () =>
      toMessage('stage ', await window.sathu.stageFiles(repo.id, list.map((file) => file.path)))
    )
  const unstage = (list: ChangedFile[]): void =>
    void run('กำลัง unstage…', async () => {
      // Both ends of a rename, or the removal of the old name would stay staged.
      const paths = list.flatMap((file) => (file.staged === 'R' ? [file.path, file.origPath!] : [file.path]))
      return toMessage('unstage ', await window.sathu.unstageFiles(repo.id, paths))
    })

  const saveDraft = (text: string): void => {
    setDraft(text)
    drafts.set(repo.id, text)
  }
  const commit = (): void =>
    void run('กำลัง commit…', async () => {
      const result = await window.sathu.commit(repo.id, draft)
      if (!result.ok) return toMessage('commit ', result)
      saveDraft('')
      return { kind: 'done', text: `commit แล้ว: ${draft.trim().split('\n')[0]}` }
    })

  const uncommit = (hash: string): void =>
    void run('กำลังยกเลิก commit…', async () => {
      const result = await window.sathu.uncommit(repo.id, hash)
      if (!result.ok) return toMessage('ยกเลิก commit ', result)
      // Something the user has typed already is worth more than the old message.
      if (!draft.trim()) saveDraft(result.commitMessage)
      return { kind: 'done', text: `ยกเลิก commit แล้ว: ${result.commitMessage.split('\n')[0]} ไฟล์กลับมาอยู่ใน "จะ commit"` }
    })
  const ignore = (path: string, scope: IgnoreScope): void => {
    setIgnoring(null)
    void run('กำลังเพิ่มใน .gitignore…', async () => {
      const result = await window.sathu.ignore(repo.id, path, scope)
      if (!result.ok) return { kind: 'problem', text: result.message }
      return { kind: 'done', text: `เพิ่ม ${ignoreLine(path, scope)} ใน .gitignore แล้ว อย่าลืม commit ไฟล์ .gitignore ด้วย` }
    })
  }
  const fetchRemotes = (): void =>
    void run('กำลัง fetch…', async () => {
      const result = await window.sathu.fetch(repo.id)
      return result.ok ? { kind: 'done', text: 'fetch แล้ว ข้อมูลจาก remote เป็นล่าสุด' } : toMessage('fetch ', result)
    })
  const switchBranch = (name: string, fromOrigin: boolean): void =>
    void run('กำลังสลับ branch…', async () =>
      toMessage('สลับ branch ', await window.sathu.switchBranch(repo.id, name, fromOrigin))
    )
  const createBranch = async (name: string): Promise<Result> => {
    const result = await window.sathu.createBranch(repo.id, name)
    if (result.ok) await refresh()
    return result
  }

  const push = (action: () => Promise<PushResult>): void => {
    setAskPush(false)
    void run('กำลัง push…', async () => {
      const result = await action()
      if (result.ok) return { kind: 'done', text: 'Sathu, pushed 🙏' }
      const terminal = result.reason === 'remote-newer' || result.reason === 'use-terminal'
      return { kind: 'problem', text: terminal ? result.message : `push ไม่ได้: ${result.message}`, terminal }
    })
  }

  if (problem) {
    return (
      <div className="placeholder">
        <p className="problem" role="alert">
          {problem}
        </p>
        <button type="button" className="secondary" onClick={() => void refresh()}>
          ลองอีกครั้ง
        </button>
      </div>
    )
  }
  if (!status) return null

  const { branch, upstream, unpushed, behind, head, hasOrigin } = status
  const busy = working !== null
  const pushBlocked = !branch
    ? 'ไม่ได้อยู่บน branch จึง push ไม่ได้'
    : !head
      ? 'ยังไม่มี commit'
      : upstream && unpushed === 0
        ? 'ไม่มี commit ที่ต้อง push'
        : null

  return (
    <>
      <div className="branch-bar">
        <BranchPicker status={status} busy={busy} onSwitch={switchBranch} onCreate={createBranch} />
        <span>{upstream ? `→ ${upstream}` : hasOrigin ? 'ยังไม่มี upstream' : 'ยังไม่ได้เชื่อม GitHub'}</span>
        <span>ยังไม่ push {unpushed} commit</span>
        {behind > 0 && (
          <span className="behind" title="ดึงมารวมได้ใน terminal ด้วย git pull --rebase">
            ตามหลัง remote {behind} commit
          </span>
        )}
        <span className="git-working" role="status">
          {working}
        </span>
        <button type="button" className="secondary" disabled={busy} onClick={() => void refresh()}>
          รีเฟรช
        </button>
        <button
          type="button"
          className="secondary"
          disabled={busy || (!hasOrigin && !upstream)}
          title="ดึงข้อมูลล่าสุดจาก remote โดยไม่แก้ไฟล์หรือ branch ในเครื่อง"
          onClick={fetchRemotes}
        >
          Fetch
        </button>
        <button
          type="button"
          className="primary"
          disabled={busy || pushBlocked !== null}
          title={pushBlocked ?? undefined}
          onClick={() => (upstream ? push(() => window.sathu.push(repo.id, branch!, false)) : setAskPush(true))}
        >
          Push
        </button>
      </div>
      {message && (
        <div className={message.kind === 'done' ? 'git-done' : 'note-problem'} role={message.kind === 'done' ? 'status' : 'alert'}>
          <span>{message.text}</span>
          {message.kind === 'problem' && message.terminal && (
            <button type="button" className="secondary" onClick={onOpenTerminal}>
              เปิด terminal ที่ repo นี้
            </button>
          )}
          <button type="button" className="secondary" onClick={() => setMessage(null)}>
            ปิด
          </button>
        </div>
      )}
      <div className="git-views">
        <div className="views" role="group" aria-label="มุมมอง">
          <button type="button" aria-pressed={!showHistory} onClick={() => setShowHistory(false)}>
            ไฟล์ที่แก้ ({files.length})
          </button>
          <button type="button" aria-pressed={showHistory} disabled={!head} onClick={() => setShowHistory(true)}>
            ประวัติ commit
          </button>
        </div>
      </div>
      {showHistory && head && <History key={head} repoId={repo.id} upstream={upstream} unpushed={unpushed} />}
      <div className="git-body" hidden={showHistory && head !== null}>
        <aside className="changes">
          <div className="file-groups">
            {files.length === 0 && <p className="hint">ไม่มีไฟล์ที่แก้</p>}
            {conflicts && <p className="hint">มีไฟล์ติด conflict (U) ให้แก้ใน terminal ก่อน จึงจะ commit ได้</p>}
            {stagedFiles.length > 0 && (
              <FileList
                title="จะ commit"
                files={stagedFiles}
                staged
                selectedPath={selected && staged ? selected.path : null}
                busy={busy}
                action="Unstage"
                onSelect={(file) => setSelection({ path: file.path, staged: true })}
                onAction={unstage}
              />
            )}
            {unstagedFiles.length > 0 && (
              <FileList
                title="ยังไม่เลือก"
                files={unstagedFiles}
                staged={false}
                selectedPath={selected && !staged ? selected.path : null}
                busy={busy}
                action="Stage"
                onSelect={(file) => setSelection({ path: file.path, staged: false })}
                onAction={stage}
                onIgnore={(file) => setIgnoring(file.path)}
              />
            )}
          </div>
          <div className="commit-box field">
            <textarea
              aria-label="ข้อความ commit"
              placeholder="ข้อความ commit"
              rows={3}
              value={draft}
              onChange={(event) => saveDraft(event.target.value)}
            />
            <button
              type="button"
              className="primary"
              disabled={busy || !draft.trim() || stagedFiles.length === 0 || conflicts}
              onClick={commit}
            >
              Commit {stagedFiles.length} ไฟล์
            </button>
            {head && unpushed > 0 && (
              <button
                type="button"
                className="secondary"
                disabled={busy}
                title="ไฟล์ไม่หาย กลับมาอยู่ในรายการที่จะ commit"
                onClick={() => uncommit(head)}
              >
                ยกเลิก commit ล่าสุด (uncommit)
              </button>
            )}
          </div>
        </aside>
        <div className="diff-pane" aria-label="diff" role="region">
          {!selected ? (
            <p className="diff-empty">กดชื่อไฟล์เพื่อดู diff</p>
          ) : (
            <>
              <h2>
                {selected.path} {staged ? '(จะ commit)' : ''}
              </h2>
              {diff && ('problem' in diff ? <p className="problem">{diff.problem}</p> : <DiffView diff={diff} />)}
            </>
          )}
        </div>
      </div>
      {ignoring !== null && <IgnoreDialog path={ignoring} onSubmit={ignore} onClose={() => setIgnoring(null)} />}
      {askPush && branch && !hasOrigin && (
        <PublishDialog
          branch={branch}
          folder={folderName(repo.path)}
          onCreate={(name, isPrivate) => push(() => window.sathu.createAndPublish(repo.id, branch, name, isPrivate))}
          onConnect={(url) => push(() => window.sathu.publish(repo.id, branch, url))}
          onClose={() => setAskPush(false)}
        />
      )}
      {askPush && branch && hasOrigin && (
        <Dialog title={`push branch "${branch}" ขึ้น origin ครั้งแรก?`} onClose={() => setAskPush(false)}>
          <p>branch นี้ยังไม่มี upstream แอปจะสร้าง branch ชื่อเดียวกันบน remote และจำไว้ใช้ครั้งต่อไป ด้วยคำสั่ง</p>
          <p className="fingerprint">git push -u origin {branch}</p>
          <div className="actions">
            <button type="button" className="secondary" autoFocus onClick={() => setAskPush(false)}>
              ยกเลิก
            </button>
            <button type="button" className="primary" onClick={() => push(() => window.sathu.push(repo.id, branch, true))}>
              Push
            </button>
          </div>
        </Dialog>
      )}
    </>
  )
}
