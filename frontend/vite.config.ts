import { Buffer } from 'node:buffer'
import type { IncomingMessage, ServerResponse } from 'node:http'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv, type ViteDevServer } from 'vite'
import { ROLES, type Role } from './src/contract/constants.ts'
import { AppError, ERROR_HTTP_STATUS, type ErrorCode } from './src/contract/errors.ts'
import { callConfiguredProviders, type LLMMessage, type ProviderConfig } from './src/providers/callLLM.ts'

function sendJson(response: ServerResponse, status: number, body: unknown) {
  response.statusCode = status
  response.setHeader('Content-Type', 'application/json')
  response.end(JSON.stringify(body))
}

export async function generateApp(request: IncomingMessage, response: ServerResponse, config: ProviderConfig) {
  if (request.method !== 'POST') {
    sendJson(response, 405, { error: 'Use POST to generate an app.' })
    return
  }

  if (!config.gemini.apiKey && !config.groq.apiKey) {
    sendJson(response, 503, { error: 'Set GEMINI_API_KEY or GROQ_API_KEY in frontend/.env.local to enable generation.' })
    return
  }

  const controller = new AbortController()
  const abortRequest = () => controller.abort()
  const abortDisconnectedResponse = () => {
    if (!response.writableEnded) controller.abort()
  }
  request.on('aborted', abortRequest)
  response.on('close', abortDisconnectedResponse)

  try {
    let body = ''
    for await (const chunk of request) {
      body += Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk)
      if (body.length > 12_000) {
        sendJson(response, 413, { error: 'Prompt is too long.' })
        return
      }
    }

    const payload = JSON.parse(body) as { prompt?: unknown }
    if (typeof payload.prompt !== 'string' || !payload.prompt.trim()) {
      sendJson(response, 400, { error: 'Enter a prompt before generating.' })
      return
    }

    const messages: LLMMessage[] = [
      {
        role: 'system',
        content: 'Create a polished, responsive React interface for the user request. Return exactly these two sections, with raw source code and no markdown fences or explanations:\n<<<APP>>>\nvalid JSX for src/App.jsx, importing React from "react" and default-exporting one component\n<<<CSS>>>\nplain CSS for src/style.css\nKeep both sections concise, self-contained, and accessible. Do not return JSON, other files, external packages, or network requests.',
      },
      { role: 'user', content: payload.prompt.trim() },
    ]
    const result = await callConfiguredProviders(
      'coder',
      messages,
      crypto.randomUUID(),
      { ...config, maxTokens: 8192 },
      controller.signal,
    )
    const content = result.text

    const appMarker = '<<<APP>>>'
    const cssMarker = '<<<CSS>>>'
    const appStart = content.indexOf(appMarker)
    const cssStart = content.indexOf(cssMarker)
    if (appStart < 0 || cssStart <= appStart) {
      sendJson(response, 502, {
        error: 'The AI response did not include both app source and CSS. Try generating again.',
      })
      return
    }
    const app = content.slice(appStart + appMarker.length, cssStart).trim()
    const css = content.slice(cssStart + cssMarker.length).trim()
    if (!app || !css) {
      sendJson(response, 502, { error: 'The AI response did not contain valid app and CSS source.' })
      return
    }

    sendJson(response, 200, { app, css })
  } catch (error) {
    if (response.destroyed || controller.signal.aborted) return
    if (error instanceof AppError) {
      sendJson(response, ERROR_HTTP_STATUS[error.code], { error: error.message })
    } else {
      sendJson(response, 500, { error: 'App generation failed.' })
    }
  } finally {
    request.off('aborted', abortRequest)
    response.off('close', abortDisconnectedResponse)
  }
}

async function repairApp(request: IncomingMessage, response: ServerResponse, config: ProviderConfig) {
  if (request.method !== 'POST') {
    sendJson(response, 405, { error: 'Use POST to repair an app.' })
    return
  }

  if (!config.gemini.apiKey && !config.groq.apiKey) {
    sendJson(response, 503, { error: 'AI repair is unavailable until GEMINI_API_KEY or GROQ_API_KEY is configured.' })
    return
  }

  const controller = new AbortController()
  const abortRequest = () => controller.abort()
  const abortDisconnectedResponse = () => {
    if (!response.writableEnded) controller.abort()
  }
  const timeout = setTimeout(() => controller.abort(new Error('TIMEOUT')), 45_000)
  request.on('aborted', abortRequest)
  response.on('close', abortDisconnectedResponse)

  try {
    let body = ''
    for await (const chunk of request) {
      body += Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk)
      if (body.length > 45_000) {
        sendJson(response, 413, { error: 'Repair context is too large.' })
        return
      }
    }

    const payload = JSON.parse(body) as {
      diagnostics?: unknown
      files?: unknown
      fileTree?: unknown
      instruction?: unknown
    }
    if (!Array.isArray(payload.diagnostics) || !Array.isArray(payload.files) || typeof payload.instruction !== 'string') {
      sendJson(response, 400, { error: 'Invalid repair context.' })
      return
    }

    const messages: LLMMessage[] = [
      {
        role: 'system',
        content: 'You repair generated React source. Return valid JSON only with shape {"patches":[{"path":"src/App.jsx","action":"replace","content":"..."}]}. Patch only relevant source files. Never use markdown fences.',
      },
      {
        role: 'user',
        content: JSON.stringify({
          diagnostics: payload.diagnostics,
          files: payload.files,
          fileTree: payload.fileTree,
          instruction: payload.instruction,
        }),
      },
    ]

    const result = await callConfiguredProviders(
      'coder',
      messages,
      crypto.randomUUID(),
      { ...config, maxTokens: 8192 },
      controller.signal,
    )

    const content = result.text
    if (!content) {
      sendJson(response, 502, { error: 'The AI provider returned an empty repair.' })
      return
    }

    const json = content.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')
    const parsed = JSON.parse(json) as { patches?: unknown }
    sendJson(response, 200, { patches: parsed.patches })
  } catch (error) {
    if (response.destroyed) return
    if (controller.signal.aborted) {
      if (controller.signal.reason instanceof Error && controller.signal.reason.message === 'TIMEOUT') {
        sendJson(response, 504, { error: 'AI repair timed out.' })
      }
      return
    }
    if (error instanceof AppError) {
      sendJson(response, ERROR_HTTP_STATUS[error.code], { error: error.message })
    } else {
      const message = error instanceof Error ? error.message : 'AI repair failed.'
      sendJson(response, 502, { error: message })
    }
  } finally {
    clearTimeout(timeout)
    request.off('aborted', abortRequest)
    response.off('close', abortDisconnectedResponse)
  }
}

function addGenerationApi(
  server: Pick<ViteDevServer, 'middlewares'>,
  providerConfig: ProviderConfig,
) {
  const handler = (request: IncomingMessage, response: ServerResponse) => {
    void generateApp(request, response, providerConfig)
  }
  server.middlewares.use('/api/generate', handler)
  server.middlewares.use('/api/generate/', handler)

  const repairHandler = (request: IncomingMessage, response: ServerResponse) => {
    void repairApp(request, response, providerConfig)
  }
  server.middlewares.use('/api/repair', repairHandler)
  server.middlewares.use('/api/repair/', repairHandler)
}

async function handleLLMRequest(
  request: IncomingMessage,
  response: ServerResponse,
  config: ProviderConfig,
) {
  if (request.method !== 'POST') {
    sendJson(response, 405, { error: { code: 'CONTRACT_VIOLATION', message: 'Use POST to call the LLM provider.' } })
    return
  }

  const controller = new AbortController()
  const abortRequest = () => controller.abort()
  const abortDisconnectedResponse = () => {
    if (!response.writableEnded) controller.abort()
  }
  request.on('aborted', abortRequest)
  response.on('close', abortDisconnectedResponse)

  try {
    let body = ''
    for await (const chunk of request) {
      body += Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk)
      if (body.length > 30_000) {
        sendJson(response, 413, { error: { code: 'CONTRACT_VIOLATION', message: 'LLM request is too large.' } })
        return
      }
    }

    const payload = JSON.parse(body) as { role?: unknown; messages?: unknown; traceId?: unknown }
    if (typeof payload.role !== 'string' || !ROLES.includes(payload.role as Role)
      || !Array.isArray(payload.messages)
      || !payload.messages.every((message) => typeof message === 'object'
        && message !== null
        && ['system', 'user', 'assistant'].includes((message as LLMMessage).role)
        && typeof (message as LLMMessage).content === 'string')) {
      sendJson(response, 400, { error: { code: 'CONTRACT_VIOLATION', message: 'Invalid LLM request.' } })
      return
    }

    const traceId = typeof payload.traceId === 'string' && payload.traceId.length <= 128
      ? payload.traceId
      : crypto.randomUUID()
    const result = await callConfiguredProviders(
      payload.role as Role,
      payload.messages as LLMMessage[],
      traceId,
      config,
      controller.signal,
    )
    if (!response.destroyed) sendJson(response, 200, result)
  } catch (error) {
    if (response.destroyed || controller.signal.aborted) return
    const appError = error instanceof AppError
      ? error
      : new AppError('CONTRACT_VIOLATION', 'Invalid LLM request.', undefined, error)
    const code: ErrorCode = appError.code
    sendJson(response, ERROR_HTTP_STATUS[code], {
      error: { code, message: appError.message, details: appError.details },
    })
  } finally {
    request.off('aborted', abortRequest)
    response.off('close', abortDisconnectedResponse)
  }
}

function addLLMApi(server: Pick<ViteDevServer, 'middlewares'>, config: ProviderConfig) {
  const handler = (request: IncomingMessage, response: ServerResponse) => {
    void handleLLMRequest(request, response, config)
  }
  server.middlewares.use('/api/llm', handler)
  server.middlewares.use('/api/llm/', handler)
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const llmConfig: ProviderConfig = {
    gemini: {
      apiKey: env.GEMINI_API_KEY ?? '',
      baseUrl: env.GEMINI_BASE_URL ?? 'https://generativelanguage.googleapis.com/v1beta/openai/',
      model: env.GEMINI_MODEL ?? 'gemini-2.5-flash',
    },
    groq: {
      apiKey: env.GROQ_API_KEY ?? '',
      baseUrl: env.GROQ_BASE_URL ?? 'https://api.groq.com/openai/v1',
      model: env.GROQ_MODEL ?? '',
    },
  }
  const securityHeaders = {
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Embedder-Policy': 'require-corp',
  }

  return {
    plugins: [
      react(),
      {
        name: 'synthora-generation-api',
        configureServer(server) {
          addGenerationApi(server, llmConfig)
          addLLMApi(server, llmConfig)
        },
        configurePreviewServer(server) {
          addGenerationApi(server, llmConfig)
          addLLMApi(server, llmConfig)
        },
      },
    ],
    server: { headers: securityHeaders },
    preview: { headers: securityHeaders },
  }
})