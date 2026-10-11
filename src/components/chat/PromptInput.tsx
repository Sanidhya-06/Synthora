type PromptInputProps = {
  placeholder?: string;
  buttonLabel?: string;
};

export function PromptInput({
  placeholder = 'Describe a change or ask a question…',
  buttonLabel = 'Send',
}: PromptInputProps) {
  return (
    <div className="forgeai-prompt-input">
      <textarea
        className="forgeai-prompt-input__field"
        placeholder={placeholder}
        rows={3}
      />
      <button type="button" className="forgeai-prompt-input__button">
        {buttonLabel}
      </button>
    </div>
  );
}
