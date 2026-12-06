import type { WebContainer } from '@webcontainer/api'
import { capLog, collectDiagnostics, type Diagnostic } from './diagnostics'

export type TestResult = { passed: boolean; diagnostics: Diagnostic[]; durationMs: number; phaseFailed?: string }

const COMMAND_TIMEOUT_MS = 90_000

async function runCommand(container: WebContainer, phase: string, command: string, args: string[], cwd: string): Promise<{ exitCode: number; output: string }> {
  const process = await container.spawn(command, args, { cwd })
  const chunks: string[] = []
  const reader = process.output.getReader()
  let outputLength = 0
  const collect = async () => {
    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        if (outputLength < 30_000) {
          const chunk = typeof value === 'string' ? value : new TextDecoder().decode(value)
          chunks.push(chunk.slice(0, 30_000 - outputLength))
          outputLength += chunk.length
        }
      }
    } catch { /* process termination closes the stream */ }
  }
  const outputPromise = collect()
  let timeoutId = 0
  const timeout = new Promise<never>((_, reject) => { timeoutId = window.setTimeout(() => reject(new Error(`${phase} timed out after ${COMMAND_TIMEOUT_MS / 1000} seconds.`)), COMMAND_TIMEOUT_MS) })
  try {
    const exitCode = await Promise.race([process.exit, timeout])
    window.clearTimeout(timeoutId)
    await outputPromise
    return { exitCode, output: capLog(chunks.join('')) }
  } catch (error) {
    window.clearTimeout(timeoutId)
    try { process.kill() } catch { /* already stopped */ }
    return { exitCode: 124, output: `${chunks.join('')}\n${error instanceof Error ? error.message : 'Command timed out.'}` }
  }
}

export async function runProjectChecks(container: WebContainer, installNeeded: boolean, cwd = '/'): Promise<TestResult> {
  const startedAt = performance.now()
  const diagnostics: Diagnostic[] = []
  const commands: Array<[string, string, string[]]> = []
  if (installNeeded) commands.push(['install', 'npm', ['install', '--no-audit', '--no-fund']])
  commands.push(['build', 'npm', ['run', 'build']])
  for (const [phase, command, args] of commands) {
    const result = await runCommand(container, phase, command, args, cwd)
    diagnostics.push(...collectDiagnostics(phase, result.output, result.exitCode))
    if (result.exitCode !== 0) return { passed: false, diagnostics, durationMs: Math.round(performance.now() - startedAt), phaseFailed: phase }
  }
  const errors = diagnostics.some((item) => item.severity === 'error')
  return { passed: !errors, diagnostics, durationMs: Math.round(performance.now() - startedAt) }
}
