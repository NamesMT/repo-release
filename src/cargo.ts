import { existsSync, promises as fsp } from 'node:fs'
import { join } from 'pathe'
import { git } from './git'
import { run, runBoth } from './run'

export interface Crate {
  name: string
  version: string
  manifest: string
  /** Only when it is committed: libraries may leave it out. */
  lockfile?: string
  /** Files outside the package that cargo reads for it. */
  shared: string[]
  /** What crates.io would refuse it for. */
  missing: string[]
}

interface CargoPackage {
  name: string
  version: string
  manifest_path: string
  publish: string[] | null
  description: string | null
  license: string | null
  license_file: string | null
  readme: string | null
}

/** The first line of the `[package]` table that sets the key, with what comes before its value. */
function packageKey(key: string): RegExp {
  return new RegExp(String.raw`^(\[package\][^\n]*\n(?:(?![ \t]*\[[^\]\n]*\][ \t]*(?:#[^\n]*|\r)?\n)[^\n]*\n)*?[ \t]*${key}[ \t]*=[ \t]*)("[^"\n]*"|'[^'\n]*'|\w+)`, 'm')
}

async function readPackage(manifest: string, path: string): Promise<{ crate: CargoPackage, root: string }> {
  const metadata = JSON.parse(await run('cargo', ['metadata', '--no-deps', '--format-version', '1'], path)) as { workspace_root: string, packages: CargoPackage[] }
  const real = await fsp.realpath(manifest)
  const paths = await Promise.all(metadata.packages.map(crate => fsp.realpath(crate.manifest_path)))
  const crate = metadata.packages[paths.indexOf(real)]
  if (!crate)
    throw new Error(`cargo metadata does not list ${manifest}`)
  return { crate, root: await fsp.realpath(metadata.workspace_root) }
}

/** The crate in the package's directory, unless its `Cargo.toml` says `publish = false`. */
export async function readCrate(path: string): Promise<Crate | undefined> {
  const manifest = join(path, 'Cargo.toml')
  if (!existsSync(manifest))
    return
  const source = await fsp.readFile(manifest, 'utf8')
  // The root of a workspace may not be a crate itself.
  if (!/^\[package\]/m.test(source))
    return

  const found = await readPackage(manifest, path).catch((error) => {
    // A crate that is not for a registry can be released where cargo is not installed.
    if (error.code !== 'ENOENT' || source.match(packageKey('publish'))?.[2] !== 'false')
      throw error
  })
  if (!found)
    return
  const { crate, root } = found
  if (crate.publish?.length === 0)
    return
  if (!packageKey('version').test(source))
    throw new Error(`${manifest} needs a version of its own. One shared by the Cargo workspace cannot be released per package`)

  const tracked = git(['ls-files', '--', 'Cargo.lock'], root).trim()
  const cratesIo = !crate.publish || crate.publish.includes('crates-io')
  return {
    name: crate.name,
    version: crate.version,
    manifest,
    lockfile: tracked ? join(root, 'Cargo.lock') : undefined,
    shared: [join(root, 'Cargo.toml'), ...[crate.readme, crate.license_file].filter(file => file !== null).map(file => join(path, file))],
    missing: cratesIo
      ? [!crate.description && 'description', !crate.license && !crate.license_file && 'license'].filter(key => typeof key === 'string')
      : [],
  }
}

/** Writes the version to `Cargo.toml`, and to `Cargo.lock` without updating other dependencies. */
export async function bumpCrate(crate: Crate, version: string, path: string): Promise<void> {
  const source = await fsp.readFile(crate.manifest, 'utf8')
  await fsp.writeFile(crate.manifest, source.replace(packageKey('version'), (_, before) => `${before}"${version}"`))
  const written = await readPackage(crate.manifest, path)
  if (written.crate.version !== version)
    throw new Error(`Could not find the version in ${crate.manifest}. Put it right below the crate's name`)
  if (crate.lockfile)
    await run('cargo', ['update', '--workspace'], path)
}

function publishArgs(crate: Crate): string[] {
  return ['publish', '--package', crate.name, ...(crate.lockfile ? ['--locked'] : [])]
}

/** Builds the crate as its users would get it. Needs the release commit, because cargo refuses uncommitted files. */
export async function verifyCrate(crate: Crate, path: string): Promise<void> {
  const { stderr } = await runBoth('cargo', [...publishArgs(crate), '--dry-run'], path)
  // Only a warning in a dry run.
  if (/already exists on/.test(stderr))
    throw new Error(stderr.trim())
}

/** The crate was verified before the release was tagged, so this only uploads it. */
export async function cargoPublish(crate: Crate, path: string): Promise<void> {
  await run('cargo', [...publishArgs(crate), '--no-verify'], path)
}
