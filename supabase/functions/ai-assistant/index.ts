// Proxy to the Claude Messages API for the app's AI features (DAR, Training,
// HR policy summary, Incidents, Reports). Request and response shapes are
// unchanged: the app sends { messages, model?, system?, max_tokens? } and reads
// data.content[0].text.
//
// Locked down:
// - caller must be a signed-in user; 30 calls per hour per user
// - model must be on the allowlist (others fall back to the default)
// - max_tokens capped at 2048
// - total message text (plus system prompt) capped at 40,000 characters
// - a caller-supplied system prompt is used only if it exactly matches one of
//   the fixed prompts the app sends; anything else gets the default prompt
import { requireCaller, rateLimit, HttpError, json, preflight, errorResponse } from '../_shared/auth.ts'

const DEFAULT_MODEL = 'claude-sonnet-4-6'
const ALLOWED_MODELS = new Set(['claude-sonnet-4-6', 'claude-haiku-5-5', 'claude-haiku-4-5'])
const MAX_TOKENS_CAP = 2048
const MAX_CHARS = 40_000

const DEFAULT_SYSTEM = 'You are a helpful assistant for a security workforce management platform.'

// Fixed system prompts used by the app. Keep in sync with the callers.
const ALLOWED_SYSTEM_PROMPTS = new Set([
  DEFAULT_SYSTEM,
  // src/pages/incidents/Incidents.jsx, incident trend analysis
  'You are a security operations analyst for a private security company. ' +
    'Analyze incident report data and produce grounded, honest analysis. ' +
    'You must not fabricate specifics that are not present in the narrative text provided to you. ' +
    'If data is thin — especially single incidents of a type — acknowledge the limited data clearly ' +
    'rather than writing confident-sounding language about patterns that do not exist. ' +
    'For a security operations context, a false or overstated recommendation is worse than ' +
    'an honest acknowledgment of limited data.',
])

// deno-lint-ignore no-explicit-any
function textLength(content: any): number {
  if (typeof content === 'string') return content.length
  if (Array.isArray(content)) {
    return content.reduce((n, block) => n + (typeof block?.text === 'string' ? block.text.length : 0), 0)
  }
  return 0
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return preflight()
  try {
    const caller = await requireCaller(req)
    await rateLimit(caller, 'ai-assistant', 30, 3600)

    const body = await req.json().catch(() => null)
    const messages = body?.messages
    if (!Array.isArray(messages) || messages.length === 0 || messages.length > 50) throw new HttpError(400, 'messages required')
    for (const m of messages) {
      if (m?.role !== 'user' && m?.role !== 'assistant') throw new HttpError(400, 'Invalid message role')
    }

    const model = ALLOWED_MODELS.has(body?.model) ? body.model : DEFAULT_MODEL
    const requested = Number(body?.max_tokens)
    const maxTokens = Number.isFinite(requested) && requested > 0 ? Math.min(Math.floor(requested), MAX_TOKENS_CAP) : 1024
    const system = typeof body?.system === 'string' && ALLOWED_SYSTEM_PROMPTS.has(body.system) ? body.system : DEFAULT_SYSTEM

    const totalChars = messages.reduce((n: number, m: { content: unknown }) => n + textLength(m.content), 0) + system.length
    if (totalChars > MAX_CHARS) throw new HttpError(413, 'Request is too long. Shorten the text and try again.')

    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': Deno.env.get('ANTHROPIC_API_KEY') ?? '',
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({ model, max_tokens: maxTokens, system, messages }),
    })
    const data = await response.json()
    // Upstream errors are passed through with status 200, as before (Incidents.jsx reads data.error).
    return json(data)
  } catch (err) {
    return errorResponse(err)
  }
})
