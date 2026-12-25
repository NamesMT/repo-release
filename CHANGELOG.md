# Changelog


## v0.9.0

[compare changes](https://github.com/NamesMT/repo-release/compare/v0.8.0...v0.9.0)

### 🚀 Enhancements

- Release Rust crates to crates.io ([a96f994](https://github.com/NamesMT/repo-release/commit/a96f994))

### 🩹 Fixes

- **deps:** Update pnpm to 10.34.10 ([e6e4956](https://github.com/NamesMT/repo-release/commit/e6e4956))

### 🤖 CI

- Run release tools from the lockfile and pin actions ([1cbb4c3](https://github.com/NamesMT/repo-release/commit/1cbb4c3))
- Pin the actions of the other workflows ([b0ecadf](https://github.com/NamesMT/repo-release/commit/b0ecadf))

### ❤️ Contributors

- Trung Dang ([@NamesMT](https://github.com/NamesMT))

## v0.8.0

[compare changes](https://github.com/NamesMT/repo-release/compare/v0.7.1...v0.8.0)

### 🚀 Enhancements

- Add --dry-run and show the automatic version in previews ([5a97b81](https://github.com/NamesMT/repo-release/commit/5a97b81))

### 🩹 Fixes

- Respect the package's publishConfig when publishing to npm ([62b8599](https://github.com/NamesMT/repo-release/commit/62b8599))
- Refuse empty automatic releases and undo a release that fails locally ([eeada44](https://github.com/NamesMT/repo-release/commit/eeada44))
- Allow a first release of the current package version ([d492811](https://github.com/NamesMT/repo-release/commit/d492811))
- Omit the compare link from a package's first release ([8c9a491](https://github.com/NamesMT/repo-release/commit/8c9a491))
- Refuse a GitHub release for a tag that is not pushed ([e5f764f](https://github.com/NamesMT/repo-release/commit/e5f764f))
- Keep author emails out of changelogs when the GitHub lookup fails ([5e9d1c6](https://github.com/NamesMT/repo-release/commit/5e9d1c6))
- Publish resolved versions for workspace: and catalog: dependencies ([3b72770](https://github.com/NamesMT/repo-release/commit/3b72770))
- Show why npm or pnpm failed ([571052e](https://github.com/NamesMT/repo-release/commit/571052e))
- Suggest the right publish flags after a failed upload ([7de8a48](https://github.com/NamesMT/repo-release/commit/7de8a48))
- Suggest a publish command that works from the tag ([76539bd](https://github.com/NamesMT/repo-release/commit/76539bd))

### 💅 Refactors

- Split a release into plan, prepare and publish steps ([f37fcc3](https://github.com/NamesMT/repo-release/commit/f37fcc3))

### 🏡 Chore

- Remove the TypeDoc workflow and badge, which have no API to document ([4d947db](https://github.com/NamesMT/repo-release/commit/4d947db))
- Remove the release script that bypasses the workflow ([cbed0b2](https://github.com/NamesMT/repo-release/commit/cbed0b2))

### 🤖 CI

- Run release checks on pull requests and main with read-only permissions ([d3797f4](https://github.com/NamesMT/repo-release/commit/d3797f4))

### ❤️ Contributors

- Trung Dang ([@NamesMT](https://github.com/NamesMT))

## v0.7.1

[compare changes](https://github.com/NamesMT/repo-release/compare/v0.7.0...v0.7.1)

### 🩹 Fixes

- Match npm provenance casing and allow verified publish-only retries ([ad849a4](https://github.com/NamesMT/repo-release/commit/ad849a4))
- Stop on GitHub API failures and explain failed npm publishes ([c37ad36](https://github.com/NamesMT/repo-release/commit/c37ad36))

### 🤖 CI

- Allow time for npm indexing and document manual retries ([ceafa66](https://github.com/NamesMT/repo-release/commit/ceafa66))

### ❤️ Contributors

- Trung Dang ([@NamesMT](https://github.com/NamesMT))

## v0.7.0

[compare changes](https://github.com/namesmt/repo-release/compare/v0.6.0...v0.7.0)

### 🩹 Fixes

- Preserve Git metadata and isolate monorepo release commits ([71d6bf1](https://github.com/namesmt/repo-release/commit/71d6bf1))
- Validate requested releases before writes and skip private npm packages ([fa9d9ea](https://github.com/namesmt/repo-release/commit/fa9d9ea))
- Atomically push only the selected release branch and package tag ([0edcf9a](https://github.com/namesmt/repo-release/commit/0edcf9a))
- Pass npm publish arguments literally and respect the caller’s PATH ([d7427cf](https://github.com/namesmt/repo-release/commit/d7427cf))
- Build distribution files for clean npm and pnpm packs ([8043ec3](https://github.com/namesmt/repo-release/commit/8043ec3))
- Limit changelog baselines to reachable package tags ([dafff79](https://github.com/namesmt/repo-release/commit/dafff79))
- Keep release candidates off npm latest and mark GitHub prereleases ([379609f](https://github.com/namesmt/repo-release/commit/379609f))
- ⚠️  Keep GitHub releases local unless pushing or explicitly requested ([01fdc71](https://github.com/namesmt/repo-release/commit/01fdc71))
- Validate packed entry points across npm 11 and 12 ([0b4c178](https://github.com/namesmt/repo-release/commit/0b4c178))

### 🤖 CI

- Validate release contents and publish from a manual workflow ([134e607](https://github.com/namesmt/repo-release/commit/134e607))

#### ⚠️ Breaking Changes

- ⚠️  Keep GitHub releases local unless pushing or explicitly requested ([01fdc71](https://github.com/namesmt/repo-release/commit/01fdc71))

### ❤️ Contributors

- Trung Dang ([@NamesMT](https://github.com/NamesMT))

## v0.6.0

[compare changes](https://github.com/namesmt/repo-release/compare/v0.6.0-20250728-070500-26468da...v0.6.0)

### 🏡 Chore

- Update deps ([48f5fb3](https://github.com/namesmt/repo-release/commit/48f5fb3))

### ❤️ Contributors

- NamesMT ([@NamesMT](https://github.com/NamesMT))

## v0.6.0-20250728-070500-26468da

[compare changes](https://github.com/namesmt/repo-release/compare/v0.6.0-20250728-065526-05a0522...v0.6.0-20250728-070500-26468da)

### 🏡 Chore

- Turn off typedoc ([298c0ce](https://github.com/namesmt/repo-release/commit/298c0ce))
- ⚠️  Change naming due to similar package name ([26468da](https://github.com/namesmt/repo-release/commit/26468da))

#### ⚠️ Breaking Changes

- ⚠️  Change naming due to similar package name ([26468da](https://github.com/namesmt/repo-release/commit/26468da))

### ❤️ Contributors

- NamesMT ([@NamesMT](https://github.com/NamesMT))

## v0.6.0-20250728-065526-05a0522


### 🚀 Enhancements

- Implement changelogen monorepo ([8239d87](https://github.com/namesmt/monorelease/commit/8239d87))
- Add MIT License file ([e239573](https://github.com/namesmt/monorelease/commit/e239573))
- Setup husky and commitlint ([8f78028](https://github.com/namesmt/monorelease/commit/8f78028))
- Setup renovate bot ([6233e95](https://github.com/namesmt/monorelease/commit/6233e95))
- Setup CI workflow ([7443f66](https://github.com/namesmt/monorelease/commit/7443f66))
- Support monorepo package release to GitHub ([e24218f](https://github.com/namesmt/monorelease/commit/e24218f))
- Allow custom version input for package releases ([b5079c2](https://github.com/namesmt/monorelease/commit/b5079c2))
- Add helper function to generate GitHub new release URL ([4ac1e47](https://github.com/namesmt/monorelease/commit/4ac1e47))
- Add `pkg`, `r`, `bump` args ([#4](https://github.com/namesmt/monorelease/pull/4))

### 🩹 Fixes

- Handle initial tag in getGitDiff ([d908d99](https://github.com/namesmt/monorelease/commit/d908d99))
- Git add package.json from correct cwd ([1b30ad4](https://github.com/namesmt/monorelease/commit/1b30ad4))
- Git add package.json from correct path ([7974e8c](https://github.com/namesmt/monorelease/commit/7974e8c))
- Remove 'v' prefix from release version in success message ([cf873b8](https://github.com/namesmt/monorelease/commit/cf873b8))
- Add 'v' prefix to release version for monorepo packages ([47f9bd4](https://github.com/namesmt/monorelease/commit/47f9bd4))
- Generate markdown from main if no previous tag exists ([068d28d](https://github.com/namesmt/monorelease/commit/068d28d))
- Sort tags before selecting latest package tag ([f83b9ea](https://github.com/namesmt/monorelease/commit/f83b9ea))

### 📖 Documentation

- Add README ([2d34751](https://github.com/namesmt/monorelease/commit/2d34751))
- Improve README clarity ([2b7f483](https://github.com/namesmt/monorelease/commit/2b7f483))

### 🏡 Chore

- **release:** V0.1.0 ([093f0b3](https://github.com/namesmt/monorelease/commit/093f0b3))
- **release:** V0.2.0 ([f5fae84](https://github.com/namesmt/monorelease/commit/f5fae84))
- **release:** V0.2.1 ([623e313](https://github.com/namesmt/monorelease/commit/623e313))
- **release:** V0.3.0 ([59cadbf](https://github.com/namesmt/monorelease/commit/59cadbf))
- **release:** V0.4.0 ([62bcce1](https://github.com/namesmt/monorelease/commit/62bcce1))
- **release:** V0.4.1 ([871d67e](https://github.com/namesmt/monorelease/commit/871d67e))
- **release:** V0.4.2 ([b244a88](https://github.com/namesmt/monorelease/commit/b244a88))
- **release:** V0.4.3 ([d233615](https://github.com/namesmt/monorelease/commit/d233615))
- Should throw and exit process when cancelling prompt ([#3](https://github.com/namesmt/monorelease/pull/3))
- **release:** V0.4.4 ([9e25700](https://github.com/namesmt/monorelease/commit/9e25700))
- **release:** V0.5.0 ([35aa128](https://github.com/namesmt/monorelease/commit/35aa128))
- ⚠️  Major modified version (desc) ([05a0522](https://github.com/namesmt/monorelease/commit/05a0522))

#### ⚠️ Breaking Changes

- ⚠️  Major modified version (desc) ([05a0522](https://github.com/namesmt/monorelease/commit/05a0522))

### ❤️ Contributors

- NamesMT ([@NamesMT](https://github.com/NamesMT))
- Hywax <a.hywax@gmail.com>
- Trung Dang ([@NamesMT](https://github.com/NamesMT))

