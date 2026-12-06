import { useEffect, useState } from 'react'
import type { GeneratedAppFiles } from '../../services/generateApp'
import type { RepairSnapshot } from '../../services/orchestrator'

const editorFiles = ['App.jsx', 'style.css'] as const
type EditorFile = (typeof editorFiles)[number]

type EditorPanelProps = {
  files: GeneratedAppFiles | null
  isGenerating: boolean
  repairSnapshot?: RepairSnapshot
  onChange: (files: GeneratedAppFiles) => void
}

export function EditorPanel({ files, isGenerating, repairSnapshot, onChange }: EditorPanelProps) {
  const [activeFile, setActiveFile] = useState<EditorFile>('App.jsx')
  useEffect(() => {
    const focusEditor = () => setActiveFile('App.jsx')
    window.addEventListener('synthora-focus-editor', focusEditor)
    return () => window.removeEventListener('synthora-focus-editor', focusEditor)
  }, [])
  const code = files ? (activeFile === 'App.jsx' ? files.app : files.css) : ''
  const lineCount = code ? code.split('\n').length : 0

  return (
    <section className="forgeai-panel forgeai-panel--editor">
      <div className="forgeai-panel__header">
        <h2>Editor</h2>
        <div className="forgeai-editor-tabs" role="tablist" aria-label="Generated files">
          {editorFiles.map((file) => (
            <button
              key={file}
              type="button"
              role="tab"
              aria-selected={activeFile === file}
              className={`forgeai-editor-tab${activeFile === file ? ' is-active' : ''}`}
              onClick={() => setActiveFile(file)}
            >
              {file}
            </button>
          ))}
        </div>
      </div>

      <div className="forgeai-editor">
        {files ? (
          <>
            <div className="forgeai-editor__gutter" aria-hidden="true">
              {Array.from({ length: lineCount }, (_, index) => <span key={index + 1}>{index + 1}</span>)}
            </div>
            <textarea
              className="forgeai-editor__code forgeai-editor__input"
              aria-label={`Edit ${activeFile}`}
              spellCheck={false}
              value={code}
              onChange={(event) => onChange({ ...files, ...(activeFile === 'App.jsx' ? { app: event.target.value } : { css: event.target.value }) })}
            />
          </>
        ) : (
          <p className="forgeai-editor__empty" role="status">
            {isGenerating ? 'Generating source…' : 'Generated source will appear here.'}
          </p>
        )}
      </div>

      <div className="forgeai-editor__footer">
        <span>{activeFile === 'style.css' ? 'CSS' : 'JSX'}{repairSnapshot?.modifiedFiles.includes(activeFile === 'App.jsx' ? 'src/App.jsx' : 'src/style.css') ? ' · repaired' : ''}</span>
        <span>{repairSnapshot?.diagnostics.find((item) => item.severity === 'error' && (!item.file || item.file.endsWith(activeFile)))?.line ? `Error at line ${repairSnapshot.diagnostics.find((item) => item.severity === 'error' && item.file?.endsWith(activeFile))?.line} · ` : ''}{files ? `${lineCount} lines` : 'Waiting for source'}</span>
      </div>
    </section>
  )
}
