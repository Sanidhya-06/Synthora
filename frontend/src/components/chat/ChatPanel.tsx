import { PromptInput } from './PromptInput'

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
}

export function ChatPanel({ title = 'Conversation', messages, isGenerating, onSubmit }: ChatPanelProps) {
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
        {isGenerating ? <p className="forgeai-chat__pending" role="status">Generating your app…</p> : null}
      </div>

      <PromptInput onSubmit={onSubmit} disabled={isGenerating} />
    </section>
  )
}