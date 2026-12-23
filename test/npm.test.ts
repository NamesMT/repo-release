import type { ChangelogConfig } from 'changelogen'
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { npmPublish } from '../src/npm'

vi.mock('std-env', () => ({ isCI: true, provider: 'github_actions' }))

let cwd: string
beforeEach(() => {
  cwd = mkdtempSync(join(realpathSync(tmpdir()), 'npm fixture '))
  writeFileSync(join(cwd, 'package.json'), JSON.stringify({ name: 'fixture', private: true }))
  vi.stubEnv('PATH', cwd)
  vi.stubEnv('NPM_CONFIG_PROVENANCE', 'false')
})

afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(cwd, { recursive: true, force: true })
})

it.skipIf(process.platform === 'win32')('passes npm each configured argument literally', async () => {
  writeFileSync(join(cwd, 'npm'), '#!/bin/sh\npwd\nprintf "%s\\n" "$@"\n', { mode: 0o755 })
  const args = ['--dry-run', '--userconfig', 'some folder/$HOME.npmrc']
  const config = { cwd, publish: { args, tag: 'next' } } as ChangelogConfig
  expect(await npmPublish(config)).toBe([cwd, 'publish', ...args, '--tag', 'next'].join('\n'))
})

it.skipIf(process.platform === 'win32')('publishes a given tarball', async () => {
  writeFileSync(join(cwd, 'npm'), '#!/bin/sh\nprintf "%s\\n" "$@"\n', { mode: 0o755 })
  expect(await npmPublish({ cwd, publish: {} } as ChangelogConfig, '/some folder/demo.tgz')).toBe('publish\n/some folder/demo.tgz')
})

it.skipIf(process.platform === 'win32')('rejects failed npm invocations', async () => {
  writeFileSync(join(cwd, 'npm'), '#!/bin/sh\necho "npm error code ENEEDAUTH" >&2\nexit 7\n', { mode: 0o755 })
  const result = npmPublish({ cwd, publish: { args: ['--dry-run'] } } as ChangelogConfig)
  await expect(result).rejects.toMatchObject({ exitCode: 7, message: expect.stringContaining('ENEEDAUTH') })
})

it.skipIf(process.platform === 'win32').each([
  // An explicit latest would switch off npm's refusal to move that tag back to an older version.
  ['2.0.0', 'latest', undefined, []],
  ['2.0.0', 'latest', 'v2-lts', ['--tag', 'v2-lts']],
  ['2.0.0-rc.1', 'latest', undefined, ['--tag', 'next']],
  ['2.0.0-rc.1', 'latest', 'beta', ['--tag', 'beta']],
  ['2.0.0-alpha.1', 'canary', 'beta', ['--tag', 'canary']],
])('publishes %s with configured tag %s and publishConfig.tag %s using %j', async (newVersion, tag, packageTag, expected) => {
  writeFileSync(join(cwd, 'npm'), '#!/bin/sh\nprintf "%s\\n" "$@"\n', { mode: 0o755 })
  writeFileSync(join(cwd, 'package.json'), JSON.stringify({ name: 'fixture', private: true, publishConfig: { tag: packageTag } }))
  const config = { cwd, newVersion, publish: { tag } } as ChangelogConfig
  expect(await npmPublish(config)).toBe(['publish', ...expected].join('\n'))
})

it.skipIf(process.platform === 'win32').each([
  [undefined, 'public'],
  ['restricted', 'restricted'],
])('publishes a package with publishConfig.access %s as %s', async (access, expected) => {
  writeFileSync(join(cwd, 'npm'), '#!/bin/sh\nprintf "%s\\n" "$@"\n', { mode: 0o755 })
  writeFileSync(join(cwd, 'package.json'), JSON.stringify({ name: '@fixture/demo', version: '1.0.0', publishConfig: { access } }))
  expect(await npmPublish({ cwd, publish: {} } as ChangelogConfig)).toBe(`publish\n--access\n${expected}`)
})

it.skipIf(process.platform === 'win32').each([
  [undefined, ['--provenance']],
  [false, []],
])('publishes from GitHub Actions with publishConfig.provenance %s using %j', async (provenance, expected) => {
  vi.stubEnv('NPM_CONFIG_PROVENANCE', undefined)
  writeFileSync(join(cwd, 'npm'), '#!/bin/sh\nprintf "%s\\n" "$@"\n', { mode: 0o755 })
  writeFileSync(join(cwd, 'package.json'), JSON.stringify({ name: 'fixture', private: true, publishConfig: { provenance } }))
  expect(await npmPublish({ cwd, publish: {} } as ChangelogConfig)).toBe(['publish', ...expected].join('\n'))
})
