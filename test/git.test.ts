import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import consola from 'consola'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { getGitDiff } from '../src/git'
import { githubRelease } from '../src/github'
import { npmPublish } from '../src/npm'
import { processPackage } from '../src/package'

// Changelogen keeps the fetch it finds on import and uses it to look up commit authors.
vi.hoisted(() => {
  globalThis.fetch = () => Promise.reject(new Error('offline'))
})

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

  await expect(processPackage({ path, cwd: root, name: 'demo', github: false, version: '1.0.1', release: true, push: true })).rejects.toThrow('committed and tagged locally')
  expect(git('rev-parse', 'HEAD')).not.toBe(before)
  expect(git('--git-dir', remote, 'rev-parse', branch)).toBe(before)
  expect(git('--git-dir', remote, 'rev-parse', 'demo@1.0.1')).toBe(before)
})

it.each([
  [true, undefined, 1],
  [true, false, 0],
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
  const remote = join(root, 'release.git')
  git('init', '--bare', '-q', remote)
  git('remote', 'add', 'origin', remote)
  const path = join(root, 'a package')
  writeFileSync(join(path, 'package.json'), JSON.stringify({ name: 'demo', version: '1.0.0', repository: 'example/fixture' }))
  git('add', 'a package')
  git('commit', '-qm', 'fix: update demo')
  git('push', '-qu', 'origin', 'HEAD')
  if (step === 'github')
    vi.mocked(githubRelease).mockRejectedValueOnce(new Error('GitHub unavailable'))
  else
    vi.mocked(npmPublish).mockRejectedValueOnce(new Error('timeout'))
  const result = processPackage({ path, cwd: root, name: 'demo', version: '1.0.1', release: true, push: true, publish: true })
  await expect(result).rejects.toThrow(step === 'github' ? 'GitHub unavailable' : 'npm view demo@1.0.1 version')
  expect(npmPublish).toHaveBeenCalledTimes(step === 'github' ? 0 : 1)
  expect(git('tag', '--points-at', 'HEAD')).toBe('demo@1.0.1')
})

it('refuses an automatic release when the package has no new commits', async () => {
  git('config', 'user.name', 'release[bot]')
  const path = join(root, 'a package')
  writeFileSync(join(path, 'package.json'), JSON.stringify({ name: 'demo', version: '1.0.0', private: true }))
  git('add', 'a package')
  git('commit', '-qm', 'fix: update demo')
  const config = { path, cwd: root, name: 'demo', release: true }
  await processPackage(config)
  expect(git('tag', '--points-at', 'HEAD')).toBe('demo@1.0.1')
  await expect(processPackage(config)).rejects.toThrow('No commits for demo since demo@1.0.1')
  expect(git('tag', '--points-at', 'HEAD')).toBe('demo@1.0.1')
  expect(git('status', '--porcelain')).toBe('')
  // An explicit version is a decision to release anyway.
  await processPackage({ ...config, version: '1.0.2' })
  expect(git('tag', '--points-at', 'HEAD')).toBe('demo@1.0.2')
})

it('checks the tag of an automatic version before changing any files', async () => {
  git('config', 'user.name', 'release[bot]')
  const path = join(root, 'a package')
  writeFileSync(join(path, 'package.json'), JSON.stringify({ name: 'demo', version: '1.0.0', private: true }))
  git('add', 'a package')
  git('commit', '-qm', 'fix: update demo')
  const head = git('rev-parse', 'HEAD')
  git('tag', 'demo@1.0.1', git('commit-tree', 'HEAD^{tree}', '-m', 'released from another branch'))
  await expect(processPackage({ path, cwd: root, name: 'demo', release: true })).rejects.toThrow('demo@1.0.1 already exists')
  expect(git('rev-parse', 'HEAD')).toBe(head)
  expect(git('status', '--porcelain')).toBe('')
})

it.each([
  ['commit', 'commit.gpgSign', undefined],
  ['tag', 'tag.gpgSign', undefined],
  ['commit', 'commit.gpgSign', '# Changelog\n\n## demo@1.0.0\n'],
  ['tag', 'tag.gpgSign', '# Changelog\n\n## demo@1.0.0\n'],
])('leaves nothing behind when the release %s fails', async (_step, setting, changelog) => {
  git('config', 'user.name', 'release[bot]')
  const path = join(root, 'a package')
  const manifest = join(path, 'package.json')
  writeFileSync(manifest, JSON.stringify({ name: 'demo', version: '1.0.0', private: true }))
  if (changelog)
    writeFileSync(join(path, 'CHANGELOG.md'), changelog)
  git('add', 'a package')
  git('commit', '-qm', 'fix: update demo')
  // A repository with a single commit has no parent to compare with.
  git('update-ref', 'HEAD', git('commit-tree', 'HEAD^{tree}', '-m', 'fix: update demo'))
  const head = git('rev-parse', 'HEAD')
  const before = readFileSync(manifest, 'utf8')
  writeFileSync(join(root, 'other'), 'unrelated staged change')
  git('add', 'other')
  git('config', 'gpg.program', 'false')
  git('config', setting, 'true')

  const config = { path, cwd: root, name: 'demo', release: true }
  await expect(processPackage(config)).rejects.toThrow('nothing was released')
  expect(git('rev-parse', 'HEAD')).toBe(head)
  expect(readFileSync(manifest, 'utf8')).toBe(before)
  expect(existsSync(join(path, 'CHANGELOG.md'))).toBe(Boolean(changelog))
  expect(git('status', '--porcelain')).toBe('M  other')
  expect(git('tag')).toBe('demo@1.0.0')

  // The same command works once the cause is fixed.
  git('config', setting, 'false')
  await processPackage(config)
  expect(git('tag', '--points-at', 'HEAD')).toBe('demo@1.0.1')
})

it('releases the current version of a package that has no release yet', async () => {
  git('config', 'user.name', 'release[bot]')
  git('tag', '-d', 'demo@1.0.0')
  const path = join(root, 'a package')
  writeFileSync(join(path, 'package.json'), JSON.stringify({ name: 'demo', version: '0.1.0', private: true, repository: 'example/fixture' }))
  git('add', 'a package')
  git('commit', '-qm', 'feat: add demo')
  const config = { path, cwd: root, name: 'demo', version: '0.1.0', release: true }
  await processPackage(config)
  expect(git('tag', '--points-at', 'HEAD')).toBe('demo@0.1.0')
  await expect(processPackage(config)).rejects.toThrow('not greater')
  // There is no earlier release to compare with.
  expect(git('show', 'HEAD:a package/CHANGELOG.md')).not.toContain('compare changes')
})

it('refuses a GitHub release for a tag that is not pushed', async () => {
  vi.mocked(githubRelease).mockClear()
  git('config', 'user.name', 'release[bot]')
  const path = join(root, 'a package')
  writeFileSync(join(path, 'package.json'), JSON.stringify({ name: 'demo', version: '1.0.0', repository: 'example/fixture' }))
  git('add', 'a package')
  git('commit', '-qm', 'fix: update demo')
  const head = git('rev-parse', 'HEAD')
  const config = { path, cwd: root, name: 'demo', version: '1.0.1', github: true }
  await expect(processPackage({ ...config, release: true })).rejects.toThrow('--github needs --push')
  expect(git('rev-parse', 'HEAD')).toBe(head)
  expect(githubRelease).not.toHaveBeenCalled()
  await processPackage(config)
})

it.each([
  [undefined, '- Test | User\n'],
  [false, '- Test | User <test@example.com>\n'],
])('credits an author GitHub does not know with hideAuthorEmail %s', async (hideAuthorEmail, expected) => {
  const path = join(root, 'a package')
  writeFileSync(join(path, 'package.json'), JSON.stringify({ name: 'demo', version: '1.0.0', private: true, changelog: { hideAuthorEmail } }))
  git('add', 'a package')
  git('commit', '-qm', 'fix: update demo')
  await processPackage({ path, cwd: root, name: 'demo', release: true })
  expect(git('show', 'HEAD:a package/CHANGELOG.md')).toContain(expected.trim())
  expect(git('show', 'HEAD:a package/CHANGELOG.md').includes('test@example.com')).toBe(hideAuthorEmail === false)
})

function pnpmWorkspaceFixture(prepublishOnly = 'echo built > built.txt'): string {
  git('config', 'user.name', 'release[bot]')
  const path = join(root, 'a package')
  writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'root', private: true }))
  writeFileSync(join(root, 'pnpm-workspace.yaml'), 'packages:\n  - a package\n  - dep\ncatalog:\n  semver: ^7.0.0\n')
  mkdirSync(join(root, 'dep'))
  writeFileSync(join(root, 'dep', 'package.json'), JSON.stringify({ name: 'dep', version: '2.3.4' }))
  writeFileSync(join(path, 'package.json'), JSON.stringify({
    name: 'demo',
    version: '1.0.0',
    scripts: { prepublishOnly },
    dependencies: { dep: 'workspace:^', semver: 'catalog:' },
  }))
  git('add', '.')
  git('commit', '-qm', 'fix: update demo')
  return path
}

it('publishes a pnpm tarball when npm could not resolve the dependency ranges', { timeout: 60_000 }, async () => {
  const path = pnpmWorkspaceFixture()
  mkdirSync(join(path, 'node_modules'))
  symlinkSync(join(root, 'dep'), join(path, 'node_modules', 'dep'), 'junction')
  let tarball = ''
  let manifest: any
  vi.mocked(npmPublish).mockReset().mockImplementationOnce(async (_config, file) => {
    tarball = file!
    manifest = JSON.parse(execFileSync('tar', ['-xOzf', tarball, 'package/package.json'], { encoding: 'utf8' }))
    expect(execFileSync('tar', ['-tzf', tarball], { encoding: 'utf8' })).toContain('package/built.txt')
    return ''
  })
  await processPackage({ path, cwd: root, name: 'demo', release: true, publish: true })
  expect(manifest).toMatchObject({ version: '1.0.1', dependencies: { dep: '^2.3.4', semver: '^7.0.0' } })
  expect(existsSync(tarball)).toBe(false)
})

it('does not release a package that cannot be packed', { timeout: 60_000 }, async () => {
  vi.mocked(npmPublish).mockReset()
  const path = pnpmWorkspaceFixture('exit 1')
  const head = git('rev-parse', 'HEAD')
  const config = { path, cwd: root, name: 'demo', release: true, publish: true }
  await expect(processPackage(config)).rejects.toThrow('nothing was released')
  git('rm', '-q', 'pnpm-workspace.yaml')
  await expect(processPackage(config)).rejects.toThrow('dep@workspace:^')
  expect(git('rev-parse', 'HEAD')).toBe(head)
  expect(git('diff', '--name-only')).toBe('')
  expect(npmPublish).not.toHaveBeenCalled()
})

it('shows an automatic version and every step without writing anything', async () => {
  vi.mocked(npmPublish).mockReset()
  vi.mocked(githubRelease).mockClear()
  git('config', 'user.name', 'release[bot]')
  const path = join(root, 'a package')
  const remote = join(root, 'release.git')
  git('init', '--bare', '-q', remote)
  git('remote', 'add', 'origin', remote)
  writeFileSync(join(path, 'package.json'), JSON.stringify({ name: 'demo', version: '1.0.0', repository: 'example/fixture' }))
  git('add', 'a package')
  git('commit', '-qm', 'feat: update demo')
  git('push', '-qu', 'origin', 'HEAD')
  const refs = git('for-each-ref')
  const log = vi.spyOn(consola, 'log').mockImplementation(() => {})
  const config = { path, cwd: root, name: 'demo' }

  await processPackage(config)
  expect(log.mock.lastCall![0]).toContain('## demo@1.1.0')

  await processPackage({ ...config, version: '2.0.0-rc.1', release: true, push: true, publish: true, dryRun: true })
  const output = log.mock.calls.flat().join('\n')
  expect(output).toContain('## demo@2.0.0-rc.1')
  expect(output).toContain(`to origin ${git('symbolic-ref', 'HEAD')}`)
  expect(output).toContain('prerelease on example/fixture')
  expect(output).toContain('npm publish --access public --tag next')
  log.mockRestore()

  // The same checks as a real release.
  git('tag', 'demo@1.1.0', git('commit-tree', 'HEAD^{tree}', '-m', 'released from another branch'))
  await expect(processPackage({ ...config, version: '1.1.0', release: true, dryRun: true })).rejects.toThrow('already exists')
  git('tag', '-d', 'demo@1.1.0')
  expect(git('for-each-ref')).toBe(refs)
  expect(git('status', '--porcelain', 'a package')).toBe('')
  expect(githubRelease).not.toHaveBeenCalled()
  expect(npmPublish).not.toHaveBeenCalled()
})
