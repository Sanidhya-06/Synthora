import test from 'node:test'
import assert from 'node:assert/strict'
import { callConfiguredProviders, callLLM } from '../src/providers/callLLM.ts'
import { AppError } from '../src/contract/errors.ts'

const config = {
  gemini: {
    apiKey: 'gemini-test-key',
    baseUrl: 'https://gemini.test/v1beta/openai/',
    model: 'gemini-test-model',
  },
  groq: {
    apiKey: 'groq-test-key',
    baseUrl: 'https://groq.test/openai/v1',
    model: 'groq-test-model',
  },
}

const messages = [{ role: 'user', content: 'test prompt' }]

test('Gemini 429 falls back to Groq and logs the actual provider without prompt data', async () => {
  const calls = []
  const logs = []
  const fetcher = async (url, options) => {
    calls.push({ url, options })
    if (calls.length === 1) return new Response('rate limited', { status: 429 })
    return Response.json({
      choices: [{ message: { content: 'Groq generated text' } }],
      usage: { prompt_tokens: 12, completion_tokens: 8 },
    })
  }

  const response = await callConfiguredProviders('planner', messages, 'trace-test', config, undefined, fetcher, (entry) => logs.push(entry))

  assert.equal(calls.length, 2)
  assert.match(calls[0].url, /gemini\.test/)
  assert.match(calls[1].url, /groq\.test/)
  assert.equal(response.text, 'Groq generated text')
  assert.equal(response.provider, 'groq')
  assert.equal(response.model, 'groq-test-model')
  assert.equal(response.tokensIn, 12)
  assert.equal(response.tokensOut, 8)
  assert.equal(response.traceId, 'trace-test')
  assert.deepEqual(Object.keys(response).sort(), ['model', 'provider', 'text', 'tokensIn', 'tokensOut', 'traceId'])
  assert.ok(calls.every(({ options }) => options.signal instanceof AbortSignal))
  const logEntry = JSON.parse(logs[0])
  assert.deepEqual(logEntry, {
    provider: 'groq',
    model: 'groq-test-model',
    role: 'planner',
    tokensIn: 12,
    tokensOut: 8,
    latencyMs: logEntry.latencyMs,
    traceId: 'trace-test',
  })
  assert.equal(typeof logEntry.latencyMs, 'number')
  assert.doesNotMatch(logs[0], /test prompt|test-key|Groq generated text/)
})

test('Gemini 503 falls back to Groq', async () => {
  const providers = []
  const response = await callConfiguredProviders('coder', messages, 'trace-503', config, undefined, async (url) => {
    providers.push(url)
    return providers.length === 1
      ? new Response('temporarily unavailable', { status: 503 })
      : Response.json({ choices: [{ message: { content: 'Groq recovery' } }] })
  }, () => {})

  assert.equal(providers.length, 2)
  assert.match(providers[0], /gemini\.test/)
  assert.match(providers[1], /groq\.test/)
  assert.equal(response.provider, 'groq')
  assert.equal(response.text, 'Groq recovery')
})

test('Gemini success does not call Groq and normalizes response fields', async () => {
  const calls = []
  const fetcher = async (url) => {
    calls.push(url)
    return Response.json({
      choices: [{ message: { content: 'Gemini generated text' } }],
      usage: { prompt_tokens: 5, completion_tokens: 3 },
    })
  }
  const response = await callConfiguredProviders('coder', messages, 'trace-gemini', config, undefined, fetcher, () => {})

  assert.equal(calls.length, 1)
  assert.equal(response.provider, 'gemini')
  assert.equal(response.text, 'Gemini generated text')
  assert.equal(response.tokensIn, 5)
  assert.equal(response.tokensOut, 3)
})

test('Groq failure after Gemini 429 throws a typed AppError preserving the primary failure', async () => {
  let calls = 0
  await assert.rejects(
    callConfiguredProviders('validator', messages, 'trace-failure', config, undefined, async () => {
      calls += 1
      return calls === 1
        ? new Response('rate limited', { status: 429 })
        : new Response('provider unavailable', { status: 503 })
    }, () => {}),
    (error) => {
      assert.ok(error instanceof AppError)
      assert.equal(error.code, 'PROVIDER_ERROR')
      assert.match(error.message, /fallback failed/i)
      assert.ok(error.cause instanceof AppError)
      assert.equal(error.cause.details.status, 429)
      assert.equal(error.details.fallback.details.status, 503)
      return true
    },
  )
  assert.equal(calls, 2)
})

test('aborted Gemini request does not trigger Groq fallback', async () => {
  const controller = new AbortController()
  let calls = 0
  const pending = callConfiguredProviders('planner', messages, 'trace-abort', config, controller.signal, async () => {
    calls += 1
    controller.abort()
    throw new DOMException('Aborted', 'AbortError')
  }, () => {})

  await assert.rejects(pending, (error) => error instanceof AppError && error.code === 'CANCELLED')
  assert.equal(calls, 1)
})

test('missing Gemini credentials use Groq when its credentials are present', async () => {
  let calls = 0
  const response = await callConfiguredProviders('planner', messages, 'trace-missing-gemini', {
    ...config,
    gemini: { ...config.gemini, apiKey: '' },
  }, undefined, async (url) => {
    calls += 1
    assert.match(url, /groq\.test/)
    return Response.json({ choices: [{ message: { content: 'Groq without Gemini credentials' } }] })
  }, () => {})

  assert.equal(calls, 1)
  assert.equal(response.provider, 'groq')
  assert.equal(response.text, 'Groq without Gemini credentials')
})

test('missing credentials return a typed error without making a provider request', async () => {
  let calls = 0
  await assert.rejects(
    callConfiguredProviders('planner', messages, 'trace-missing', {
      ...config,
      gemini: { ...config.gemini, apiKey: '' },
      groq: { ...config.groq, apiKey: '' },
    }, undefined, async () => { calls += 1; throw new Error('unexpected request') }, () => {}),
    (error) => error instanceof AppError && error.code === 'PROVIDER_ERROR' && /credentials/i.test(error.message),
  )
  assert.equal(calls, 0)
})

test('callLLM uses the shared proxy and returns its normalized response', async () => {
  const originalFetch = globalThis.fetch
  let request
  globalThis.fetch = async (url, options) => {
    request = { url, options }
    return Response.json({
      text: 'Groq generated text',
      provider: 'groq',
      model: 'groq-test-model',
      tokensIn: 2,
      tokensOut: 4,
      traceId: JSON.parse(options.body).traceId,
    })
  }

  try {
    const response = await callLLM('planner', messages)
    assert.equal(request.url, '/api/llm')
    assert.equal(JSON.parse(request.options.body).role, 'planner')
    assert.equal(response.text, 'Groq generated text')
    assert.equal(response.provider, 'groq')
    assert.equal(response.model, 'groq-test-model')
  } finally {
    globalThis.fetch = originalFetch
  }
})
