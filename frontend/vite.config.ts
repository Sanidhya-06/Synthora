import { Buffer } from 'node:buffer'
import type { IncomingMessage, ServerResponse } from 'node:http'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv, type ViteDevServer } from 'vite'

type AIConfig = {
  apiKey: string
  baseUrl: string
  model: string
}

function getChatCompletionsUrl(baseUrl: string) {
  const normalizedBase = baseUrl.replace(/\/+$/, '')
  return normalizedBase.endsWith('/chat/completions')
    ? normalizedBase
    : `${normalizedBase}/chat/completions`
}

function sendJson(response: ServerResponse, status: number, body: unknown) {
  response.statusCode = status
  response.setHeader('Content-Type', 'application/json')
  response.end(JSON.stringify(body))
}

async function generateApp(request: IncomingMessage, response: ServerResponse, config: AIConfig) {
  if (request.method !== 'POST') {
    sendJson(response, 405, { error: 'Use POST to generate an app.' })
    return
  }

  if (!config.apiKey) {
    sendJson(response, 503, { error: 'Set GEMINI_API_KEY in frontend/.env.local to enable generation.' })
    return
  }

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

    const upstreamUrl = getChatCompletionsUrl(config.baseUrl)
    const upstream = await fetch(upstreamUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: config.model,
        max_tokens: 8192,
        messages: [
          {
            role: 'system',
            content: 'Create a polished, responsive React interface for the user request. Return exactly these two sections, with raw source code and no markdown fences or explanations:\n<<<APP>>>\nvalid JSX for src/App.jsx, importing React from "react" and default-exporting one component\n<<<CSS>>>\nplain CSS for src/style.css\nKeep both sections concise, self-contained, and accessible. Do not return JSON, other files, external packages, or network requests.',
          },
          { role: 'user', content: payload.prompt.trim() },
        ],
      }),
    })

    const responseText = await upstream.text()
    let result: {
      choices?: Array<{ message?: { content?: string | null }; finish_reason?: string | null }>
      error?: { message?: string | { message?: string } }
    } = {}
    try {
      result = JSON.parse(responseText) as typeof result
    } catch {
      if (!upstream.ok) {
        sendJson(response, upstream.status, {
          error: `AI provider returned HTTP ${upstream.status}: ${responseText.slice(0, 500) || upstream.statusText}`,
        })
        return
      }
      throw new Error('The AI provider returned an unreadable response.')
    }

    if (!upstream.ok) {
      const providerMessage = typeof result.error?.message === 'string'
        ? result.error.message
        : result.error?.message?.message
      const detail = providerMessage ?? (responseText.slice(0, 500) || upstream.statusText)
      sendJson(response, upstream.status, {
        error: `AI provider returned HTTP ${upstream.status} from ${upstreamUrl}: ${detail}`,
      })
      return
    }

    const content = result.choices?.[0]?.message?.content
    if (!content) {
      sendJson(response, 502, { error: 'The AI provider returned an empty response.' })
      return
    }

    const appMarker = '<<<APP>>>'
    const cssMarker = '<<<CSS>>>'
    const appStart = content.indexOf(appMarker)
    const cssStart = content.indexOf(cssMarker)
    if (appStart < 0 || cssStart <= appStart) {
      const finishReason = result.choices?.[0]?.finish_reason
      sendJson(response, 502, {
        error: finishReason === 'length'
          ? 'The AI response reached its output limit. Try a shorter prompt.'
          : 'The AI response did not include both app source and CSS. Try generating again.',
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
    const message = error instanceof Error ? error.message : 'App generation failed.'
    sendJson(response, 500, { error: message })
  }
}

function addGenerationApi(server: Pick<ViteDevServer, 'middlewares'>, config: AIConfig) {
  const handler = (request: IncomingMessage, response: ServerResponse) => {
    void generateApp(request, response, config)
  }
  server.middlewares.use('/api/generate', handler)
  server.middlewares.use('/api/generate/', handler)
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const aiConfig = {
    apiKey: env.GEMINI_API_KEY ?? '',
    baseUrl: env.GEMINI_BASE_URL ?? 'https://generativelanguage.googleapis.com/v1beta/openai/',
    model: env.GEMINI_MODEL ?? 'gemini-3.8-flash',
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
          addGenerationApi(server, aiConfig)
        },
        configurePreviewServer(server) {
          addGenerationApi(server, aiConfig)
        },
      },
    ],
    server: { headers: securityHeaders },
    preview: { headers: securityHeaders },
  }
})
