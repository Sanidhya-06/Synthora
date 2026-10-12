import { useState, type FormEvent } from 'react'

type PromptInputProps = {
  placeholder?: string
  buttonLabel?: string
  disabled?: boolean
  onSubmit: (prompt: string) => void
}

export function PromptInput({
  placeholder = 'Describe a change or ask a question…',
  buttonLabel = 'Generate',
  disabled = false,
  onSubmit,
}: PromptInputProps) {
  const [prompt, setPrompt] = useState('')

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const trimmedPrompt = prompt.trim()
    if (trimmedPrompt && !disabled) {
      onSubmit(trimmedPrompt)
      setPrompt('')
    }
  }

  return (
    <form className="forgeai-prompt-input" onSubmit={handleSubmit}>
      <textarea
        className="forgeai-prompt-input__field"
        placeholder={placeholder}
        rows={3}
        value={prompt}
        onChange={(event) => setPrompt(event.target.value)}
        disabled={disabled}
        aria-label="Describe an app to generate"
      />
      <button type="submit" className="forgeai-prompt-input__button" disabled={disabled || !prompt.trim()}>
        {disabled ? 'Generating…' : buttonLabel}
      </button>
    </form>
  )
}