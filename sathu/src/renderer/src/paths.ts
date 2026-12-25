/** Works for both `C:\a\b` and `a/b`. */
export const folderName = (path: string): string => path.split(/[\\/]/).findLast(Boolean) ?? path
