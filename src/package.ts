import type { ChangelogConfig, GitCommit } from 'changelogen'
import { existsSync, promises as fsp } from 'node:fs'
import { bumpVersion, determineSemverChange, generateMarkDown, loadChangelogConfig, parseCommits } from 'changelogen'
import consola from 'consola'
import semver from 'semver'
import { getGitDiff, git } from './git'
import { githubRelease } from './github'
import { npmPublish, readPackageJSON } from './npm'

export interface ProcessPackageConfig {
  name: string
  path: string
  cwd: string
  commit?: boolean
  tag?: boolean
  push?: boolean
  github?: boolean
  release?: boolean
  bump?: boolean
  output?: boolean
  publish?: boolean
  version?: string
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

function commitAndTag(config: ProcessPackageConfig, changelogenConfig: ChangelogConfig, tag: string, files: string[]): void {
  const fill = (template: string): string => template.replaceAll('{{newVersion}}', changelogenConfig.newVersion!)

  if (config.commit !== false) {
    git(['--literal-pathspecs', 'add', '--', ...files], config.cwd)
    git(['--literal-pathspecs', 'commit', '--only', '-m', fill(changelogenConfig.templates.commitMessage!), '--', ...files], config.cwd)
  }

  if (config.tag !== false)
    git(['tag', changelogenConfig.signTags ? '-s' : '-a', '-m', fill(changelogenConfig.templates.tagMessage!), '--', tag], config.cwd)
}

export async function processPackage(config: ProcessPackageConfig): Promise<void> {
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

  const syncGithub = config.release && (config.github ?? config.push) && changelogenConfig.repo?.provider === 'github'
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

  const rawCommits = getGitDiff(
    latestTag,
    'HEAD',
    [config.path],
    config.cwd,
  )
  const commits = parseCommits(rawCommits, changelogenConfig)

  if (config.bump || config.release) {
    // Without this, repeating a command whose publish step failed would ship an empty patch version.
    if (version === undefined && rawCommits.length === 0)
      throw new Error(`No commits for ${config.name} since ${latestTag ?? 'the start of the history'}. Use -r <version> to release anyway`)

    changelogenConfig.newVersion = version ?? nextVersion(commits, changelogenConfig, pkg.version)
  }

  const tag = `${config.name}@${changelogenConfig.newVersion}`
  if (config.release && config.tag !== false && git(['tag', '--list', tag], config.cwd).trim())
    throw new Error(`Tag ${tag} already exists`)

  const markdown = await generateMarkDown(commits, {
    ...changelogenConfig,
    from: latestTag ?? '',
  })

  const displayOnly = !config.bump && !config.release
  if (displayOnly) {
    consola.log(`\n\n${markdown}\n\n`)
  }

  if (!displayOnly) {
    const files = [changelogenConfig.output, `${config.path}/package.json`].filter(f => typeof f === 'string')
    const restore = await snapshot(files, config.cwd)
    try {
      await bumpVersion(commits, changelogenConfig)
      if (typeof changelogenConfig.output === 'string')
        await writeChangelog(changelogenConfig.output, markdown)

      if (config.release)
        commitAndTag(config, changelogenConfig, tag, files)
    }
    catch (cause) {
      await restore()
      throw new Error(`Could not create ${tag}. The release files were restored and nothing was released.`, { cause })
    }
  }
  else if (config.output && typeof changelogenConfig.output === 'string') {
    await writeChangelog(changelogenConfig.output, markdown)
  }

  if (config.release) {
    if (destination) {
      const refs = [`HEAD:${destination.branch}`]
      if (config.tag !== false)
        refs.push(`refs/tags/${tag}`)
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
        version: `${config.name}@${changelogenConfig.newVersion}`,
        prerelease: Boolean(semver.prerelease(changelogenConfig.newVersion!)),
        body: markdown.split('\n').slice(2).join('\n'),
      })
    }

    if (config.publish && !pkg.private) {
      try {
        await npmPublish(changelogenConfig)
      }
      catch (cause) {
        const spec = `${config.name}@${changelogenConfig.newVersion}`
        throw new Error(`npm publish failed for ${spec}. Check npm view ${spec} version and pending approvals before retrying publication. The version bump has already run.`, { cause })
      }
    }
  }
}
