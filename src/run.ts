import { x } from 'tinyexec'

export async function runBoth(command: string, args: string[], cwd: string): Promise<{ stdout: string, stderr: string }> {
  const result = await x(command, args, { nodePath: false, nodeOptions: { cwd } })
  if (result.exitCode !== 0)
    throw Object.assign(new Error(`${command} ${args[0]} failed:\n${result.stderr.trim() || result.stdout.trim()}`), { exitCode: result.exitCode })
  return result
}

export async function run(command: string, args: string[], cwd: string): Promise<string> {
  return (await runBoth(command, args, cwd)).stdout.trim()
}
