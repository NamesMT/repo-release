import { existsSync, promises as fsp } from 'node:fs'
import process from 'node:process'
import { bumpVersion, generateMarkDown, loadChangelogConfig, parseCommits } from 'changelogen'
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

  const pkg = await readPackageJSON(changelogenConfig)
  const version = config.version
  if (version !== undefined) {
    if (semver.valid(version) !== version)
      throw new Error(`Invalid version "${version}". Use a version like 1.2.3 or 1.2.3-rc.1`)
    if (pkg.version && !semver.gt(version, pkg.version))
      throw new Error(`${version} is not greater than ${pkg.version}`)

    const tag = `${config.name}@${version}`
    if (config.release && config.tag !== false && git(['tag', '--list', tag], config.cwd).trim())
      throw new Error(`Tag ${tag} already exists`)
  }

  const rawCommits = getGitDiff(
    latestTag,
    'HEAD',
    [config.path],
    config.cwd,
  )
  const commits = parseCommits(rawCommits, changelogenConfig)

  if (config.bump || config.release) {
    const newVersion = await bumpVersion(commits, changelogenConfig)

    if (!newVersion) {
      consola.error('Unable to bump version based on changes.')
      process.exit(1)
    }

    changelogenConfig.newVersion = newVersion
  }

  const markdown = await generateMarkDown(commits, {
    ...changelogenConfig,
    from: latestTag ?? 'main',
  })

  const displayOnly = !config.bump && !config.release
  if (displayOnly) {
    consola.log(`\n\n${markdown}\n\n`)
  }

  // Update changelog file (only when bumping or releasing or when --output is specified as a file)
  if (typeof changelogenConfig.output === 'string' && (config.output || !displayOnly)) {
    let changelogMD: string
    if (existsSync(changelogenConfig.output)) {
      changelogMD = await fsp.readFile(changelogenConfig.output, 'utf8')
    }
    else {
      changelogMD = '# Changelog\n\n'
    }

    const lastEntry = changelogMD.match(/^###?\s+(?:\S.*)?$/m)

    if (lastEntry) {
      changelogMD
        = `${changelogMD.slice(0, lastEntry.index)
        + markdown
        }\n\n${
          changelogMD.slice(lastEntry.index)}`
    }
    else {
      changelogMD += `\n${markdown}\n\n`
    }

    await fsp.writeFile(changelogenConfig.output, changelogMD)
  }

  // Commit and tag changes for release mode
  if (config.release) {
    if (config.commit !== false) {
      const filesToAdd = [changelogenConfig.output, `${config.path}/package.json`].filter(f => f && typeof f === 'string') as string[]
      git(['--literal-pathspecs', 'add', '--', ...filesToAdd], config.cwd)

      const msg = changelogenConfig.templates.commitMessage!.replaceAll('{{newVersion}}', changelogenConfig.newVersion!)
      git(['--literal-pathspecs', 'commit', '--only', '-m', msg, '--', ...filesToAdd], config.cwd)
    }

    const refs = []
    if (config.tag !== false) {
      const msg = changelogenConfig.templates.tagMessage!.replaceAll('{{newVersion}}', changelogenConfig.newVersion!)
      const body = changelogenConfig.templates.tagBody!.replaceAll('{{newVersion}}', changelogenConfig.newVersion!)

      refs.push(`refs/tags/${body}`)
      git(['tag', changelogenConfig.signTags ? '-s' : '-a', '-m', msg, '--', body], config.cwd)
    }

    if (destination) {
      // Disable push.followTags even when enabled in the user's Git config.
      git(['push', '--atomic', '--no-follow-tags', '--', destination.remote, `HEAD:${destination.branch}`, ...refs], config.cwd)
    }

    if ((config.github ?? config.push) && changelogenConfig.repo?.provider === 'github') {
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
