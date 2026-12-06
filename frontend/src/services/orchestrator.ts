import type { WebContainer } from '@webcontainer/api'
import type { GeneratedAppFiles } from './generateApp'
import { appendPipelineDiagnostic, applyPatchesToCandidate, commitCandidate, diagnosticsKey, formatExhaustedMessage, isCandidateSetupError, MAX_REPAIR_ATTEMPTS, repairAttemptsExhausted, shouldStartAutomaticRepair, validateGeneratedFiles, type CssSnapshot, type Diagnostic, type PipelineDiagnostic, type RepairPatch } from './diagnostics'
import { requestRepairCandidate } from './repairApp'
import { CANDIDATE_MOUNT, mountCandidateProject } from './candidateWorkspace'
import { runProjectChecks, type TestResult } from './testRunner'
import { createProjectTree } from './webContainer'

export type RepairState = 'idle' | 'running' | 'testing' | 'diagnosing' | 'repairing' | 'retesting' | 'passed' | 'failed' | 'cancelled'
export type RepairSnapshot = { state: RepairState; attempt: number; diagnostics: Diagnostic[]; history: PipelineDiagnostic[]; cssSnapshots: CssSnapshot[]; modifiedFiles: string[]; message: string; result?: TestResult }
export type RepairRunOptions = { container: WebContainer; initialFiles: GeneratedAppFiles; signal: AbortSignal; onState: (snapshot: RepairSnapshot) => void; priorFiles?: GeneratedAppFiles | null; automaticRepair?: boolean }

export async function runRepairLoop(options: RepairRunOptions): Promise<{ files: GeneratedAppFiles; snapshot: RepairSnapshot }> {
  const { container, initialFiles, signal, onState } = options
  const lastKnownGood = options.priorFiles ?? null
  let acceptedFiles = initialFiles
  let candidate = initialFiles
  let modifiedFiles: string[] = []
  let snapshot: RepairSnapshot = {
    state: 'running', attempt: 0, diagnostics: [], history: [],
    cssSnapshots: [{ stage: 'generated', attempt: 0, css: initialFiles.css }], modifiedFiles,
    message: 'Starting automated checks.',
  }
  const publish = (next: RepairSnapshot) => { snapshot = next; onState(next) }
  const record = (items: Diagnostic[], attempt: number) => items.reduce((history, item) => appendPipelineDiagnostic(history, item, attempt), snapshot.history)

  try {
    for (let attempt = 0; attempt <= MAX_REPAIR_ATTEMPTS; attempt++) {
      if (signal.aborted) throw new DOMException('Run cancelled.', 'AbortError')
      publish({ ...snapshot, state: attempt === 0 ? 'testing' : 'retesting', attempt, message: attempt === 0 ? 'Installing dependencies and running the production build.' : `Verifying candidate after repair ${attempt}.` })
      let result: TestResult
      try {
        const mounted = await mountCandidateProject(container, candidate, createProjectTree(candidate))
        snapshot = { ...snapshot, cssSnapshots: [...snapshot.cssSnapshots, { stage: 'mounted', attempt, css: mounted.css }] }
        validateGeneratedFiles(candidate)
        result = await runProjectChecks(container, attempt === 0, CANDIDATE_MOUNT)
      } catch (error) {
        if (isCandidateSetupError(error)) {
          const diagnostic: Diagnostic = { phase: 'candidate-setup', severity: 'error', message: error.message }
          snapshot = { ...snapshot, history: record([diagnostic], attempt), diagnostics: [diagnostic], attempt, state: 'failed', message: error.message }
          publish(snapshot)
          return { files: commitCandidate(lastKnownGood ?? acceptedFiles, candidate, false), snapshot }
        }
        const file = error && typeof error === 'object' && 'file' in error ? String(error.file) : undefined
        const line = error && typeof error === 'object' && 'line' in error && typeof error.line === 'number' ? error.line : undefined
        result = { passed: false, diagnostics: [{ phase: 'validation', severity: 'error', message: error instanceof Error ? error.message : 'Generated source validation failed.', ...(file ? { file } : {}), ...(line ? { line } : {}) }], durationMs: 0, phaseFailed: 'validation' }
      }
      snapshot = { ...snapshot, history: record(result.diagnostics, attempt), diagnostics: result.diagnostics, result, state: 'diagnosing', message: result.passed ? 'All automated checks passed.' : `Checks failed during ${result.phaseFailed ?? 'diagnosis'}.` }
      publish(snapshot)
      if (result.passed) {
        acceptedFiles = commitCandidate(acceptedFiles, candidate, true)
        modifiedFiles = [...new Set([...modifiedFiles])]
        publish({ ...snapshot, state: 'passed', modifiedFiles, message: modifiedFiles.length ? `Checks passed after ${modifiedFiles.length} repair${modifiedFiles.length === 1 ? '' : 's'}.` : 'Checks passed with no repairs needed.' })
        return { files: acceptedFiles, snapshot }
      }
      if (repairAttemptsExhausted(attempt)) break
      if (result.diagnostics.some((item) => item.message.startsWith('[dependency]') || item.message.startsWith('[build-tool]'))) break
      if (!diagnosticsKey(result.diagnostics)) break
      if (!shouldStartAutomaticRepair(options.automaticRepair === true)) {
        publish({ ...snapshot, state: 'failed', message: 'Checks failed. The preview and editor remain available. Start auto-repair if you want Synthora to try fixing this candidate.' })
        return { files: candidate, snapshot }
      }

      const repairAttempt = attempt + 1
      publish({ ...snapshot, state: 'repairing', attempt: repairAttempt, message: `Attempt ${repairAttempt} of ${MAX_REPAIR_ATTEMPTS}: requesting a targeted repair.` })
      let patches: RepairPatch[]
      try {
        patches = await requestRepairCandidate(container, result.diagnostics, signal, repairAttempt, (cssSnapshot) => {
          snapshot = { ...snapshot, cssSnapshots: [...snapshot.cssSnapshots, cssSnapshot] }
          publish(snapshot)
        })
      } catch (error) {
        if (signal.aborted || (error instanceof Error && error.name === 'AbortError')) throw error
        if (isCandidateSetupError(error)) {
          const diagnostic: Diagnostic = { phase: 'candidate-setup', severity: 'error', message: error.message }
          snapshot = { ...snapshot, history: record([diagnostic], repairAttempt), diagnostics: [...snapshot.diagnostics, diagnostic], attempt: repairAttempt, state: 'failed', message: error.message }
          publish(snapshot)
          return { files: commitCandidate(lastKnownGood ?? acceptedFiles, candidate, false), snapshot }
        }
        const diagnostic: Diagnostic = { phase: 'repair-request', severity: 'error', message: error instanceof Error ? error.message : 'Repair request failed.' }
        snapshot = { ...snapshot, history: record([diagnostic], repairAttempt), diagnostics: [...snapshot.diagnostics, diagnostic], attempt: repairAttempt, state: 'repairing' }
        continue
      }

      if (!patches.length) {
        const diagnostic: Diagnostic = { phase: 'repair-request', severity: 'error', message: 'Repair returned no patches.' }
        snapshot = { ...snapshot, history: record([diagnostic], repairAttempt), diagnostics: [...snapshot.diagnostics, diagnostic], attempt: repairAttempt }
        continue
      }

      try {
        const nextCandidate = applyPatchesToCandidate(candidate, patches)
        snapshot = { ...snapshot, cssSnapshots: [...snapshot.cssSnapshots, { stage: 'candidate', attempt: repairAttempt, css: nextCandidate.css }] }
        const mounted = await mountCandidateProject(container, nextCandidate, createProjectTree(nextCandidate))
        snapshot = { ...snapshot, cssSnapshots: [...snapshot.cssSnapshots, { stage: 'mounted', attempt: repairAttempt, css: mounted.css }] }
        validateGeneratedFiles(nextCandidate)
        candidate = nextCandidate
        modifiedFiles = [...new Set([...modifiedFiles, ...patches.map((patch) => patch.path)])]
      } catch (error) {
        const diagnostic: Diagnostic = { phase: 'patch-application', severity: 'error', message: error instanceof Error ? error.message : 'Candidate validation or mount failed.' }
        snapshot = { ...snapshot, history: record([diagnostic], repairAttempt), diagnostics: [...snapshot.diagnostics, diagnostic], attempt: repairAttempt }
        if (isCandidateSetupError(error)) {
          publish({ ...snapshot, state: 'failed', message: error.message })
          return { files: commitCandidate(lastKnownGood ?? acceptedFiles, candidate, false), snapshot }
        }
      }
    }

    const finalDiagnostics = snapshot.diagnostics
    publish({ ...snapshot, state: 'failed', message: formatExhaustedMessage(Math.min(snapshot.attempt || MAX_REPAIR_ATTEMPTS, MAX_REPAIR_ATTEMPTS)) })
    return { files: commitCandidate(lastKnownGood ?? acceptedFiles, candidate, false), snapshot: { ...snapshot, diagnostics: finalDiagnostics } }
  } catch (error) {
    const cancelled = signal.aborted || (error instanceof Error && error.name === 'AbortError')
    publish({ ...snapshot, state: cancelled ? 'cancelled' : 'failed', message: cancelled ? 'Automated checks cancelled.' : error instanceof Error ? error.message : 'Automated checks failed unexpectedly.' })
    return { files: commitCandidate(lastKnownGood ?? acceptedFiles, candidate, false), snapshot }
  }
}
