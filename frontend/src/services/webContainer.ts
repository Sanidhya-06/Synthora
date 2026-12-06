import { WebContainer, type FileSystemTree } from '@webcontainer/api'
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
  return {
    'package.json': {
      file: {
        contents: JSON.stringify({
          name: 'synthora-generated-app',
          private: true,
          version: '1.0.0',
          type: 'module',
          scripts: { dev: 'vite --host 0.0.0.0', build: 'vite build' },
          dependencies: { react: '19.2.8', 'react-dom': '19.2.8' },
          devDependencies: { vite: '8.3.0' },
        }, null, 2),
      },
    },
    'index.html': {
      file: {
        contents: '<!doctype html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>Synthora Preview</title></head><body><div id="root"></div><script type="module" src="/src/main.jsx"></script></body></html>',
      },
    },
    src: {
      directory: {
        'main.jsx': {
          file: {
            contents: "import React from 'react';\nimport { createRoot } from 'react-dom/client';\nimport App from './App.jsx';\nimport './style.css';\n\ncreateRoot(document.getElementById('root')).render(<React.StrictMode><App /></React.StrictMode>);",
          },
        },
        'App.jsx': { file: { contents: files.app } },
        'style.css': { file: { contents: files.css } },
      },
    },
  }
}
