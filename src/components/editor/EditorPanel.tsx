import { useState } from 'react'

const files = {
  'App.tsx': `export default function App() {\n  return (\n    <main className="welcome">\n      <span className="mark">✳</span>\n      <p className="eyebrow">A PLACE TO BEGIN</p>\n      <h1>Make room<br />for possibility.</h1>\n      <p className="description">Your idea starts here.</p>\n      <button>Explore the collection <span>↗</span></button>\n    </main>\n  );\n}`,
  'main.tsx': `import React from 'react';\nimport { createRoot } from 'react-dom/client';\nimport App from './App';\nimport './index.css';\n\ncreateRoot(document.getElementById('root')!).render(\n  <React.StrictMode>\n    <App />\n  </React.StrictMode>\n);`,
  'index.css': `:root {\n  font-family: sans-serif;\n  color: #292b2c;\n  background: #f4f1eb;\n}\n\n.welcome {\n  min-height: 100vh;\n  display: grid;\n  place-content: center;\n  text-align: center;\n}`,
} as const

export function EditorPanel() {
  const [activeFile, setActiveFile] = useState<keyof typeof files>('App.tsx')
  const code = files[activeFile]
  const lineCount = code.split('\n').length

  return (
    <section className="forgeai-panel forgeai-panel--editor">
      <div className="forgeai-panel__header">
        <h2>Editor</h2>
        <div className="forgeai-editor-tabs" role="tablist" aria-label="Project files">
          {(Object.keys(files) as Array<keyof typeof files>).map((file) => (
            <button key={file} type="button" role="tab" aria-selected={activeFile === file} className={`forgeai-editor-tab${activeFile === file ? ' is-active' : ''}`} onClick={() => setActiveFile(file)}>{file}</button>
          ))}
        </div>
      </div>

      <div className="forgeai-editor">
        <div className="forgeai-editor__gutter" aria-hidden="true">
          {Array.from({ length: lineCount }, (_, index) => (
            <span key={index + 1}>{index + 1}</span>
          ))}
        </div>
        <pre className="forgeai-editor__code">
          <code>{code}</code>
        </pre>
      </div>

      <div className="forgeai-editor__footer">
        <span>{activeFile.endsWith('css') ? 'CSS' : 'TYPESCRIPT JSX'}</span>
        <span>UTF-8&nbsp;&nbsp; · &nbsp;&nbsp;Ln 1, Col 1</span>
      </div>
    </section>
  );
}
