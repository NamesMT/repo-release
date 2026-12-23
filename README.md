<div align="center">

<h1>repo-release</h1>

<h3>Release monorepo (sub)projects with ease</h3>
<img src="./branding.svg" alt="Project's branding image" width="320"/>

</div>

# repo-release ![TypeScript heart icon](https://img.shields.io/badge/♡-%23007ACC.svg?logo=typescript&logoColor=white)

[![npm version][npm-version-src]][npm-version-href]
[![npm downloads][npm-downloads-src]][npm-downloads-href]
[![Codecov][codecov-src]][codecov-href]
[![Bundlejs][bundlejs-src]][bundlejs-href]
[![TypeDoc][TypeDoc-src]][TypeDoc-href]

* [repo-release ](#repo-release-)
  * [Overview](#overview)
  * [CLI Usage and Features](#cli-usage-and-features)
  * [License](#license)
  * [Credits](#credits)

## Overview

**repo-release** helps you generate changelogs, bump versions, and publish GitHub releases + npm packages for your monorepo (sub)projects.

## CLI Usage and Features

```bash
npx repo-release [...args]
```

Preview a package changelog without changing files, committing, or tagging. Use `--bump` instead of `-r` to see the automatic version.

```bash
npx repo-release --pkg my-package -r 1.2.3
```

Add `--dry-run` to a release command to run its checks and list what it would commit, push, release and publish. It does not contact the push remote or npm, and does not build the package.

```bash
npx repo-release --pkg my-package --bump --release --push --publish --dry-run
```

- `--pkg <package>` selects a workspace package. Omit it to choose interactively.
- Changelogs start at the highest valid package version tag reachable from the current commit. Fetch the release history and tags in CI before running `repo-release`.
- Contributors without a matching GitHub account are listed by name only. Set `hideAuthorEmail: false` in the package's changelog config to print their commit email.
- `--release` writes the package version and changelog, commits those files and creates a tag. Unrelated staged files stay staged. Without `--push` or `--publish`, the release stays local.
- `--bump` selects the automatic version strategy. It stops when the package has no commits since its last tag, so repeating a command cannot ship an empty version. Use `-r <version>` for an explicit version greater than the current package version; the first release may use the current version. The CLI checks the version and local tag before writing release files.
- `--push` atomically pushes the current branch and its new package tag to the configured push remote when used with `--release`. Other local tags stay local.
- Prerelease versions such as `2.0.0-rc.1` are marked as prereleases on GitHub. npm uses `next` instead of `latest` for them. Set `publish.tag` or the package's `publishConfig.tag` to another channel such as `canary` to override `next`.
- Packages are published with public access unless `publishConfig.access` says otherwise. When releasing an older line, set `publish.tag` or `publishConfig.tag` (e.g. `v1-lts`): npm refuses to move `latest` back to a lower version.
- GitHub release sync defaults to the value of `--push`. Use `--no-github` to push without creating a GitHub release. `--github` without `--push` is refused, because GitHub would create the missing tag on the wrong commit.
- `--publish` publishes to npm when used with `--release`. Private workspace packages skip this step. Configure npm authentication separately.
  In a pnpm workspace, a package whose dependencies use `workspace:` or `catalog:` ranges is packed with `pnpm pack` before the release commit, and npm publishes that tarball with the real versions. This runs `prepublishOnly`, but not the `publish` and `postpublish` scripts. Other packages are published by npm directly. Elsewhere such ranges stop the release.
  Pass each npm option and value as a separate entry in `publish.args`, for example `["--userconfig", "some folder/.npmrc"]`. Values are passed literally. Remove any shell quoting you previously added around paths.

E.g.: for fast shortcut usage, you can create a `repo-release` script at your monorepo root for `npx -y repo-release@latest --release --bump --push --pkg=`, you can then `pnpm run repo-release <pkg-name> --publish` or `npm run repo-release -- <pkg-name> --publish` to release/publish a package in your monorepo.

## If a release stops

If the local commit or tag fails, the version, changelog and commit are undone, so you can fix the cause and run the same command again. If the push fails, the commit and tag stay local and the error shows the `git push` command that finishes it.

Check the remote tag, GitHub release and `npm view <package>@<version> version` before taking action. A registry timeout can happen after npm accepted an upload. Allow time for indexing and check staged approvals.

A GitHub API failure stops the command before npm publication. If the tag already exists, finish any missing GitHub release from that tag and retry only the missing publication from the tagged source. Keep the original version. The CLI never retries a write automatically.

## Releasing

Maintainers can run [Release](https://github.com/NamesMT/repo-release/actions/workflows/release.yml) on `main` with a higher version such as `1.2.3` or `1.2.3-rc.1`. Select **dry-run** to test the build, version bump and release notes without pushing or publishing.

Before the first live run, configure npm trusted publishing for this repository and `release.yml`. The workflow pushes the release commit and tag together, creates the GitHub release and publishes to npm. Prereleases use the `next` tag.

For an interrupted upload, check the exact version on npm and any pending approvals. Once you confirm publication failed, run **Release** on `main` with the existing version and **publish-only**. Combine it with **dry-run** to validate without uploading. Only the workflow and npm repository URL may differ from the tag.

## License

[![License][license-src]][license-href]

## Credits

https://github.com/hywax/changelogen-monorepo - amazing work by @hywax, this package is a fork that is more aligned with my needs/opinions.

<!-- Badges -->

[npm-version-src]: https://img.shields.io/npm/v/repo-release?labelColor=18181B&color=F0DB4F
[npm-version-href]: https://npmjs.com/package/repo-release
[npm-downloads-src]: https://img.shields.io/npm/dm/repo-release?labelColor=18181B&color=F0DB4F
[npm-downloads-href]: https://npmjs.com/package/repo-release
[codecov-src]: https://img.shields.io/codecov/c/gh/namesmt/repo-release/main?labelColor=18181B&color=F0DB4F
[codecov-href]: https://codecov.io/gh/namesmt/repo-release
[license-src]: https://img.shields.io/github/license/namesmt/repo-release.svg?labelColor=18181B&color=F0DB4F
[license-href]: https://github.com/namesmt/repo-release/blob/main/LICENSE
[bundlejs-src]: https://img.shields.io/bundlejs/size/repo-release?labelColor=18181B&color=F0DB4F
[bundlejs-href]: https://bundlejs.com/?q=repo-release
[jsDocs-src]: https://img.shields.io/badge/Check_out-jsDocs.io---?labelColor=18181B&color=F0DB4F
[jsDocs-href]: https://www.jsdocs.io/package/repo-release
[TypeDoc-src]: https://img.shields.io/badge/Check_out-TypeDoc---?labelColor=18181B&color=F0DB4F
[TypeDoc-href]: https://namesmt.github.io/repo-release/
