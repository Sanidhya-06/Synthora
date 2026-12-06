export type GeneratedAppFiles = {
  app: string
  css: string
}

export async function generateApp(prompt: string, signal: AbortSignal): Promise<GeneratedAppFiles> {
  const response = await fetch('/api/generate/', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt }),
    signal,
  })
  const result = await response.json() as GeneratedAppFiles | { error?: string }

  if (!response.ok) {
    throw new Error('error' in result && result.error ? result.error : 'App generation failed.')
  }

  if (!('app' in result) || typeof result.app !== 'string' || typeof result.css !== 'string') {
    throw new Error('The AI response did not include app source and CSS.')
  }

  return result
}
