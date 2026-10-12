# Synthora

Synthora is a React and TypeScript frontend built with Vite. It currently provides the application's landing page and workspace interface.

## Project structure

```text
.
├── .git/
├── .gitignore
├── README.md
└── frontend/
    ├── index.html
    ├── package.json
    ├── package-lock.json
    ├── public/
    ├── src/
    ├── tsconfig*.json
    ├── vite.config.ts
    └── eslint.config.js
```

## Setup

Install dependencies and run the development server from `frontend/`:

```bash
cd frontend
npm install
npm run dev
```

Build the application with:

```bash
cd frontend
npm run build
```

The existing dependencies and Vite, TypeScript, and ESLint configuration are kept in `frontend/`.

## AI generation

Create `frontend/.env.local` and set the server-side API key:

```text
GEMINI_API_KEY=your_api_key
```

Generation uses Gemini's OpenAI-compatible endpoint with the `gemini-3.8-flash` model by default. Optionally set `GEMINI_BASE_URL` (default: `https://generativelanguage.googleapis.com/v1beta/openai/`) and `GEMINI_MODEL` in the same file. Restart the Vite server after changing environment variables.

Vite's dev and preview servers provide the AI endpoint and the COOP/COEP headers required by WebContainers. Static production hosting must supply an equivalent server-side `/api/generate` endpoint and those headers; do not expose the API key in a `VITE_*` variable.
