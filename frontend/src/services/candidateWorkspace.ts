import type { FileSystemTree, WebContainer } from '@webcontainer/api'
import type { GeneratedAppFiles } from './generateApp'
import { CandidateSetupError, validateMountedCandidate } from './diagnostics.ts'

export const CANDIDATE_MOUNT = '/.synthora-candidate'

export async function mountCandidateProject(container: WebContainer, files: GeneratedAppFiles, tree: FileSystemTree) {
  try {
    await container.mount(tree, { mountPoint: CANDIDATE_MOUNT })
    const sourceEntries = await container.fs.readdir(`${CANDIDATE_MOUNT}/src`, { withFileTypes: true })
    const sourceNames = sourceEntries.filter((entry) => entry.isFile()).map((entry) => entry.name)
    const [mountedApp, mountedCss] = await Promise.all([
      container.fs.readFile(`${CANDIDATE_MOUNT}/src/App.jsx`, 'utf-8'),
      container.fs.readFile(`${CANDIDATE_MOUNT}/src/style.css`, 'utf-8'),
    ])
    validateMountedCandidate(sourceNames, files, { app: mountedApp, css: mountedCss })
    return { app: mountedApp, css: mountedCss }
  } catch (error) {
    if (error instanceof CandidateSetupError) throw error
    throw new CandidateSetupError(error instanceof Error ? error.message : 'Unable to mount generated files.')
  }
}
