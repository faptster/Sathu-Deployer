/** What a new line in .gitignore should match. */
export type IgnoreScope = 'file' | 'folder' | 'extension'

/** The ending of a file name such as `.log`, or null. A name like `.env` has none. */
export function extensionOf(path: string): string | null {
  const name = path.slice(path.lastIndexOf('/') + 1)
  const dot = name.lastIndexOf('.')
  return dot > 0 && dot < name.length - 1 ? name.slice(dot) : null
}

/** The line for .gitignore. `path` is relative to the repo, with `/` between folders and none at the end. */
export function ignoreLine(path: string, scope: IgnoreScope): string {
  const escape = (text: string): string => text.replace(/[\\*?[\]]/g, '\\$&').replace(/ $/, '\\ ')
  if (scope === 'extension') return `*${escape(extensionOf(path) ?? '')}`
  // The slash in front keeps files with the same name in other folders out of it.
  return `/${escape(path)}${scope === 'folder' ? '/' : ''}`
}
