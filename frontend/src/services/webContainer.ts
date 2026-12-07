import { WebContainer, type FileSystemTree } from '@webcontainer/api'
import { SCAFFOLD_FILES } from '../contract/constants.ts'
import type { GeneratedAppFiles } from './generateApp'

let bootPromise: Promise<WebContainer> | null = null

export function bootWebContainer() {
  if (!window.crossOriginIsolated) {
    throw new Error('WebContainers need cross-origin isolation. Restart Synthora with its configured Vite headers.')
  }

  bootPromise ??= WebContainer.boot({ coep: 'require-corp' }).catch((error: unknown) => {
    bootPromise = null
    throw error
  })

  return bootPromise
}

export function createProjectTree(files: GeneratedAppFiles): FileSystemTree {
  const contentsByPath: Record<string, string> = {}
  const addFile = (path: string, contents: string) => {
    if (Object.hasOwn(contentsByPath, path)) {
      throw new Error(`Project file path is defined more than once: ${path}`)
    }
    contentsByPath[path] = contents
  }

  for (const [path, contents] of Object.entries(SCAFFOLD_FILES)) {
    addFile(path, contents)
  }
  addFile('src/App.jsx', files.app)
  addFile('src/style.css', files.css)

  type MutableTree = Record<string, { file: { contents: string } } | { directory: MutableTree }>
  const tree: MutableTree = {}
  for (const [path, contents] of Object.entries(contentsByPath)) {
    const segments = path.split('/')
    const fileName = segments.pop()!
    let directory = tree
    for (const segment of segments) {
      const entry = directory[segment]
      if (entry && !('directory' in entry)) {
        throw new Error(`Project file path conflicts with a directory: ${path}`)
      }
      if (!entry) directory[segment] = { directory: {} }
      directory = (directory[segment] as { directory: MutableTree }).directory
    }
    if (directory[fileName]) throw new Error(`Project file path is defined more than once: ${path}`)
    directory[fileName] = { file: { contents } }
  }

  return tree as FileSystemTree
}
