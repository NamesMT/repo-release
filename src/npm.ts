import type { ChangelogConfig } from 'changelogen'
import type { PackageJson } from 'pkg-types'
import { promises as fsp } from 'node:fs'
import process from 'node:process'
import { join, resolve } from 'pathe'
import {
  readPackageJSON as _readPackageJSON,
  findNearestFile,
} from 'pkg-types'
import semver from 'semver'
import { isCI, provider } from 'std-env'
import { x } from 'tinyexec'

export function readPackageJSON(config: ChangelogConfig): Promise<PackageJson> {
  const path = resolve(config.cwd, 'package.json')

  return _readPackageJSON(path)
}

async function run(command: string, args: string[], cwd: string): Promise<string> {
  const result = await x(command, args, { nodePath: false, nodeOptions: { cwd } })
  if (result.exitCode !== 0)
    throw Object.assign(new Error(`${command} ${args[0]} failed:\n${result.stderr.trim() || result.stdout.trim()}`), { exitCode: result.exitCode })
  return result.stdout.trim()
}

/** Dependencies whose ranges only the workspace's package manager can resolve. npm would publish them as they are. */
export function workspaceRanges(pkg: PackageJson): string[] {
  return [pkg.dependencies, pkg.peerDependencies, pkg.optionalDependencies]
    .flatMap(dependencies => Object.entries(dependencies ?? {}))
    .filter(([, range]) => /^(?:workspace|catalog):/.test(range))
    .map(([name, range]) => `${name}@${range}`)
}

export async function isPnpmWorkspace(path: string): Promise<boolean> {
  return findNearestFile('pnpm-workspace.yaml', { startingFrom: path }).then(() => true, () => false)
}

/** Packs into the given empty directory. Unlike npm, pnpm replaces workspace: and catalog: ranges. */
export async function pnpmPack(cwd: string, directory: string): Promise<string> {
  // Neither pnpm pack nor npm publish runs this script when a tarball is published.
  await run('pnpm', ['run', '--if-present', 'prepublishOnly'], cwd)
  await run('pnpm', ['pack', '--pack-destination', directory], cwd)
  const [tarball] = await fsp.readdir(directory)
  return join(directory, tarball)
}

/** The npm publish flags that follow from the package and its version. */
export function npmPublishFlags(config: ChangelogConfig, pkg: PackageJson): string[] {
  const publishConfig: PackageJson['publishConfig'] & { provenance?: boolean } = pkg.publishConfig ?? {}
  const args: string[] = []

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

  return args
}

export async function npmPublish(config: ChangelogConfig, tarball?: string): Promise<string> {
  const args = [...config.publish.args || [], ...npmPublishFlags(config, await readPackageJSON(config))]
  return run('npm', ['publish', ...(tarball ? [tarball] : []), ...args], config.cwd)
}
