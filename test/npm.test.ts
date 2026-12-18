import type { ChangelogConfig } from 'changelogen'
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { npmPublish } from '../src/npm'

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

it.skipIf(process.platform === 'win32')('rejects failed npm invocations', async () => {
  writeFileSync(join(cwd, 'npm'), '#!/bin/sh\nexit 7\n', { mode: 0o755 })
  await expect(npmPublish({ cwd, publish: { args: ['--dry-run'] } } as ChangelogConfig)).rejects.toMatchObject({ exitCode: 7 })
})

it.skipIf(process.platform === 'win32').each([
  ['2.0.0', 'latest', 'latest'],
  ['2.0.0-rc.1', 'latest', 'next'],
  ['2.0.0-alpha.1', 'canary', 'canary'],
])('publishes %s with configured tag %s under %s', async (newVersion, tag, expected) => {
  writeFileSync(join(cwd, 'npm'), '#!/bin/sh\nprintf "%s\\n" "$@"\n', { mode: 0o755 })
  const config = { cwd, newVersion, publish: { tag } } as ChangelogConfig
  expect(await npmPublish(config)).toBe(`publish\n--tag\n${expected}`)
})
