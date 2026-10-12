import { useEffect, useRef, useState } from 'react'
import './App.css'
import { ChatPanel, type ChatMessage } from './components/chat/ChatPanel'
import { EditorPanel } from './components/editor/EditorPanel'
import { PreviewPanel } from './components/preview/PreviewPanel'
import { generateApp, type GeneratedAppFiles } from './services/generateApp'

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
  const [request, setRequest] = useState({ id: 0, prompt })
  const [messages, setMessages] = useState<ChatMessage[]>([
    { id: 1, role: 'user', content: prompt },
  ])
  const [files, setFiles] = useState<GeneratedAppFiles | null>(null)
  const [isGenerating, setIsGenerating] = useState(true)
  const [generationError, setGenerationError] = useState<string | null>(null)

  useEffect(() => {
    const controller = new AbortController()

    void generateApp(request.prompt, controller.signal)
      .then((generatedFiles) => {
        setFiles(generatedFiles)
        setMessages((current) => [
          ...current,
          { id: nextMessageId.current++, role: 'assistant', content: 'Generated the app. The editor and live preview are ready.' },
        ])
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        const message = error instanceof Error ? error.message : 'App generation failed.'
        setGenerationError(message)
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
    setFiles(null)
    setGenerationError(null)
    setRequest((current) => ({ id: current.id + 1, prompt: promptText }))
  }

  return (
    <main className="workspace-screen">
      <header className="workspace-topbar">
        <Brand compact />
        <div className="workspace-topbar__project"><span className="workspace-topbar__dot" /> Untitled project <span className="workspace-topbar__slash">/</span> <span className="workspace-topbar__phase">Phase 2</span></div>
        <button type="button" className="workspace-topbar__new" onClick={onReset}><span aria-hidden="true">＋</span> New idea</button>
      </header>
      <div className="workspace-grid">
        <ChatPanel messages={messages} onSubmit={handlePrompt} isGenerating={isGenerating} />
        <EditorPanel files={files} isGenerating={isGenerating} />
        <PreviewPanel files={files} generationError={generationError} />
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