import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { getGitDiff } from '../src/git'
import { processPackage } from '../src/package'

let root: string
function git(...args: string[]): string {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim()
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'release test '))
  git('init', '-q')
  git('config', 'user.name', 'Test | User')
  git('config', 'user.email', 'test@example.com')
  mkdirSync(join(root, 'a package'))
  writeFileSync(join(root, 'a package', 'file'), 'first')
  git('add', '.')
  git('commit', '-qm', 'feat: accept x | y', '-m', 'Notes\n----\nBREAKING CHANGE: input')
  git('tag', 'demo@1.0.0')
  writeFileSync(join(root, 'other'), 'second')
  git('add', '.')
  git('commit', '-qm', 'fix: unrelated')
})

afterEach(() => rmSync(root, { recursive: true, force: true }))

it('keeps delimiters in commit metadata and restricts history to the package', () => {
  const commits = getGitDiff(undefined, 'HEAD', [join(root, 'a package')], root)
  expect(commits).toHaveLength(1)
  expect(commits[0]).toMatchObject({
    message: 'feat: accept x | y',
    shortHash: git('rev-parse', '--short', 'demo@1.0.0'),
    author: { name: 'Test | User', email: 'test@example.com' },
  })
  expect(commits[0].body).toContain('----\nBREAKING CHANGE: input')
  expect(getGitDiff('demo@1.0.0', 'HEAD', ['a package'], root)).toEqual([])
})

it('releases only selected files and ignores malformed tags', async () => {
  // Changelogen skips network author lookups for bot commits.
  git('config', 'user.name', 'release[bot]')
  const path = join(root, 'a package')
  git('remote', 'add', 'origin', 'https://github.com/example/fixture.git')
  git('tag', 'demo@preview')
  writeFileSync(join(path, 'package.json'), JSON.stringify({ name: 'demo', version: '1.0.0' }))
  git('add', '.')
  git('commit', '-qm', 'fix: update demo')
  writeFileSync(join(root, 'other'), 'unrelated staged change')
  git('add', 'other')
  const config = { path, cwd: root, name: 'demo', github: false, version: '1.0.1' }
  await processPackage(config)
  expect(git('status', '--porcelain')).toBe('M  other')
  await processPackage({ ...config, release: true })
  expect(git('tag', '--points-at', 'HEAD')).toBe('demo@1.0.1')
  expect(git('diff', '--cached', '--name-only')).toBe('other')
  expect(git('show', '--format=', '--name-only')).toBe('a package/CHANGELOG.md\na package/package.json')
})
