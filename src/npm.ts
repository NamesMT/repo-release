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

  const publishConfig: PackageJson['publishConfig'] & { provenance?: boolean } = pkg.publishConfig ?? {}
  const args = [...config.publish.args || []]

  // npm ignores publishConfig keys that are also given as flags, so carry its values over.
  if (!config.publish.private && !pkg.private) {
    args.push('--access', publishConfig.access ?? 'public')
  }

  // Changelogen defaults to latest, so that value does not tell us the user chose it.
  // Without a tag npm uses latest too, but refuses to move it back to an older version.
  let tag = config.publish.tag === 'latest' ? undefined : config.publish.tag
  tag ||= publishConfig.tag
  const version = config.newVersion ?? pkg.version
  if (version && semver.prerelease(version) && (!tag || tag === 'latest'))
    tag = 'next'
  if (tag)
    args.push('--tag', tag)

  if (
    isCI
    && provider === 'github_actions'
    && process.env.NPM_CONFIG_PROVENANCE !== 'false'
    && publishConfig.provenance !== false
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
