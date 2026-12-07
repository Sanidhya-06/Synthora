export const CONTRACT_VERSION = "1.0.0" as const;

export const ALLOWED_ROOTS = [
  "src/routes/",
  "src/components/",
  "src/hooks/",
  "src/store/",
  "src/services/",
] as const;

export const ALLOWED_SINGLE_FILES = ["src/router.routes.jsx"] as const;

export const FORBIDDEN_PREFIXES = [
  "src/components/ui/",
  "src/styles/",
] as const;

export const ALLOWED_EXTENSIONS = [".jsx", ".js", ".module.css"] as const;

export const ALLOWED_DEPS = {
  react: "^19.2.8",
  "react-dom": "^19.2.8",
  "react-router-dom": "^7.9.0",
  zustand: "^5.0.2",
} as const;

export const SCAFFOLD_FILES = {
  "package.json": `{
  "name": "synthora-generated-app",
  "private": true,
  "version": "1.0.0",
  "type": "module",
  "scripts": {
    "dev": "vite --host 0.0.0.0",
    "build": "vite build"
  },
  "dependencies": {
    "react": "19.2.8",
    "react-dom": "19.2.8"
  },
  "devDependencies": {
    "vite": "8.3.0"
  }
}`,
  "index.html": '<!doctype html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>Synthora Preview</title></head><body><div id="root"></div><script type="module" src="/src/main.jsx"></script></body></html>',
  "src/main.jsx": "import React from 'react';\nimport { createRoot } from 'react-dom/client';\nimport App from './App.jsx';\nimport './style.css';\n\ncreateRoot(document.getElementById('root')).render(<React.StrictMode><App /></React.StrictMode>);",
} as const;

export const SCAFFOLD = [
  "package.json",
  "vite.config.js",
  "index.html",
  "src/main.jsx",
  "src/App.jsx",
  "src/router.jsx",
  "src/router.routes.jsx",
  "src/styles/tokens.css",
  "src/styles/global.css",
  "src/components/ui/Button.jsx",
  "src/components/ui/Input.jsx",
  "src/components/ui/Card.jsx",
  "src/components/ui/Stack.jsx",
  "src/components/ui/Text.jsx",
  "src/components/ui/Spinner.jsx",
] as const;

export const STAGES = {
  GENERATION_STARTED: "generation_started",
  PLAN_GENERATING: "plan_generating",
  PLAN_READY: "plan_ready",
  FILE_GENERATING: "file_generating",
  FILE_READY: "file_ready",
  VALIDATING: "validating",
  VALIDATION_FAILED: "validation_failed",
  REPAIRING: "repairing",
  INSTALLING: "installing",
  SERVER_READY: "server_ready",
  DONE: "done",
  ERROR: "error",
} as const;

export const ROLES = ["planner", "coder", "validator"] as const;
export type Role = (typeof ROLES)[number];

export const PROVIDER_IDS = ["gemini", "groq"] as const;
export type ProviderId = (typeof PROVIDER_IDS)[number] | (typeof DEV_PROVIDER_IDS)[number];

export const DEV_PROVIDER_IDS = ["ollama"] as const;

export const LAYERS = [
  "src/services/",
  "src/store/",
  "src/hooks/",
  "src/components/",
  "src/routes/",
  "src/router.routes.jsx",
] as const;

export const PATCH_SCOPE = {
  LEAF: ALLOWED_ROOTS,
  INTEGRATOR: ["src/router.routes.jsx"],
  SCAFFOLD: [
    "package.json",
    "vite.config.js",
    "index.html",
    "src/main.jsx",
    "src/App.jsx",
    "src/router.jsx",
    "src/styles/",
    "src/components/ui/",
  ],
} as const;

export const LIMITS = {
  MAX_FILE_BYTES: 30_000,
  MAX_FILE_LINES: 200,
  MAX_FILE_IMPORTS: 15,
  MAX_FILES_INITIAL: 15,
  MAX_FILES_DELTA: 6,
  MAX_MODIFIED_DELTA: 4,
  MAX_REPAIR_ATTEMPTS: 2,
  MAX_PROMPT_CHARS: 12_000,
  SERVER_READY_TIMEOUT_MS: 120_000,
} as const;
