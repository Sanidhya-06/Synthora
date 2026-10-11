import { PromptInput } from './PromptInput';

type ChatPanelProps = {
  title?: string;
  initialPrompt: string;
};

export function ChatPanel({
  title = 'Conversation',
  initialPrompt,
}: ChatPanelProps) {
  return (
    <section className="forgeai-panel forgeai-panel--chat">
      <div className="forgeai-panel__header">
        <h2>{title}</h2>
      </div>

      <div className="forgeai-chat__messages" aria-live="polite">
        {[{ id: 1, role: 'user' as const, content: initialPrompt }, { id: 2, role: 'assistant' as const, content: 'A first version of your idea will take shape here. Refine the direction or add more detail to get started.' }].map((message) => (
          <div
            key={message.id}
            className={['forgeai-chat__message', `is-${message.role}`].join(' ')}
          >
            <span className="forgeai-chat__label">
              {message.role === 'assistant' ? 'Assistant' : 'You'}
            </span>
            <p>{message.content}</p>
          </div>
        ))}
      </div>

      <PromptInput />
    </section>
  );
}
