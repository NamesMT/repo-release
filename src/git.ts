import type { RawGitCommit } from 'changelogen'
import { execFileSync } from 'node:child_process'

export function git(args: string[], cwd?: string): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 })
}

export function getGitDiff(from: string | undefined, to = 'HEAD', includePaths: string[], cwd?: string): RawGitCommit[] {
  // NUL separates both fields and records without reserving any printable text.
  const fields = git([
    '--literal-pathspecs',
    'log',
    '-z',
    '--format=%s%x00%h%x00%an%x00%ae%x00%b',
    from ? `${from}..${to}` : to,
    '--',
    ...includePaths,
  ], cwd).split('\0')

  const commits: RawGitCommit[] = []
  for (let i = 0; i + 4 < fields.length; i += 5) {
    commits.push({
      message: fields[i],
      shortHash: fields[i + 1],
      author: { name: fields[i + 2], email: fields[i + 3] },
      body: fields[i + 4],
    })
  }
  return commits
}
