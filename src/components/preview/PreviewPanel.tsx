type PreviewPanelProps = {
  title?: string;
  status?: string;
};

export function PreviewPanel({
  title = 'Preview',
  status = 'localhost:3000',
}: PreviewPanelProps) {
  return (
    <section className="forgeai-panel forgeai-panel--preview">
      <div className="forgeai-panel__header">
        <h2>{title}</h2>
        <span className="forgeai-panel__meta">{status}</span>
      </div>

      <div className="forgeai-preview">
        <div className="forgeai-preview__browser-bar">
          <span className="forgeai-preview__dot forgeai-preview__dot--red" />
          <span className="forgeai-preview__dot forgeai-preview__dot--yellow" />
          <span className="forgeai-preview__dot forgeai-preview__dot--green" />
          <span className="forgeai-preview__url">{status}</span>
        </div>

        <div className="forgeai-preview__canvas">
          <div className="forgeai-preview__card">
            <span className="forgeai-preview__placeholder-mark" aria-hidden="true">f</span>
            <span className="forgeai-preview__label">Preview</span>
            <h3>Make room<br />for possibility.</h3>
            <p>Your idea starts somewhere. This is a quiet canvas for what comes next.</p>
          </div>
        </div>
      </div>
    </section>
  );
}
