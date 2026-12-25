import { randomUUID } from 'node:crypto'
import type { RepoInfo } from '../shared/api'
import { findRepoRoot } from './git'
import { Store } from './store'

function parseRepos(data: unknown): RepoInfo[] {
  if (!Array.isArray(data)) throw new Error('repos must be a list')
  return data.map((item: Record<string, unknown> | null) => {
    const { id, path } = item ?? {}
    if (typeof id !== 'string' || typeof path !== 'string') throw new Error('invalid repo entry')
    return { id, path }
  })
}

/** The repos opened before, the last one first. */
const store = new Store<RepoInfo[]>('repos.json', parseRepos, [])

export const listRepos = (): RepoInfo[] => store.read()

/** The page only knows ids, so it cannot make git run in any other folder. */
export function repoPath(id: string): string {
  const repo = store.read().find((item) => item.id === id)
  if (!repo) throw new Error('ไม่พบ repo นี้ในรายการ')
  return repo.path
}

export async function addRepo(folder: string): Promise<RepoInfo> {
  const path = await findRepoRoot(folder)
  const repos = store.read()
  const repo = repos.find((item) => item.path.toLowerCase() === path.toLowerCase()) ?? { id: randomUUID(), path }
  store.write([repo, ...repos.filter((item) => item !== repo)])
  return repo
}

export function touchRepo(id: string): void {
  const repos = store.read()
  const repo = repos.find((item) => item.id === id)
  if (repo && repo !== repos[0]) store.write([repo, ...repos.filter((item) => item !== repo)])
}

/** Takes the repo off the list. The folder itself stays as it is. */
export function forgetRepo(id: string): void {
  store.write(store.read().filter((item) => item.id !== id))
}
