import type { ChangelogConfig, GitCommit, ResolvedChangelogConfig } from 'changelogen'
import type { PackageJson } from 'pkg-types'
import type { Crate } from './cargo'
import { existsSync, promises as fsp } from 'node:fs'
import { tmpdir } from 'node:os'
import { bumpVersion, determineSemverChange, generateMarkDown, loadChangelogConfig, parseCommits } from 'changelogen'
import consola from 'consola'
import { join } from 'pathe'
import semver from 'semver'
import { bumpCrate, cargoPublish, readCrate, verifyCrate } from './cargo'
import { getGitDiff, git } from './git'
import { githubRelease } from './github'
import { isPnpmWorkspace, npmPublish, npmPublishFlags, pnpmPack, readPackageJSON, workspaceRanges } from './npm'

export interface ProcessPackageConfig {
  name: string
  path: string
  cwd: string
  push?: boolean
  github?: boolean
  release?: boolean
  publish?: boolean
  dryRun?: boolean
  version?: string
}

/** Everything a release does, worked out before anything is written. */
interface ReleasePlan {
  config: ProcessPackageConfig
  changelogenConfig: ResolvedChangelogConfig
  pkg: PackageJson
  commits: GitCommit[]
  tag: string
  markdown: string
  destination?: { remote: string, branch: string }
  syncGithub: boolean
  publish: boolean
  /** The Rust crate in the package's directory, released with the same version. */
  crate?: Crate
  publishCrate: boolean
  /** npm cannot publish this package from its directory, only from a pnpm tarball. */
  pack: boolean
}

function packageLatestVersion(name: string, cwd: string): string | undefined {
  const prefix = `${name}@`
  return git(['tag', '--merged', 'HEAD', '--list', `${prefix}*`], cwd)
    .split('\n')
    .filter(tag => tag.startsWith(prefix) && semver.valid(tag.slice(prefix.length)))
    .sort((a, b) => semver.rcompare(a.slice(prefix.length), b.slice(prefix.length)))[0]
}

function releaseDestination(cwd: string): { remote: string, branch: string } {
  const branch = git(['symbolic-ref', 'HEAD'], cwd).trim()
  const remote = git(['for-each-ref', '--format=%(push:remotename)', branch], cwd).trim()
  if (!remote || remote === '.')
    throw new Error('Configure a push remote for the release branch first')
  return { remote, branch }
}

/** The version changelogen's bumpVersion would pick, without writing it to package.json. */
function nextVersion(commits: GitCommit[], config: ChangelogConfig, current = '0.0.0'): string {
  let type = determineSemverChange(commits, config) ?? 'patch'
  if (current.startsWith('0.'))
    type = type === 'major' ? 'minor' : 'patch'
  const version = semver.inc(current, type)
  if (!version)
    throw new Error(`Unable to bump version "${current}"`)
  return version
}

/** Remembers the release files and HEAD. The returned function puts them back. */
async function snapshot(files: string[], cwd: string): Promise<() => Promise<void>> {
  const head = git(['rev-parse', 'HEAD'], cwd).trim()
  const contents = await Promise.all(files.map(file => existsSync(file) ? fsp.readFile(file) : undefined))
  return async () => {
    // Only ever undo the release commit itself.
    if (git(['rev-parse', 'HEAD'], cwd).trim() !== head && git(['rev-parse', 'HEAD~1'], cwd).trim() === head)
      git(['reset', '-q', '--soft', head], cwd)
    git(['--literal-pathspecs', 'reset', '-q', '--', ...files], cwd)
    await Promise.all(files.map((file, i) => contents[i] ? fsp.writeFile(file, contents[i]) : fsp.rm(file, { force: true })))
  }
}

async function writeChangelog(file: string, markdown: string): Promise<void> {
  let changelogMD = existsSync(file) ? await fsp.readFile(file, 'utf8') : '# Changelog\n\n'

  const lastEntry = changelogMD.match(/^###?\s+(?:\S.*)?$/m)
  if (lastEntry)
    changelogMD = `${changelogMD.slice(0, lastEntry.index)}${markdown}\n\n${changelogMD.slice(lastEntry.index)}`
  else
    changelogMD += `\n${markdown}\n\n`

  await fsp.writeFile(file, changelogMD)
}

async function planRelease(config: ProcessPackageConfig): Promise<ReleasePlan> {
  const destination = config.release && config.push ? releaseDestination(config.cwd) : undefined
  const latestTag = packageLatestVersion(config.name, config.cwd)
  const changelogenConfig = await loadChangelogConfig(config.path, {
    from: latestTag ?? `${config.name}@0.0.0`,
    newVersion: config.version,
    templates: {
      commitMessage: `chore(release): ${config.name}@{{newVersion}}`,
      tagMessage: `${config.name}@{{newVersion}}`,
      tagBody: `${config.name}@{{newVersion}}`,
    },
  })

  // Changelogen prints the raw address of every author it cannot match to a GitHub user.
  changelogenConfig.hideAuthorEmail ??= true

  const syncGithub = Boolean(config.release && (config.github ?? config.push) && changelogenConfig.repo?.provider === 'github')
  // GitHub creates a missing tag itself, on the default branch instead of the release commit.
  if (syncGithub && !config.push)
    throw new Error('--github needs --push, because GitHub can only release a pushed tag')

  const pkg = await readPackageJSON(changelogenConfig)
  const version = config.version
  if (version !== undefined) {
    if (semver.valid(version) !== version)
      throw new Error(`Invalid version "${version}". Use a version like 1.2.3 or 1.2.3-rc.1`)
    // A package without a release may start with the version it already has.
    if (pkg.version && !semver.gt(version, pkg.version) && (latestTag || version !== pkg.version))
      throw new Error(`${version} is not greater than ${pkg.version}`)
  }

  const crate = await readCrate(config.path)
  if (crate && crate.version !== pkg.version)
    throw new Error(`Cargo.toml has version ${crate.version}, but package.json has ${pkg.version}. Set both to the same version first`)
  const publishCrate = Boolean(config.release && config.publish && crate)
  if (publishCrate && crate!.missing.length > 0)
    throw new Error(`crates.io needs a ${crate!.missing.join(' and a ')} in ${crate!.manifest}`)
  if (crate && config.release) {
    // The lockfile becomes part of the release commit. The rest would be uploaded, but not be in the tag.
    const files = [crate.lockfile, ...publishCrate ? [config.path, ...crate.shared] : []].filter(file => typeof file === 'string')
    const changed = files.length > 0 && git(['--literal-pathspecs', 'status', '--porcelain', '--', ...files], config.cwd).trimEnd()
    if (changed)
      throw new Error(`Commit or remove these changes first:\n${changed}`)
  }

  const rawCommits = getGitDiff(
    latestTag,
    'HEAD',
    [config.path],
    config.cwd,
  )
  const commits = parseCommits(rawCommits, changelogenConfig)

  if (version === undefined) {
    // Without this, repeating a command whose publish step failed would ship an empty patch version.
    if (rawCommits.length === 0)
      throw new Error(`No commits for ${config.name} since ${latestTag ?? 'the start of the history'}. Use -r <version> to release anyway`)
    changelogenConfig.newVersion = nextVersion(commits, changelogenConfig, pkg.version)
  }

  const tag = `${config.name}@${changelogenConfig.newVersion}`
  if (config.release && git(['tag', '--list', tag], config.cwd).trim())
    throw new Error(`Tag ${tag} already exists`)

  const markdown = await generateMarkDown(commits, {
    ...changelogenConfig,
    from: latestTag ?? '',
  })

  const publish = Boolean(config.release && config.publish && !pkg.private)
  const ranges = publish ? workspaceRanges(pkg) : []
  if (ranges.length > 0 && !await isPnpmWorkspace(config.path))
    throw new Error(`npm cannot publish ${ranges.join(', ')}. Outside a pnpm workspace, use plain version ranges`)

  return { config, changelogenConfig, pkg, commits, tag, markdown, destination, syncGithub, publish, crate, publishCrate, pack: ranges.length > 0 }
}

/**
 * Writes, packs, commits and tags the release locally, or leaves the repository as it was.
 * Returns the tarball when a pack directory is given.
 */
async function prepareRelease({ config, changelogenConfig, commits, tag, markdown, crate, publishCrate }: ReleasePlan, packDirectory?: string): Promise<string | undefined> {
  const { output, templates, newVersion, signTags } = changelogenConfig
  const fill = (template: string): string => template.replaceAll('{{newVersion}}', newVersion!)
  const files = [output, `${config.path}/package.json`, crate?.manifest, crate?.lockfile].filter(file => typeof file === 'string')
  const restore = await snapshot(files, config.cwd)
  try {
    await bumpVersion(commits, changelogenConfig)
    if (crate)
      await bumpCrate(crate, newVersion!, config.path)
    if (typeof output === 'string')
      await writeChangelog(output, markdown)

    const tarball = packDirectory && await pnpmPack(config.path, packDirectory)

    git(['--literal-pathspecs', 'add', '--', ...files], config.cwd)
    git(['--literal-pathspecs', 'commit', '--only', '-m', fill(templates.commitMessage!), '--', ...files], config.cwd)
    if (crate && publishCrate)
      await verifyCrate(crate, config.path)
    git(['tag', signTags ? '-s' : '-a', '-m', fill(templates.tagMessage!), '--', tag], config.cwd)
    return tarball
  }
  catch (cause) {
    await restore()
    throw new Error(`Could not create ${tag}. The release files were restored and nothing was released.`, { cause })
  }
}

async function publishRelease({ config, changelogenConfig, pkg, tag, markdown, destination, syncGithub, publish, crate, publishCrate }: ReleasePlan, tarball?: string): Promise<void> {
  if (destination) {
    const refs = [`HEAD:${destination.branch}`, `refs/tags/${tag}`]
    try {
      // Disable push.followTags even when enabled in the user's Git config.
      git(['push', '--atomic', '--no-follow-tags', '--', destination.remote, ...refs], config.cwd)
    }
    catch (cause) {
      throw new Error(`Push failed. ${tag} is committed and tagged locally. Do not release again: fix the cause, then run git push --atomic ${destination.remote} ${refs.join(' ')}`, { cause })
    }
  }

  if (syncGithub) {
    await githubRelease(changelogenConfig, {
      version: tag,
      prerelease: Boolean(semver.prerelease(changelogenConfig.newVersion!)),
      body: markdown.split('\n').slice(2).join('\n'),
    })
  }

  // Before npm, whose scripts may write files that cargo would refuse.
  if (crate && publishCrate) {
    try {
      await cargoPublish(crate, config.path)
    }
    catch (cause) {
      throw new Error(`cargo publish failed for ${tag}. Check whether ${crate.name} ${changelogenConfig.newVersion} is on the registry. If not, retry from the tag with cargo publish --package ${crate.name}. The version bump has already run.${publish ? ' Then publish to npm, which has not run.' : ''}`, { cause })
    }
  }

  if (publish) {
    try {
      await npmPublish(changelogenConfig, tarball)
    }
    catch (cause) {
      throw new Error(`npm publish failed for ${tag}. Check npm view ${tag} version and pending approvals before retrying publication. The version bump has already run.${tarball ? ` Retry from the tag with pnpm publish --no-git-checks ${npmPublishFlags(changelogenConfig, pkg).join(' ')}, because npm does not resolve workspace: and catalog: ranges.` : ''}`, { cause })
    }
  }
}

function describePlan({ config, changelogenConfig, pkg, tag, destination, syncGithub, publish, crate, publishCrate, pack }: ReleasePlan): string {
  const prerelease = semver.prerelease(changelogenConfig.newVersion!)
  const steps = [
    `commit ${pkg.version} -> ${changelogenConfig.newVersion} and tag ${tag}`,
    destination && `push the commit and tag to ${destination.remote} ${destination.branch}`,
    syncGithub && `create a GitHub ${prerelease ? 'prerelease' : 'release'} on ${changelogenConfig.repo!.repo}`,
    publishCrate && `cargo publish ${crate!.name}@${changelogenConfig.newVersion}`,
    publish && `npm publish ${npmPublishFlags(changelogenConfig, pkg).join(' ')}${pack ? ' (tarball from pnpm pack)' : ''}`,
    config.publish && !publish && 'skip npm, the package is private',
  ]
  return `Dry run, nothing was changed. This release would:\n${steps.filter(Boolean).map(step => `- ${step}`).join('\n')}`
}

export async function processPackage(config: ProcessPackageConfig): Promise<void> {
  const plan = await planRelease(config)
  if (!config.release || config.dryRun) {
    consola.log(`\n\n${plan.markdown}\n\n`)
    if (config.release)
      consola.log(describePlan(plan))
    return
  }

  const packDirectory = plan.pack ? await fsp.mkdtemp(join(tmpdir(), 'repo-release-')) : undefined
  try {
    const tarball = await prepareRelease(plan, packDirectory)
    await publishRelease(plan, tarball)
  }
  finally {
    if (packDirectory)
      await fsp.rm(packDirectory, { recursive: true, force: true })
  }
}
