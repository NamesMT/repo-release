import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import consola from 'consola'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cargoPublish } from '../src/cargo'
import { npmPublish } from '../src/npm'
import { processPackage } from '../src/package'

vi.hoisted(() => {
  globalThis.fetch = () => Promise.reject(new Error('offline'))
})

vi.mock('../src/npm', async importOriginal => ({ ...await importOriginal<typeof import('../src/npm')>(), npmPublish: vi.fn() }))
vi.mock('../src/cargo', async importOriginal => ({ ...await importOriginal<typeof import('../src/cargo')>(), cargoPublish: vi.fn() }))

let root: string
let path: string
function git(...args: string[]): string {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim()
}

function crate(name: string, manifest: string, version = '0.1.0'): void {
  mkdirSync(join(root, name, 'src'), { recursive: true })
  writeFileSync(join(root, name, 'Cargo.toml'), manifest)
  writeFileSync(join(root, name, 'package.json'), JSON.stringify({ name, version, private: true }))
  writeFileSync(join(root, name, 'src/lib.rs'), 'pub fn one() -> u8 { 1 }\n')
}

function commit(): void {
  execFileSync('cargo', ['generate-lockfile', '--offline'], { cwd: root, stdio: 'ignore' })
  git('add', '.')
  git('commit', '-qm', 'feat: add crate')
}

const demo = '[package]\nname = "demo-crate"\nedition = "2021"\nversion = "0.1.0" # kept\ndescription = "Demo"\nlicense = "MIT"\n\n[package.metadata.x]\nversion = "0.1.0"\n'

// Real cargo, without crates.io: nothing here has dependencies outside the workspace.
describe.skipIf(spawnSync('cargo', ['--version']).status !== 0)('rust crates', { timeout: 60_000 }, () => {
  beforeEach(() => {
    vi.clearAllMocks()
    root = mkdtempSync(join(tmpdir(), 'cargo test '))
    path = join(root, 'demo')
    git('init', '-q')
    git('config', 'user.name', 'release[bot]')
    git('config', 'user.email', 'test@example.com')
    writeFileSync(join(root, '.gitignore'), 'target\n')
    writeFileSync(join(root, 'Cargo.toml'), '[workspace]\nmembers = ["demo"]\nresolver = "2"\n')
    crate('demo', demo)
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
    rmSync(root, { recursive: true, force: true })
  })

  it('releases a crate with the version of its package', async () => {
    commit()
    await processPackage({ path, cwd: root, name: 'demo', version: '0.2.0', release: true, publish: true })
    expect(readFileSync(join(path, 'Cargo.toml'), 'utf8')).toBe(demo.replace('"0.1.0" # kept', '"0.2.0" # kept'))
    expect(git('show', 'HEAD:Cargo.lock')).toContain('name = "demo-crate"\nversion = "0.2.0"')
    expect(git('show', '--format=', '--name-only').split('\n').sort()).toEqual(['Cargo.lock', 'demo/CHANGELOG.md', 'demo/Cargo.toml', 'demo/package.json'])
    expect(git('tag')).toBe('demo@0.2.0')
    expect(cargoPublish).toHaveBeenCalledWith(expect.objectContaining({ name: 'demo-crate' }), path)
    expect(npmPublish).not.toHaveBeenCalled()
  })

  it.skipIf(process.platform === 'win32')('uploads the verified crate with the committed lockfile', async () => {
    const { cargoPublish: upload } = await vi.importActual<typeof import('../src/cargo')>('../src/cargo')
    writeFileSync(join(root, 'cargo'), '#!/bin/sh\necho "$@" > args\n', { mode: 0o755 })
    vi.stubEnv('PATH', root)
    await upload({ name: 'demo-crate', version: '0.1.0', manifest: '', lockfile: 'Cargo.lock', shared: [], missing: [] }, path)
    expect(readFileSync(join(path, 'args'), 'utf8')).toBe('publish --package demo-crate --locked --no-verify\n')
  })

  it('bumps a crate without uploading it', async () => {
    commit()
    await processPackage({ path, cwd: root, name: 'demo', release: true })
    expect(git('show', 'HEAD:demo/Cargo.toml')).toContain('version = "0.1.1"')
    expect(cargoPublish).not.toHaveBeenCalled()
  })

  it('lists the upload in a dry run and changes nothing', async () => {
    commit()
    const log = vi.spyOn(consola, 'log').mockImplementation(() => {})
    await processPackage({ path, cwd: root, name: 'demo', version: '0.2.0', release: true, publish: true, dryRun: true })
    expect(log.mock.calls.join('\n')).toContain('- cargo publish demo-crate@0.2.0')
    expect(git('status', '--porcelain')).toBe('')
    expect(cargoPublish).not.toHaveBeenCalled()
  })

  it.each([
    ['CRLF line endings', demo.replaceAll('\n', '\r\n')],
    ['a link at the start of a line', demo.replace('"2021"\n', '"2021"\nkeywords = [\n  "a",\n]\nhomepage = """https://example.com/\\\n[docs](x)"""\n')],
  ])('finds the version with %s', async (_, manifest) => {
    crate('demo', manifest)
    commit()
    await processPackage({ path, cwd: root, name: 'demo', version: '0.2.0', release: true })
    expect(readFileSync(join(path, 'Cargo.toml'), 'utf8')).toBe(manifest.replace('"0.1.0" # kept', '"0.2.0" # kept').replace('"0.1.0"\r\ndesc', '"0.2.0"\r\ndesc'))
  })

  it.each([
    ['has a text that looks like its version', () => crate('demo', demo.replace('name = ', 'documentation = """https://example.com/\\\nversion = "9.9"\n"""\nname = '))],
    ['includes a file that git ignores', () => {
      writeFileSync(join(root, '.gitignore'), 'target\nsecret\n')
      crate('demo', demo.replace('license = "MIT"', 'license = "MIT"\ninclude = ["src", "secret"]'))
      writeFileSync(join(path, 'secret'), '')
    }],
    ['does not build', () => writeFileSync(join(path, 'src/lib.rs'), 'broken')],
    ['breaks another crate of the workspace', () => {
      writeFileSync(join(root, 'Cargo.toml'), '[workspace]\nmembers = ["demo", "user"]\nresolver = "2"\n')
      crate('user', '[package]\nname = "user"\nversion = "0.1.0"\nedition = "2021"\n\n[dependencies]\ndemo-crate = { path = "../demo", version = "0.1.0" }\n')
    }],
  ])('undoes the release of a crate that %s', async (_, prepare) => {
    prepare()
    commit()
    const head = git('rev-parse', 'HEAD')
    await expect(processPackage({ path, cwd: root, name: 'demo', version: '0.2.0', release: true, publish: true })).rejects.toThrow('nothing was released')
    expect(git('rev-parse', 'HEAD')).toBe(head)
    expect(git('status', '--porcelain')).toBe('')
    expect(git('tag')).toBe('')
    expect(cargoPublish).not.toHaveBeenCalled()
  })

  it.each([
    ['versions that differ', () => crate('demo', demo, '0.1.5'), 'Set both to the same version'],
    ['a version shared by the workspace', () => {
      writeFileSync(join(root, 'Cargo.toml'), '[workspace]\nmembers = ["demo"]\n\n[workspace.package]\nversion = "0.1.0"\n')
      crate('demo', '[package]\nname = "demo-crate"\nversion.workspace = true\nedition = "2021"\n')
    }, 'needs a version of its own'],
    ['a crate without a license', () => crate('demo', demo.replace('license = "MIT"\n', '')), 'needs a license'],
  ])('refuses %s', async (_, prepare, message) => {
    prepare()
    commit()
    await expect(processPackage({ path, cwd: root, name: 'demo', version: '0.2.0', release: true, publish: true })).rejects.toThrow(message)
    expect(git('status', '--porcelain')).toBe('')
  })

  it('refuses to publish uncommitted files', async () => {
    commit()
    const config = { path, cwd: root, name: 'demo', version: '0.2.0', release: true }
    for (const [file, publish] of [['demo/src/new.rs', true], ['Cargo.toml', true], ['Cargo.lock', false]] as const) {
      writeFileSync(join(root, file), '# changed\n', { flag: 'a' })
      await expect(processPackage({ ...config, publish })).rejects.toThrow(file)
      git('stash', '-qu')
    }
    expect(git('tag')).toBe('')
  })

  it('publishes the crate before npm', async () => {
    writeFileSync(join(path, 'package.json'), JSON.stringify({ name: 'demo', version: '0.1.0' }))
    commit()
    vi.mocked(npmPublish).mockImplementationOnce(async () => {
      expect(cargoPublish).toHaveBeenCalled()
      return ''
    })
    await processPackage({ path, cwd: root, name: 'demo', version: '0.2.0', release: true, publish: true })
    expect(npmPublish).toHaveBeenCalled()
  })

  it.skipIf(process.platform === 'win32')('leaves a crate alone that is not for a registry', async () => {
    crate('demo', '[package]\nname = "demo-crate"\nversion = "0.0.0"\nedition = "2021"\npublish = false\n')
    commit()
    // It needs no cargo.
    const gitPath = execFileSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim()
    symlinkSync(gitPath, join(root, '.git/git'))
    vi.stubEnv('PATH', join(root, '.git'))
    await processPackage({ path, cwd: root, name: 'demo', version: '0.2.0', release: true, publish: true })
    expect(git('show', 'HEAD:demo/Cargo.toml')).toContain('version = "0.0.0"')
    expect(cargoPublish).not.toHaveBeenCalled()
  })
})
