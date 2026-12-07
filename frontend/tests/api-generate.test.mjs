import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { Readable } from 'node:stream'
import { generateApp } from '../vite.config.ts'
import { generateApp as requestGeneratedApp } from '../src/services/generateApp.ts'
import { createProjectTree } from '../src/services/webContainer.ts'
import { SCAFFOLD_FILES } from '../src/contract/constants.ts'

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

const generatedText = '<<<APP>>>\nexport default function App() { return <main>Preview</main> }\n<<<CSS>>>\nmain { color: rebeccapurple; }'

class MockResponse extends EventEmitter {
  statusCode = 200
  writableEnded = false
  destroyed = false
  headers = new Map()
  body = ''

  setHeader(name, value) {
    this.headers.set(name, value)
  }

  end(body) {
    this.body = body
    this.writableEnded = true
  }
}

function createRequest(prompt = 'Create an app') {
  const request = Readable.from([JSON.stringify({ prompt })])
  request.method = 'POST'
  return request
}

async function runGenerate(prompt) {
  const response = new MockResponse()
  await generateApp(createRequest(prompt), response, config)
  return { response, body: JSON.parse(response.body) }
}

test('generate endpoint preserves the app/css response using the mocked Gemini provider', async () => {
  const originalFetch = globalThis.fetch
  const originalLog = console.info
  const calls = []
  const logs = []
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options })
    return Response.json({
      choices: [{ message: { content: generatedText } }],
      usage: { prompt_tokens: 20, completion_tokens: 40 },
    })
  }
  console.info = (entry) => logs.push(entry)

  try {
    const { response, body } = await runGenerate('Create an app')
    assert.equal(response.statusCode, 200)
    assert.deepEqual(Object.keys(body).sort(), ['app', 'css'])
    assert.match(body.app, /export default function App/)
    assert.match(body.css, /rebeccapurple/)
    const providerFetch = globalThis.fetch
    globalThis.fetch = async (url) => {
      assert.equal(url, '/api/generate/')
      return Response.json(body)
    }
    try {
      const clientFiles = await requestGeneratedApp('Create an app', new AbortController().signal)
      assert.deepEqual(clientFiles, body)
      const previewTree = createProjectTree(clientFiles)
      assert.equal(previewTree.src.directory['App.jsx'].file.contents, body.app)
      assert.equal(previewTree.src.directory['style.css'].file.contents, body.css)
      assert.deepEqual(Object.keys(SCAFFOLD_FILES), ['package.json', 'index.html', 'src/main.jsx'])
      assert.equal(previewTree['package.json'].file.contents, SCAFFOLD_FILES['package.json'])
      assert.equal(previewTree['index.html'].file.contents, SCAFFOLD_FILES['index.html'])
      assert.equal(previewTree.src.directory['main.jsx'].file.contents, SCAFFOLD_FILES['src/main.jsx'])
      assert.equal(previewTree.src.directory['App.jsx'].file.contents, body.app)
      assert.equal(previewTree.src.directory['style.css'].file.contents, body.css)
    } finally {
      globalThis.fetch = providerFetch
    }
    assert.equal(calls.length, 1)
    assert.match(calls[0].url, /gemini\.test/)
    const providerRequest = JSON.parse(calls[0].options.body)
    assert.equal(providerRequest.model, 'gemini-test-model')
    assert.equal(providerRequest.max_tokens, 8192)
    assert.equal(providerRequest.messages[0].role, 'system')
    assert.equal(providerRequest.messages[1].content, 'Create an app')
    assert.ok(calls[0].options.signal instanceof AbortSignal)
    assert.equal(JSON.parse(logs[0]).role, 'coder')
    assert.equal(JSON.parse(logs[0]).provider, 'gemini')
  } finally {
    globalThis.fetch = originalFetch
    console.info = originalLog
  }
})

test('generate endpoint uses Groq after mocked Gemini 429 and still returns app/css', async () => {
  const originalFetch = globalThis.fetch
  const originalLog = console.info
  const urls = []
  const providerBodies = []
  const logs = []
  globalThis.fetch = async (url, options) => {
    urls.push(url)
    providerBodies.push(JSON.parse(options.body))
    if (urls.length === 1) return new Response('rate limited', { status: 429 })
    return Response.json({ choices: [{ message: { content: generatedText } }] })
  }
  console.info = (entry) => logs.push(entry)

  try {
    const { response, body } = await runGenerate('Create an app')
    assert.deepEqual(urls.map((url) => new URL(url).host), ['gemini.test', 'groq.test'])
    assert.equal(response.statusCode, 200)
    assert.ok(providerBodies.every((body) => body.max_tokens === 8192))
    assert.deepEqual(Object.keys(body).sort(), ['app', 'css'])
    assert.match(body.app, /<main>Preview<\/main>/)
    assert.match(body.css, /rebeccapurple/)
    assert.equal(JSON.parse(logs[0]).role, 'coder')
    assert.equal(JSON.parse(logs[0]).provider, 'groq')
  } finally {
    globalThis.fetch = originalFetch
    console.info = originalLog
  }
})

test('generate endpoint retains prompt validation and skips provider calls for an empty prompt', async () => {
  const originalFetch = globalThis.fetch
  let calls = 0
  globalThis.fetch = async () => {
    calls += 1
    throw new Error('Provider should not be called')
  }

  try {
    const { response, body } = await runGenerate('  ')
    assert.equal(response.statusCode, 400)
    assert.equal(body.error, 'Enter a prompt before generating.')
    assert.equal(calls, 0)
  } finally {
    globalThis.fetch = originalFetch
  }
})
