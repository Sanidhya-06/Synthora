import { useEffect, useRef, useState } from 'react'
import type { WebContainer, WebContainerProcess } from '@webcontainer/api'
import type { GeneratedAppFiles } from '../../services/generateApp'
import { bootWebContainer, createProjectTree } from '../../services/webContainer'

type PreviewStatus = 'idle' | 'booting' | 'installing' | 'starting' | 'ready' | 'error'

type PreviewPanelProps = {
  files: GeneratedAppFiles | null
  generationError: string | null
}

async function installDependencies(container: WebContainer) {
  const install = await container.spawn('npm', ['install'])
  void install.output.pipeTo(new WritableStream()).catch(() => {})
  const exitCode = await install.exit
  if (exitCode !== 0) throw new Error(`Dependency installation exited with code ${exitCode}.`)
}

async function startDevServer(container: WebContainer, processRef: { current: WebContainerProcess | null }) {
  const serverReady = new Promise<string>((resolve, reject) => {
    let unsubscribe = () => {}
    const timeout = window.setTimeout(() => {
      unsubscribe()
      reject(new Error('The generated app server did not start in time.'))
    }, 120_000)
    unsubscribe = container.on('server-ready', (_port, url) => {
      window.clearTimeout(timeout)
      unsubscribe()
      resolve(url)
    })
  })

  const process = await container.spawn('npm', ['run', 'dev'])
  processRef.current = process
  void process.output.pipeTo(new WritableStream()).catch(() => {})
  return serverReady
}

export function PreviewPanel({ files, generationError }: PreviewPanelProps) {
  const installPromiseRef = useRef<Promise<void> | null>(null)
  const serverPromiseRef = useRef<Promise<string> | null>(null)
  const serverProcessRef = useRef<WebContainerProcess | null>(null)
  const [runtimeStatus, setRuntimeStatus] = useState<PreviewStatus>('idle')
  const [serverUrl, setServerUrl] = useState<string | null>(null)
  const [runtimeError, setRuntimeError] = useState<string | null>(null)

  useEffect(() => {
    if (!files) {
      return
    }

    const generatedFiles = files
    let current = true
    const updateStatus = (nextStatus: PreviewStatus) => {
      if (current) setRuntimeStatus(nextStatus)
    }

    async function runPreview() {
      setRuntimeError(null)
      setServerUrl(null)
      updateStatus('booting')

      const container = await bootWebContainer()
      if (!current) return
      await container.mount(createProjectTree(generatedFiles))

      if (!installPromiseRef.current) {
        installPromiseRef.current = installDependencies(container).catch((error: unknown) => {
          installPromiseRef.current = null
          throw error
        })
      }

      if (!serverProcessRef.current) {
        updateStatus('installing')
        await installPromiseRef.current
      }
      if (!current) return

      if (!serverPromiseRef.current) {
        updateStatus('starting')
        serverPromiseRef.current = startDevServer(container, serverProcessRef).catch((error: unknown) => {
          serverPromiseRef.current = null
          serverProcessRef.current = null
          throw error
        })
      }

      const url = await serverPromiseRef.current
      if (!current) return
      setServerUrl(url)
      updateStatus('ready')
    }

    void runPreview().catch((error: unknown) => {
      if (!current) return
      setRuntimeError(error instanceof Error ? error.message : 'The live preview could not start.')
      setRuntimeStatus('error')
    })

    return () => {
      current = false
    }
  }, [files, generationError])

  const statusLabel: Record<PreviewStatus, string> = {
    idle: 'Waiting for app',
    booting: 'Booting WebContainer',
    installing: 'Installing dependencies',
    starting: 'Starting preview',
    ready: 'Live preview',
    error: 'Preview error',
  }
  const status = files ? runtimeStatus : generationError ? 'error' : 'idle'
  const visibleError = generationError ?? runtimeError

  return (
    <section className="forgeai-panel forgeai-panel--preview">
      <div className="forgeai-panel__header">
        <h2>Preview</h2>
        <span className="forgeai-panel__meta">{status === 'ready' && serverUrl ? new URL(serverUrl).host : statusLabel[status]}</span>
      </div>

      <div className="forgeai-preview">
        <div className="forgeai-preview__browser-bar">
          <span className="forgeai-preview__dot forgeai-preview__dot--red" />
          <span className="forgeai-preview__dot forgeai-preview__dot--yellow" />
          <span className="forgeai-preview__dot forgeai-preview__dot--green" />
          <span className="forgeai-preview__url">{status === 'ready' && serverUrl ? new URL(serverUrl).host : 'WebContainer'}</span>
        </div>

        {serverUrl && status === 'ready' ? (
          <iframe className="forgeai-preview__frame" src={serverUrl} title="Generated app preview" sandbox="allow-scripts allow-forms allow-same-origin" />
        ) : (
          <div className={`forgeai-preview__state${status === 'error' ? ' is-error' : ''}`} role={status === 'error' ? 'alert' : 'status'}>
            {status === 'error' ? visibleError : statusLabel[status]}
          </div>
        )}
      </div>
    </section>
  )
}