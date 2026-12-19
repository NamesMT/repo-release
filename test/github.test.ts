import type { ResolvedChangelogConfig } from 'changelogen'
import { createGithubRelease, getGithubReleaseByTag, updateGithubRelease } from 'changelogen'
import { expect, it, vi } from 'vitest'
import { syncGithubRelease } from '../src/github'

vi.mock('changelogen', () => ({
  getGithubReleaseByTag: vi.fn(),
  createGithubRelease: vi.fn(),
  updateGithubRelease: vi.fn(),
  resolveGithubToken: vi.fn(),
}))

const config = {
  tokens: { github: 'fixture' },
  repo: { domain: 'github.com', repo: 'example/demo' },
} as ResolvedChangelogConfig
const release = { version: '@scope/demo@2.0.0-rc.1', body: 'Fix A & B', prerelease: true }

it('marks new and updated releases as prereleases', async () => {
  vi.mocked(getGithubReleaseByTag).mockRejectedValueOnce({ statusCode: 404 }).mockResolvedValueOnce({ id: '123', tag_name: release.version })
  vi.mocked(createGithubRelease).mockResolvedValue({ id: '123' })
  vi.mocked(updateGithubRelease).mockResolvedValue({ id: '123' })
  await syncGithubRelease(config, release)
  await syncGithubRelease(config, release)
  const payload = { tag_name: release.version, name: release.version, body: release.body, prerelease: true }
  expect(createGithubRelease).toHaveBeenCalledWith(config, payload)
  expect(updateGithubRelease).toHaveBeenCalledWith(config, '123', payload)
})

it('preserves scoped tags and notes in the manual release link', async () => {
  const result = await syncGithubRelease({ ...config, tokens: {} }, release)
  if (result.status !== 'manual')
    throw new Error('Expected a manual release')
  const params = new URL(result.url).searchParams
  expect(params.get('tag')).toBe(release.version)
  expect(params.get('body')).toBe(release.body)
  expect(params.get('prerelease')).toBe('1')
})

it.each([401, 403, 429, 503])('does not create a release after a %i lookup failure', async (statusCode) => {
  vi.clearAllMocks()
  vi.mocked(getGithubReleaseByTag).mockRejectedValueOnce({ statusCode })
  await expect(syncGithubRelease(config, release)).rejects.toMatchObject({ statusCode })
  expect(createGithubRelease).not.toHaveBeenCalled()
  expect(updateGithubRelease).not.toHaveBeenCalled()
})
