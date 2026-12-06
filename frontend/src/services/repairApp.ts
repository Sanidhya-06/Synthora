import type { WebContainer } from '@webcontainer/api'
import { CandidateSetupError, MAX_LOG_CHARS_PER_PHASE, validatePatches, type CssSnapshot, type Diagnostic, type RepairPatch } from './diagnostics'
import { CANDIDATE_MOUNT } from './candidateWorkspace'

async function readTextFile(container: WebContainer, path: string) {
  try { return await container.fs.readFile(path, 'utf-8') } catch { return null }
}

async function listSourceFiles(container: WebContainer, mountPoint: string): Promise<string[]> {
  let entries
  try { entries = await container.fs.readdir(`${mountPoint}/src`, { withFileTypes: true }) }
  catch (error) { throw new CandidateSetupError(error instanceof Error ? error.message : `Unable to read ${mountPoint}/src.`) }
  return entries.filter((entry) => entry.isFile()).map((entry) => `src/${entry.name}`).slice(0, 80)
}

export async function requestRepairCandidate(container: WebContainer, diagnostics: Diagnostic[], signal: AbortSignal, attempt: number, onCssSnapshot?: (snapshot: CssSnapshot) => void): Promise<RepairPatch[]> {
  const errors = diagnostics.filter((item) => item.severity === 'error')
  const filePaths = [...new Set(errors.map((item) => item.file).filter((path): path is string => Boolean(path)))]
  if (!filePaths.length) filePaths.push('src/App.jsx')
  const mountPoint = CANDIDATE_MOUNT
  const existingPaths = await listSourceFiles(container, mountPoint)
  const contents = await Promise.all(filePaths.filter((path) => existingPaths.includes(path)).map(async (path) => ({ path, content: (await readTextFile(container, `${mountPoint}/${path}`)) ?? '' })))
  const fileTree = existingPaths.join('\n')
  const response = await fetch('/api/repair/', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify({ diagnostics: errors.map((item) => ({ ...item, message: item.message.slice(0, MAX_LOG_CHARS_PER_PHASE) })), files: contents, fileTree, instruction: 'Fix only the reported errors. Return JSON only: {"patches":[{"path":"src/App.jsx","action":"replace","content":"full file contents"}]}. Preserve unrelated behavior; do not add dependencies.' }),
  })
  const result = await response.json() as { patches?: unknown; error?: string }
  if (!response.ok) throw new Error(result.error ?? `Repair request failed (${response.status}).`)
  const returned = Array.isArray(result.patches) ? result.patches : []
  for (const patch of returned) {
    if (patch && typeof patch === 'object' && 'path' in patch && patch.path === 'src/style.css' && 'content' in patch && typeof patch.content === 'string') {
      onCssSnapshot?.({ stage: 'repair-response', attempt, css: patch.content })
    }
  }
  const patches = validatePatches(result.patches, new Set(existingPaths))
  for (const patch of patches) {
    const prior = await readTextFile(container, `${mountPoint}/${patch.path}`)
    if (patch.action === 'replace' && prior === patch.content) throw new Error('The repair did not change any files.')
  }
  if (signal.aborted) throw new DOMException('Repair cancelled.', 'AbortError')
  return patches
}
