import test from 'node:test'
import assert from 'node:assert/strict'
import { appendPipelineDiagnostic, applyPatchesToCandidate, CandidateSetupError, capLog, collectDiagnostics, commitCandidate, formatExhaustedMessage, isCandidateSetupError, MAX_LOG_CHARS_PER_PHASE, MAX_REPAIR_ATTEMPTS, previewFilesAfterCandidate, repairAttemptsExhausted, shouldRetryRepairRequest, shouldStartAutomaticRepair, validateGeneratedFiles, validateMountedCandidate, validatePatches } from '../src/services/diagnostics.ts'
import { CANDIDATE_MOUNT, mountCandidateProject } from '../src/services/candidateWorkspace.ts'

test('warning output is classified as warning and does not become an error', () => {
  const diagnostics = collectDiagnostics('build', 'npm WARN deprecated old-package', 0)
  assert.equal(diagnostics.length, 1)
  assert.equal(diagnostics[0].severity, 'warning')
})

test('nonzero command output becomes an error diagnostic', () => {
  const diagnostics = collectDiagnostics('build', 'src/App.jsx:4: unexpected token', 1)
  assert.equal(diagnostics[0].severity, 'error')
  assert.match(diagnostics[0].message, /unexpected token/i)
})

test('ANSI escapes are stripped and output retains head and tail within cap', () => {
  const capped = capLog(`\u001b[31m${'a'.repeat(MAX_LOG_CHARS_PER_PHASE)}${'z'.repeat(MAX_LOG_CHARS_PER_PHASE)}\u001b[0m`)
  assert.ok(capped.length <= MAX_LOG_CHARS_PER_PHASE)
  assert.ok(capped.startsWith('a'))
  assert.ok(capped.endsWith('z'))
  assert.doesNotMatch(capped, /\u001b/)
})

test('patch validation accepts allowed source replacement', () => {
  const patches = validatePatches([{ path: 'src/App.jsx', action: 'replace', content: 'export default function App() { return null }' }], new Set(['src/App.jsx']))
  assert.equal(patches.length, 1)
})

for (const path of ['../x', '/etc/passwd', 'node_modules/x', 'src/\0x.jsx', 'src/.env']) {
  test(`patch validation rejects unsafe path ${JSON.stringify(path)}`, () => {
    assert.throws(() => validatePatches([{ path, action: 'create', content: 'x' }], new Set()))
  })
}

test('patch validation rejects oversized content atomically', () => {
  assert.throws(() => validatePatches([{ path: 'src/App.jsx', action: 'replace', content: 'x'.repeat(30_001) }], new Set(['src/App.jsx'])))
})

test('generated CSS is parsed and malformed CSS reports its file and line', () => {
  assert.throws(() => validateGeneratedFiles({ app: 'export default function App(){return <main/>}', css: '.card { color: red' }), /src\/style\.css:1/)
})

test('incomplete generated source is rejected before mounting', () => {
  assert.throws(() => validateGeneratedFiles({ app: ' ', css: '.card {}' }), /App\.jsx is empty or incomplete/)
})

test('incomplete JSX is rejected by the source parser', () => {
  assert.throws(() => validateGeneratedFiles({ app: 'export default function App(){ return <main>', css: '.card {}' }), /src\/App\.jsx/)
})

test('minification failures retain full CSS tool diagnostics and classify as build-tool issues', () => {
  const diagnostics = collectDiagnostics('build', 'error during build:\n[vite:css] [lightningcss] Unexpected token\nsrc/style.css:7:3: Unexpected token', 1)
  assert.match(diagnostics[0].message, /^\[build-tool\]/)
  assert.match(diagnostics[0].message, /Unexpected token/)
  assert.equal(diagnostics[0].file, 'src/style.css')
  assert.equal(diagnostics[0].line, 7)
})

test('scratch mount build paths resolve to the generated source path', () => {
  const diagnostics = collectDiagnostics('build', 'error .synthora-candidate/src/style.css:351:1: Unclosed block', 1)
  assert.equal(diagnostics[0].file, 'src/style.css')
  assert.equal(diagnostics[0].line, 351)
  assert.equal(diagnostics[0].column, 1)
})

test('dependency failures are distinguished from source syntax failures', () => {
  assert.match(collectDiagnostics('install', 'npm error ERESOLVE unable to resolve dependency tree', 1)[0].message, /^\[dependency\]/)
  assert.match(collectDiagnostics('build', 'SyntaxError: Unexpected token in src/App.jsx:3', 1)[0].message, /^\[source-syntax\]/)
})

test('repair exhaustion message preserves diagnostics and offers manual correction', () => {
  assert.match(formatExhaustedMessage(3), /3 attempts.*last known-good.*diagnostics.*manually/)
})

test('repair loop exhausts only after the existing three-attempt limit', () => {
  assert.equal(repairAttemptsExhausted(MAX_REPAIR_ATTEMPTS - 1), false)
  assert.equal(repairAttemptsExhausted(MAX_REPAIR_ATTEMPTS), true)
})

test('automatic repair starts only after an explicit request', () => {
  assert.equal(shouldStartAutomaticRepair(false), false)
  assert.equal(shouldStartAutomaticRepair(true), true)
})

test('failed candidate keeps the existing preview files', () => {
  const working = { app: 'working app', css: '.working {}' }
  const failed = { app: 'broken app', css: '.broken {' }
  assert.deepEqual(previewFilesAfterCandidate(working, failed, false), working)
})

test('candidate rollback returns the accepted project after failed verification', () => {
  const accepted = { app: 'accepted', css: '.ok {}' }
  const candidate = { app: 'candidate', css: '.broken {' }
  assert.deepEqual(commitCandidate(accepted, candidate, false), accepted)
  assert.deepEqual(commitCandidate(accepted, candidate, true), candidate)
})

test('repair patches create a separate candidate without mutating accepted files', () => {
  const accepted = { app: 'accepted', css: '.ok {}' }
  const candidate = applyPatchesToCandidate(accepted, [{ path: 'src/style.css', action: 'replace', content: '.repaired {}' }])
  assert.equal(accepted.css, '.ok {}')
  assert.equal(candidate.css, '.repaired {}')
})

test('candidate creation contract includes app, entry, and CSS before validation', () => {
  const files = { app: 'export default function App() { return null }', css: '.card {}' }
  assert.doesNotThrow(() => validateMountedCandidate(['main.jsx', 'App.jsx', 'style.css'], files, files))
})

test('candidate mount waits for nested files and verifies generated CSS before returning', async () => {
  const files = { app: 'candidate app', css: '.candidate { color: red; }' }
  const mountedFiles = new Map()
  let receivedMountPoint = ''
  const container = {
    mount: async (_tree, options) => {
      receivedMountPoint = options.mountPoint
      mountedFiles.set(`${options.mountPoint}/src/main.jsx`, 'entry')
      mountedFiles.set(`${options.mountPoint}/src/App.jsx`, files.app)
      mountedFiles.set(`${options.mountPoint}/src/style.css`, files.css)
    },
    fs: {
      readdir: async () => ['main.jsx', 'App.jsx', 'style.css'].map((name) => ({ name, isFile: () => true })),
      readFile: async (path) => mountedFiles.get(path),
    },
  }
  const result = await mountCandidateProject(container, files, {})
  assert.equal(receivedMountPoint, CANDIDATE_MOUNT)
  assert.equal(result.css, files.css)
})

test('missing candidate CSS becomes a setup error before repair retries', () => {
  assert.throws(() => validateMountedCandidate(['main.jsx', 'App.jsx'], { app: 'app', css: '.card {}' }, { app: 'app' }), CandidateSetupError)
  assert.equal(shouldRetryRepairRequest(new CandidateSetupError('missing src/style.css after mount.')), false)
  assert.equal(isCandidateSetupError(new CandidateSetupError('missing src/style.css after mount.')), true)
})

test('CSS repair candidate contains repaired CSS while preserving the source project', () => {
  const original = { app: 'app', css: '.card {' }
  const repaired = applyPatchesToCandidate(original, [{ path: 'src/style.css', action: 'replace', content: '.card { color: red; }' }])
  assert.equal(original.css, '.card {')
  assert.equal(repaired.css, '.card { color: red; }')
  assert.doesNotThrow(() => validateMountedCandidate(['main.jsx', 'App.jsx', 'style.css'], repaired, repaired))
})

test('candidate setup errors stop retry handling while repair endpoint failures remain retryable', () => {
  assert.equal(shouldRetryRepairRequest(new CandidateSetupError('missing src/style.css after mount.')), false)
  assert.equal(shouldRetryRepairRequest(new Error('repair service unavailable')), true)
})

test('repair and subsequent build errors remain separately in attempt history', () => {
  const first = appendPipelineDiagnostic([], { phase: 'repair-request', severity: 'error', message: 'repair endpoint timed out' }, 1)
  const history = appendPipelineDiagnostic(first, { phase: 'build', severity: 'error', message: 'Unclosed block' }, 1)
  assert.deepEqual(history.map((item) => item.phase), ['repair-request', 'build'])
  assert.match(history[0].message, /timed out/)
  assert.match(history[1].message, /Unclosed block/)
})
