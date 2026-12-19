import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { getGitDiff } from '../src/git'
import { githubRelease } from '../src/github'
import { npmPublish } from '../src/npm'
import { processPackage } from '../src/package'

vi.mock('../src/github', () => ({ githubRelease: vi.fn() }))

vi.mock('../src/npm', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/npm')>()
  return { ...actual, npmPublish: vi.fn() }
})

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
  writeFileSync(join(path, 'package.json'), JSON.stringify({ name: 'demo', version: '1.0.0', private: true }))
  git('add', '.')
  git('commit', '-qm', 'fix: update demo')
  // A newer release on a descendant branch already contains this fix.
  const future = git('commit-tree', 'HEAD^{tree}', '-p', 'HEAD', '-m', 'feat: next major')
  git('tag', '-a', 'demo@2.0.0', '-m', 'next major', future)
  writeFileSync(join(root, 'other'), 'unrelated staged change')
  git('add', 'other')
  const config = { path, cwd: root, name: 'demo', version: '1.0.1' }
  await processPackage(config)
  expect(git('status', '--porcelain')).toBe('M  other')
  await processPackage({ ...config, release: true, publish: true })
  expect(git('show', 'HEAD:a package/CHANGELOG.md')).toMatch(/update demo/i)
  expect(npmPublish).not.toHaveBeenCalled()
  expect(githubRelease).not.toHaveBeenCalled()
  expect(git('tag', '--points-at', 'HEAD')).toBe('demo@1.0.1')
  expect(git('diff', '--cached', '--name-only')).toBe('other')
  expect(git('show', '--format=', '--name-only')).toBe('a package/CHANGELOG.md\na package/package.json')
})

it('checks versions and existing tags before changing any files', async () => {
  const path = join(root, 'a package')
  git('remote', 'add', 'origin', 'https://github.com/example/fixture.git')
  git('config', 'user.name', 'release[bot]')
  writeFileSync(join(path, 'package.json'), JSON.stringify({ name: 'demo', version: '1.0.0-rc.2' }))
  git('add', '.')
  git('commit', '-qm', 'fix: prepare next preview')
  const config = { path, cwd: root, name: 'demo', github: false, release: true }
  for (const version of ['1.0.0-rc.01', '1.0.0-rc.2', '0.9.0', '1.0.0']) {
    await expect(processPackage({ ...config, version })).rejects.toThrow(/invalid version|not greater|already exists/i)
    expect(git('status', '--porcelain')).toBe('')
  }
  await processPackage({ ...config, version: '1.0.0-rc.10-hotfix' })
  expect(git('tag', '--points-at', 'HEAD')).toBe('demo@1.0.0-rc.10-hotfix')
})

it('pushes only the release branch and its package tag to the configured remote', async () => {
  git('config', 'user.name', 'release[bot]')
  const path = join(root, 'a package')
  writeFileSync(join(path, 'package.json'), JSON.stringify({ name: 'demo', version: '1.0.0' }))
  git('add', 'a package')
  git('commit', '-qm', 'fix: update demo')

  const remote = join(root, 'release.git')
  git('init', '--bare', '-q', remote)
  git('remote', 'add', 'shipping', remote)
  git('push', '-qu', 'shipping', 'HEAD')
  git('tag', '-a', 'unrelated@2.0.0', '-m', 'unrelated')
  git('config', 'push.followTags', 'true')

  await processPackage({ path, cwd: root, name: 'demo', github: false, version: '1.0.1', release: true, push: true })
  expect(git('--git-dir', remote, 'tag')).toBe('demo@1.0.1')
  expect(git('--git-dir', remote, 'rev-parse', git('symbolic-ref', 'HEAD'))).toBe(git('rev-parse', 'HEAD'))
})

it('does not update the remote branch if the package tag conflicts', async () => {
  git('config', 'user.name', 'release[bot]')
  const path = join(root, 'a package')
  writeFileSync(join(path, 'package.json'), JSON.stringify({ name: 'demo', version: '1.0.0' }))
  git('add', 'a package')
  git('commit', '-qm', 'fix: update demo')
  const before = git('rev-parse', 'HEAD')
  const branch = git('symbolic-ref', 'HEAD')
  const remote = join(root, 'release.git')
  git('init', '--bare', '-q', remote)
  git('remote', 'add', 'origin', remote)
  git('push', '-qu', 'origin', 'HEAD')
  git('--git-dir', remote, 'tag', 'demo@1.0.1', before)

  await expect(processPackage({ path, cwd: root, name: 'demo', github: false, version: '1.0.1', release: true, push: true })).rejects.toThrow()
  expect(git('rev-parse', 'HEAD')).not.toBe(before)
  expect(git('--git-dir', remote, 'rev-parse', branch)).toBe(before)
  expect(git('--git-dir', remote, 'rev-parse', 'demo@1.0.1')).toBe(before)
})

it.each([
  [true, undefined, 1],
  [true, false, 0],
  [false, true, 1],
  [false, undefined, 0],
] as const)('controls GitHub sync for push=%s and github=%s', async (push, github, expected) => {
  vi.mocked(githubRelease).mockClear()
  git('config', 'user.name', 'release[bot]')
  const path = join(root, 'a package')
  const repository = 'https://github.com/example/fixture.git'
  writeFileSync(join(path, 'package.json'), JSON.stringify({ name: 'demo', version: '1.0.0', repository }))
  git('add', 'a package')
  git('commit', '-qm', 'fix: update demo')
  const remote = join(root, 'release.git')
  git('init', '--bare', '-q', remote)
  git('remote', 'add', 'origin', repository)
  git('remote', 'set-url', '--push', 'origin', remote)
  git('push', '-qu', 'origin', 'HEAD')
  await processPackage({ path, cwd: root, name: 'demo', github, push, version: '1.0.1', release: true })
  expect(githubRelease).toHaveBeenCalledTimes(expected)
})

it.each(['github', 'npm'])('stops at a failed %s step without replaying the release', async (step) => {
  vi.clearAllMocks()
  git('config', 'user.name', 'release[bot]')
  git('remote', 'add', 'origin', 'https://github.com/example/fixture.git')
  const path = join(root, 'a package')
  writeFileSync(join(path, 'package.json'), JSON.stringify({ name: 'demo', version: '1.0.0' }))
  git('add', 'a package')
  git('commit', '-qm', 'fix: update demo')
  if (step === 'github')
    vi.mocked(githubRelease).mockRejectedValueOnce(new Error('GitHub unavailable'))
  else
    vi.mocked(npmPublish).mockRejectedValueOnce(new Error('timeout'))
  const result = processPackage({ path, cwd: root, name: 'demo', version: '1.0.1', release: true, github: true, publish: true })
  await expect(result).rejects.toThrow(step === 'github' ? 'GitHub unavailable' : 'npm view demo@1.0.1 version')
  expect(npmPublish).toHaveBeenCalledTimes(step === 'github' ? 0 : 1)
  expect(git('tag', '--points-at', 'HEAD')).toBe('demo@1.0.1')
})
