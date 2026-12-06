import { useEffect, useRef, useState } from 'react'
import './App.css'
import { ChatPanel, type ChatMessage } from './components/chat/ChatPanel'
import { EditorPanel } from './components/editor/EditorPanel'
import { PreviewPanel } from './components/preview/PreviewPanel'
import { generateApp, type GeneratedAppFiles } from './services/generateApp'
import { bootWebContainer } from './services/webContainer'
import { runRepairLoop, type RepairSnapshot } from './services/orchestrator'
import { appendPipelineDiagnostic } from './services/diagnostics'

function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <a className={`brand${compact ? ' brand--compact' : ''}`} href="#home" aria-label="Synthora home">
      <span className="brand__mark" aria-hidden="true">S</span>
      <span>Synthora</span>
    </a>
  )
}

function LandingPage({ onSubmit }: { onSubmit: (prompt: string) => void }) {
  const [prompt, setPrompt] = useState('')

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const trimmedPrompt = prompt.trim()
    if (trimmedPrompt) onSubmit(trimmedPrompt)
  }

  return (
    <main className="landing" id="home">
      <div className="landing__glow" aria-hidden="true" />
      <header className="landing__nav">
        <Brand />
        <span className="landing__edition">A quieter way to create</span>
        <a className="landing__nav-link" href="#workspace" onClick={(event) => event.preventDefault()}>The workspace <span aria-hidden="true">↗</span></a>
      </header>

      <section className="hero" aria-labelledby="hero-title">
        <div className="hero__eyebrow"><span /> YOUR NEXT IDEA, REALIZED</div>
        <h1 id="hero-title">Build anything.<br /><span>We’ll handle the code.</span></h1>
        <p className="hero__description">A thought, a sketch, a what if. Start anywhere.<br className="desktop-break" /> We’ll help you shape it into something real.</p>

        <form className="idea-form" onSubmit={handleSubmit}>
          <label className="sr-only" htmlFor="idea-prompt">What do you want to build?</label>
          <textarea
            id="idea-prompt"
            value={prompt}
            onChange={(event) => setPrompt(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault()
                const trimmedPrompt = prompt.trim()
                if (trimmedPrompt) onSubmit(trimmedPrompt)
              }
            }}
            placeholder="What do you want to build?"
            rows={3}
          />
          <div className="idea-form__bottom">
            <span className="idea-form__hint">A landing page, a tool, something entirely new…</span>
            <button className="generate-button" type="submit" disabled={!prompt.trim()}>
              <span>Start building</span><span className="generate-button__arrow" aria-hidden="true">↗</span>
            </button>
          </div>
        </form>
        <div className="hero__footnote"><span className="hero__spark" aria-hidden="true">✳</span> No setup. Just begin.</div>
      </section>

      <footer className="landing__footer"><span>IDEAS INTO INTERFACES</span><span>MADE FOR THE MOMENT BEFORE YOU BEGIN</span><span>© SYNTHORA</span></footer>
    </main>
  )
}

function WorkspacePage({ prompt, onReset }: { prompt: string; onReset: () => void }) {
  const nextMessageId = useRef(2)
  const repairController = useRef<AbortController | null>(null)
  const automaticRepairRef = useRef(false)
  const lastKnownGoodRef = useRef<GeneratedAppFiles | null>(null)
  const [retryVersion, setRetryVersion] = useState(0)
  const [request, setRequest] = useState({ id: 0, prompt })
  const [messages, setMessages] = useState<ChatMessage[]>([
    { id: 1, role: 'user', content: prompt },
  ])
  const [sourceFiles, setSourceFiles] = useState<GeneratedAppFiles | null>(null)
  const [files, setFiles] = useState<GeneratedAppFiles | null>(null)
  const [isGenerating, setIsGenerating] = useState(true)
  const [generationError, setGenerationError] = useState<string | null>(null)
  const [repairSnapshot, setRepairSnapshot] = useState<RepairSnapshot>({ state: 'idle', attempt: 0, diagnostics: [], history: [], cssSnapshots: [], modifiedFiles: [], message: '' })

  useEffect(() => {
    if (!sourceFiles) return
    const controller = new AbortController()
    repairController.current?.abort()
    repairController.current = controller
    let active = true
    const automaticRepair = retryVersion > 0
    automaticRepairRef.current = automaticRepair
    void bootWebContainer().then((container) => runRepairLoop({
      container, initialFiles: sourceFiles, signal: controller.signal, priorFiles: lastKnownGoodRef.current, automaticRepair,
      onState: (snapshot) => { if (active) setRepairSnapshot(snapshot) },
    })).then(({ files: finalFiles, snapshot }) => {
      if (!active) return
      automaticRepairRef.current = false
      if (snapshot.state === 'passed') {
        if (automaticRepair) setFiles(finalFiles)
        lastKnownGoodRef.current = finalFiles
      }
    }).catch((error: unknown) => {
      if (!active) return
      automaticRepairRef.current = false
      const message = error instanceof Error ? error.message : 'Automated checks failed.'
      const diagnostic = { phase: 'validation', severity: 'error' as const, message }
      setRepairSnapshot((current) => ({ ...current, state: 'failed', attempt: 0, diagnostics: [diagnostic], history: appendPipelineDiagnostic(current.history, diagnostic, 0), message }))
    })
    return () => { active = false; controller.abort() }
  }, [sourceFiles, retryVersion])

  useEffect(() => {
    const controller = new AbortController()

    void generateApp(request.prompt, controller.signal)
      .then((generatedFiles) => {
        setSourceFiles(generatedFiles)
        setFiles(generatedFiles)
        setMessages((current) => [
          ...current,
          { id: nextMessageId.current++, role: 'assistant', content: 'Generated the app. Running automated checks now.' },
        ])
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        const message = error instanceof Error ? error.message : 'App generation failed.'
        setGenerationError(message)
        const diagnostic = { phase: 'generation-validation', severity: 'error' as const, message }
        setRepairSnapshot((current) => ({ ...current, state: 'failed', attempt: 0, diagnostics: [diagnostic], history: appendPipelineDiagnostic(current.history, diagnostic, 0), message: 'The new candidate could not be generated or validated. The last working preview remains available.' }))
        setMessages((current) => [
          ...current,
          { id: nextMessageId.current++, role: 'assistant', content: message, isError: true },
        ])
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsGenerating(false)
      })

    return () => controller.abort()
  }, [request])

  function handlePrompt(promptText: string) {
    setMessages((current) => [...current, { id: nextMessageId.current++, role: 'user', content: promptText }])
    setIsGenerating(true)
    setSourceFiles(null)
    setGenerationError(null)
    setRetryVersion(0)
    setRepairSnapshot({ state: 'idle', attempt: 0, diagnostics: [], history: [], cssSnapshots: [], modifiedFiles: [], message: '' })
    setRequest((current) => ({ id: current.id + 1, prompt: promptText }))
  }

  function handleFilesChange(updatedFiles: GeneratedAppFiles) {
    if (automaticRepairRef.current) repairController.current?.abort()
    setFiles(updatedFiles)
  }

  return (
    <main className="workspace-screen">
      <header className="workspace-topbar">
        <Brand compact />
        <div className="workspace-topbar__project"><span className="workspace-topbar__dot" /> Untitled project <span className="workspace-topbar__slash">/</span> <span className="workspace-topbar__phase">Phase 2</span></div>
        <button type="button" className="workspace-topbar__new" onClick={onReset}><span aria-hidden="true">＋</span> New idea</button>
      </header>
      <div className="workspace-grid">
        <ChatPanel messages={messages} onSubmit={handlePrompt} isGenerating={isGenerating} repairSnapshot={repairSnapshot} onCancelChecks={() => repairController.current?.abort()} onRetryRepair={() => { if (files) setSourceFiles({ ...files }); setRetryVersion((value) => value + 1) }} onFixManually={() => window.dispatchEvent(new CustomEvent('synthora-focus-editor'))} />
        <EditorPanel files={files} isGenerating={isGenerating} repairSnapshot={repairSnapshot} onChange={handleFilesChange} />
        <PreviewPanel files={files} generationError={files ? null : generationError} />
      </div>
    </main>
  )
}

function App() {
  const [initialPrompt, setInitialPrompt] = useState<string | null>(null)

  if (initialPrompt === null) return <LandingPage onSubmit={setInitialPrompt} />

  return <WorkspacePage prompt={initialPrompt} onReset={() => setInitialPrompt(null)} />
}

export default App
