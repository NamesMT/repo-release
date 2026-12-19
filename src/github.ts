import type { GithubRelease, ResolvedChangelogConfig } from 'changelogen'
import { createGithubRelease, getGithubReleaseByTag, resolveGithubToken, updateGithubRelease } from 'changelogen'
import consola from 'consola'
import { colors } from 'consola/utils'
import { isCI } from 'std-env'

interface Release {
  version: string
  body: string
  prerelease: boolean
}

export async function syncGithubRelease(
  config: ResolvedChangelogConfig,
  release: Release,
): Promise<{ status: 'manual', url: string } | { status: 'created' | 'updated', id: string }> {
  const ghRelease: GithubRelease = {
    tag_name: release.version,
    name: release.version,
    body: release.body,
    prerelease: release.prerelease,
  }

  if (!config.tokens.github) {
    return {
      status: 'manual',
      url: githubNewReleaseURL(config, release),
    }
  }

  const current = await getGithubReleaseByTag(config, release.version).catch((error) => {
    // Authentication and transport failures tell us nothing about whether a release exists.
    if (error?.statusCode !== 404 && error?.status !== 404)
      throw error
  })
  const saved = current
    ? await updateGithubRelease(config, current.id!, ghRelease)
    : await createGithubRelease(config, ghRelease)
  return { status: current ? 'updated' : 'created', id: saved.id }
}

export function githubNewReleaseURL(
  config: ResolvedChangelogConfig,
  release: Release,
): string {
  const query = new URLSearchParams({ tag: release.version, title: release.version, body: release.body })
  if (release.prerelease)
    query.set('prerelease', '1')
  return `https://${config.repo.domain}/${config.repo.repo}/releases/new?${query}`
}

export async function githubRelease(
  config: ResolvedChangelogConfig,
  release: Release,
): Promise<void> {
  if (!config.tokens.github) {
    config.tokens.github = await resolveGithubToken(config).catch(
      () => undefined,
    )
  }

  release = {
    ...release,
    body: release.body.replaceAll(/\(\[(@.+)\]\(.+\)\)/g, '($1)'),
  }

  const result = await syncGithubRelease(config, release)
  if (result.status === 'manual') {
    if (isCI)
      throw new Error(`Missing GitHub credentials for ${release.version}. Set GITHUB_TOKEN or use --no-github.`)
    const open = await import('open').then(r => r.default)

    await open(result.url)
      .then(() => {
        consola.info(`Followup in the browser to manually create the release.`)
      })
      .catch(() => {
        consola.info(
          `Open this link to manually create a release: \n${
            colors.underline(colors.cyan(result.url))
          }\n`,
        )
      })
  }
  else {
    consola.success(
      `Synced ${colors.cyan(`${release.version}`)} to Github releases!`,
    )
  }
}
