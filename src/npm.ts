import type { ChangelogConfig } from 'changelogen'
import type { PackageJson } from 'pkg-types'
import process from 'node:process'
import { resolve } from 'pathe'
import {
  readPackageJSON as _readPackageJSON,
} from 'pkg-types'
import semver from 'semver'
import { isCI, provider } from 'std-env'
import { x } from 'tinyexec'

export function readPackageJSON(config: ChangelogConfig): Promise<PackageJson> {
  const path = resolve(config.cwd, 'package.json')

  return _readPackageJSON(path)
}

export async function npmPublish(config: ChangelogConfig): Promise<string> {
  const pkg = await readPackageJSON(config)

  const args = [...config.publish.args || []]

  if (!config.publish.private && !pkg.private) {
    args.push('--access', 'public')
  }

  // Changelogen defaults to latest, including for release candidates.
  const version = config.newVersion ?? pkg.version
  let tag = config.publish.tag
  if (version && semver.prerelease(version) && (!tag || tag === 'latest'))
    tag = 'next'
  if (tag)
    args.push('--tag', tag)

  if (
    isCI
    && provider === 'github_actions'
    && process.env.NPM_CONFIG_PROVENANCE !== 'false'
  ) {
    args.push('--provenance')
  }

  const result = await x('npm', ['publish', ...args], {
    nodePath: false,
    nodeOptions: { cwd: config.cwd },
    throwOnError: true,
  })
  return result.stdout.trim()
}
