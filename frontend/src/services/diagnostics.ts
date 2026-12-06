export type Diagnostic = {
  phase: string
  severity: 'error' | 'warning'
  message: string
  file?: string
  line?: number
  column?: number
  stack?: string
}

export type PipelineDiagnostic = Diagnostic & { id: number; attempt: number }
export type CssSnapshot = { stage: 'generated' | 'repair-response' | 'candidate' | 'mounted'; attempt: number; css: string }
export type GeneratedFiles = { app: string; css: string }

export class CandidateSetupError extends Error {
  constructor(message: string) {
    super(`Candidate workspace setup failed: ${message}`)
    this.name = 'CandidateSetupError'
  }
}

export function validateMountedCandidate(sourceNames: string[], expected: GeneratedFiles, mounted: { app?: string; css?: string }) {
  for (const name of ['main.jsx', 'App.jsx', 'style.css']) {
    if (!sourceNames.includes(name)) throw new CandidateSetupError(`missing src/${name} after mount.`)
  }
  if (mounted.app !== expected.app) throw new CandidateSetupError('src/App.jsx does not match the generated candidate.')
  if (mounted.css !== expected.css) throw new CandidateSetupError('src/style.css does not match the generated candidate.')
}

export function shouldRetryRepairRequest(error: unknown) {
  return !(error instanceof CandidateSetupError)
}

export function isCandidateSetupError(error: unknown): error is CandidateSetupError {
  return error instanceof CandidateSetupError
}

export function appendPipelineDiagnostic(history: PipelineDiagnostic[], diagnostic: Diagnostic, attempt: number): PipelineDiagnostic[] {
  return [...history, { ...diagnostic, id: history.length + 1, attempt }]
}

export function commitCandidate<T>(previous: T, candidate: T, passed: boolean): T {
  return passed ? candidate : previous
}

export function previewFilesAfterCandidate(previous: { app: string; css: string } | null, candidate: { app: string; css: string }, passed: boolean) {
  return commitCandidate(previous, candidate, passed)
}

export function applyPatchesToCandidate<T extends { app: string; css: string }>(current: T, patches: RepairPatch[]): T {
  const updated = new Map(patches.map((patch) => [patch.path, patch.content]))
  return { ...current, app: updated.get('src/App.jsx') ?? current.app, css: updated.get('src/style.css') ?? current.css }
}

export const MAX_LOG_CHARS_PER_PHASE = 9_000
export const MAX_PATCH_FILES = 3
export const MAX_PATCH_CHARS = 30_000
export const MAX_REPAIR_ATTEMPTS = 3

export function repairAttemptsExhausted(attempt: number) {
  return attempt >= MAX_REPAIR_ATTEMPTS
}

export function shouldStartAutomaticRepair(explicitlyRequested: boolean) {
  return explicitlyRequested
}

export function formatExhaustedMessage(attempts: number) {
  return `Automatic repair stopped after ${attempts} attempt${attempts === 1 ? '' : 's'}. The last known-good project has been restored. Review the diagnostics and fix the reported file manually.`
}

export function validateGeneratedFiles(files: { app: string; css: string }) {
  if (typeof files.app !== 'string' || !files.app.trim()) throw new Error('Generated src/App.jsx is empty or incomplete.')
  if (typeof files.css !== 'string' || !files.css.trim()) throw new Error('Generated src/style.css is empty or incomplete.')
  try {
    parse(files.app, { sourceType: 'module', plugins: ['jsx'] })
  } catch (error) {
    const issue = error as { message?: string; loc?: { line: number; column: number } }
    throw Object.assign(new Error(`src/App.jsx${issue.loc ? `:${issue.loc.line}:${issue.loc.column + 1}` : ''}: ${issue.message ?? 'Invalid JavaScript/JSX syntax.'}`), { file: 'src/App.jsx', line: issue.loc?.line })
  }
  try {
    postcss.parse(files.css, { from: 'src/style.css' })
  } catch (error) {
    const issue = error as { message?: string; line?: number; column?: number }
    throw Object.assign(new Error(`src/style.css${issue.line ? `:${issue.line}:${issue.column ?? 1}` : ''}: ${issue.message ?? 'Invalid CSS syntax.'}`), { file: 'src/style.css', line: issue.line })
  }
}

const ANSI_ESCAPE = new RegExp(`${String.fromCharCode(27)}\\[[0-?]*[ -/]*[@-~]`, 'g')

export function capLog(text: string, cap = MAX_LOG_CHARS_PER_PHASE) {
  const clean = text.replace(ANSI_ESCAPE, '')
  if (clean.length <= cap) return clean
  const half = Math.floor((cap - 40) / 2)
  return `${clean.slice(0, half)}\n… log truncated …\n${clean.slice(-half)}`
}

export function collectDiagnostics(phase: string, output: string, exitCode: number): Diagnostic[] {
  const normalized = capLog(output)
  const diagnostics: Diagnostic[] = []
  if (exitCode !== 0) {
    const location = normalized.match(/([A-Za-z0-9_./-]+\.(?:jsx?|tsx?|css)):(\d+)(?::(\d+))?/)
    const dependencyFailure = /ERESOLVE|ENOTFOUND|ECONN|network|peer dep|unsupported engine|failed to resolve|cannot find package/i.test(normalized)
    const toolFailure = /lightningcss|postcss|vite|esbuild|failed to minify|css minif/i.test(normalized)
    const syntaxFailure = /syntaxerror|unexpected token|unclosed|unterminated|expected .+|missing \)/i.test(normalized)
    const kind = dependencyFailure ? 'dependency' : toolFailure ? 'build-tool' : syntaxFailure ? 'source-syntax' : 'build'
    const reportedPath = location?.[1].replace(/\\/g, '/')
    const sourcePathIndex = reportedPath?.lastIndexOf('src/') ?? -1
    const file = reportedPath ? sourcePathIndex >= 0 ? reportedPath.slice(sourcePathIndex) : `src/${reportedPath}` : undefined
    diagnostics.push({ phase, severity: 'error', message: `[${kind}] ${normalized || `${phase} exited with code ${exitCode}`}`.slice(0, MAX_LOG_CHARS_PER_PHASE), ...(file ? { file, line: Number(location?.[2]), ...(location?.[3] ? { column: Number(location[3]) } : {}) } : {}) })
  }
  const seen = new Set<string>()
  for (const line of normalized.split('\n')) {
    if (/\b(warn|warning|deprecated|peer dep)/i.test(line)) {
      const message = line.trim().slice(0, 600)
      if (message && !seen.has(message)) {
        seen.add(message)
        diagnostics.push({ phase, severity: 'warning', message })
      }
    }
  }
  return diagnostics
}

export function diagnosticsKey(diagnostics: Diagnostic[]) {
  return diagnostics.filter((item) => item.severity === 'error').map((item) => `${item.phase}:${item.message}`).sort().join('\n')
}

export type RepairPatch = { path: string; action: 'replace' | 'create'; content: string }

export function validatePatches(raw: unknown, existingPaths: Set<string>): RepairPatch[] {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_PATCH_FILES) throw new Error(`A repair must contain 1 to ${MAX_PATCH_FILES} patches.`)
  const targets = new Set<string>()
  const patches = raw.map((item): RepairPatch => {
    if (!item || typeof item !== 'object') throw new Error('Malformed repair patch.')
    const patch = item as Record<string, unknown>
    if (typeof patch.path !== 'string' || typeof patch.content !== 'string' || !patch.content.trim() || !['replace', 'create'].includes(String(patch.action))) throw new Error('Malformed or empty repair patch.')
    const path = patch.path
    if (path.includes('\0') || path.includes('\\') || path.startsWith('/') || /^[a-z]:/i.test(path) || path.split('/').some((part) => part === '..' || part === '.' || part.startsWith('.')) || /(^|\/)(node_modules|package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml)(\/|$)/i.test(path)) throw new Error(`Unsafe repair path: ${path}`)
    if (!/^(src\/(App\.jsx|style\.css)|src\/[A-Za-z0-9_-]+\.(jsx|js|css))$/.test(path)) throw new Error(`Repair path is outside the allowed source files: ${path}`)
    if (targets.has(path)) throw new Error(`Duplicate repair path: ${path}`)
    targets.add(path)
    if (patch.action === 'replace' && !existingPaths.has(path)) throw new Error(`Cannot replace missing file: ${path}`)
    if (patch.action === 'create' && existingPaths.has(path)) throw new Error(`Cannot create an existing file: ${path}`)
    return { path, action: patch.action as RepairPatch['action'], content: patch.content }
  })
  if (patches.reduce((sum, patch) => sum + patch.content.length, 0) > MAX_PATCH_CHARS) throw new Error('Repair patches exceed the size limit.')
  return patches
}
import postcss from 'postcss'
import { parse } from '@babel/parser'
