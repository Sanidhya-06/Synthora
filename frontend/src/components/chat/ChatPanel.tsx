import { PromptInput } from './PromptInput'
import type { RepairSnapshot } from '../../services/orchestrator'
import { MAX_REPAIR_ATTEMPTS } from '../../services/diagnostics'

export type ChatMessage = {
  id: number
  role: 'user' | 'assistant'
  content: string
  isError?: boolean
}

type ChatPanelProps = {
  title?: string
  messages: ChatMessage[]
  isGenerating: boolean
  onSubmit: (prompt: string) => void
  repairSnapshot?: RepairSnapshot
  onCancelChecks?: () => void
  onRetryRepair?: () => void
  onFixManually?: () => void
}

export function ChatPanel({ title = 'Conversation', messages, isGenerating, onSubmit, repairSnapshot, onCancelChecks, onRetryRepair, onFixManually }: ChatPanelProps) {
  return (
    <section className="forgeai-panel forgeai-panel--chat">
      <div className="forgeai-panel__header">
        <h2>{title}</h2>
        {isGenerating ? <span className="forgeai-panel__meta">Generating</span> : null}
      </div>

      <div className="forgeai-chat__messages" aria-live="polite">
        {messages.map((message) => (
          <div
            key={message.id}
            className={['forgeai-chat__message', `is-${message.role}`, message.isError ? 'is-error' : ''].filter(Boolean).join(' ')}
          >
            <span className="forgeai-chat__label">{message.role === 'assistant' ? 'Synthora' : 'You'}</span>
            <p>{message.content}</p>
          </div>
        ))}
        {repairSnapshot && repairSnapshot.state !== 'idle' ? (
          <div className={`forgeai-chat__repair is-${repairSnapshot.state}`} role="status">
            <span className="forgeai-chat__label">Automated checks</span>
            <p>{repairSnapshot.message}</p>
            {repairSnapshot.state === 'repairing' || repairSnapshot.state === 'retesting' ? <span className="forgeai-panel__meta">Attempt {repairSnapshot.attempt} of {MAX_REPAIR_ATTEMPTS}</span> : null}
            {repairSnapshot.diagnostics.length ? <details open={repairSnapshot.state === 'testing' || repairSnapshot.state === 'retesting'}><summary>Diagnostics ({repairSnapshot.diagnostics.length})</summary>{repairSnapshot.diagnostics.map((item, index) => <p key={`${item.phase}-${index}`}>{item.file ? `${item.file}${item.line ? `:${item.line}` : ''}: ` : ''}{item.message}</p>)}</details> : null}
            {repairSnapshot.state === 'failed' ? <>
              {repairSnapshot.history.length ? <details><summary>Attempt history ({repairSnapshot.history.length})</summary>{repairSnapshot.history.map((item) => <p key={item.id}>Attempt {item.attempt} · {item.phase}: {item.file ? `${item.file}${item.line ? `:${item.line}` : ''}: ` : ''}{item.message}</p>)}</details> : null}
              {repairSnapshot.cssSnapshots.length ? <details><summary>CSS snapshots ({repairSnapshot.cssSnapshots.length})</summary>{repairSnapshot.cssSnapshots.map((item, index) => <details key={`${item.stage}-${item.attempt}-${index}`}><summary>{item.stage} · attempt {item.attempt} · {item.css.length} characters</summary><pre className="forgeai-chat__css-snapshot">{item.css}</pre></details>)}</details> : null}
              <div className="forgeai-chat__repair-actions"><button type="button" onClick={onRetryRepair}>Start auto-repair</button><button type="button" onClick={onFixManually}>Focus editor</button></div>
            </> : null}
            {['running', 'testing', 'diagnosing', 'repairing', 'retesting'].includes(repairSnapshot.state) ? <button className="forgeai-chat__cancel" type="button" onClick={onCancelChecks}>Cancel checks</button> : null}
          </div>
        ) : null}
        {isGenerating ? <p className="forgeai-chat__pending" role="status">Generating your app…</p> : null}
      </div>

      <PromptInput onSubmit={onSubmit} disabled={isGenerating} />
    </section>
  )
}
