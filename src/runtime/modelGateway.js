/**
 * Model gateway — provider-neutral.
 *
 * No agent contains a hardcoded model name; agents describe intent and this
 * gateway selects a provider/model and applies a fallback. Two providers:
 *   - "mock":      deterministic, no API key. Grounds replies in the supplied
 *                  knowledge so the whole platform is demoable offline.
 *   - "anthropic": calls the Claude Messages API via fetch (no SDK dependency).
 */
import { config, liveModelEnabled } from '../config.js';

/**
 * @typedef {Object} GenerateInput
 * @property {string} system      compiled system prompt
 * @property {{role:'user'|'assistant', content:string}[]} messages
 * @property {number} [temperature]
 * @property {number} [maxTokens]
 * @property {string[]} [knowledge] raw knowledge snippets (used by mock)
 * @property {string} [badge]       agent identity badge (used by mock)
 */

/** @param {GenerateInput} input */
export async function generate(input) {
  const provider = liveModelEnabled() ? 'anthropic' : 'mock';
  try {
    if (provider === 'anthropic') return await anthropicGenerate(input);
    return mockGenerate(input);
  } catch (err) {
    // Fallback provider: never leave the customer without a reply.
    console.error('[modelGateway] provider error, falling back to mock:', err.message);
    return { ...mockGenerate(input), fallback: true, error: err.message };
  }
}

// ── Anthropic provider ──────────────────────────────────────
async function anthropicGenerate(input) {
  const body = {
    model: config.model.name,
    max_tokens: input.maxTokens || 600,
    temperature: input.temperature ?? config.model.temperature,
    system: input.system,
    messages: input.messages.map((m) => ({ role: m.role, content: m.content })),
  };
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': config.model.anthropicApiKey,
      'anthropic-version': config.model.anthropicVersion,
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`anthropic ${res.status}: ${text.slice(0, 200)}`);
  }
  const data = await res.json();
  const text = (data.content || [])
    .filter((b) => b.type === 'text')
    .map((b) => b.text)
    .join('\n')
    .trim();
  return { text, provider: 'anthropic', model: config.model.name };
}

// ── Mock provider ───────────────────────────────────────────
// Deterministic, grounded, persona-aware. Good enough to demo routing,
// knowledge grounding and the full pipeline without any API key.
function mockGenerate(input) {
  const lastUser = [...input.messages].reverse().find((m) => m.role === 'user');
  const question = (lastUser?.content || '').trim();
  const knowledge = input.knowledge || [];

  let body;
  if (knowledge.length) {
    // Ground the answer in the single most relevant snippet.
    const snippet = knowledge[0];
    body = summarise(snippet, question);
  } else {
    body = personaFallback(input.system, question);
  }

  return { text: body, provider: 'mock', model: 'mock-1' };
}

/** Produce a short grounded answer from a knowledge snippet. */
function summarise(snippet, question) {
  // Return the most relevant 1–2 sentences from the snippet.
  const sentences = snippet.split(/(?<=[.!?])\s+/).filter(Boolean);
  const q = question.toLowerCase();
  const qWords = new Set(q.split(/\W+/).filter((w) => w.length > 3));
  const scored = sentences
    .map((s) => {
      const sw = s.toLowerCase();
      let score = 0;
      for (const w of qWords) if (sw.includes(w)) score += 1;
      return { s, score };
    })
    .sort((a, b) => b.score - a.score);
  const top = scored.slice(0, 2).filter((x, i) => x.score > 0 || i === 0).map((x) => x.s);
  return top.join(' ').trim();
}

function personaFallback(system, question) {
  const sys = (system || '').toLowerCase();
  if (/order specialist/.test(sys)) {
    return "I can help you place or track an order. Would you like to browse our products, or do you have an order number to check?";
  }
  if (/sales specialist/.test(sys)) {
    return "Happy to help you find the right fit. Could you tell me a bit about what you're looking for and your team size?";
  }
  if (/community manager/.test(sys)) {
    return "Welcome! 👋 Great to have you here. Feel free to introduce yourself and ask anything.";
  }
  if (/support specialist/.test(sys)) {
    return "Thanks for reaching out — I want to make sure I get this right. Could you share a little more detail so I can help or connect you with the right person?";
  }
  if (question) {
    return "Thanks for your message. I want to make sure I give you accurate information — let me check on that, or I can connect you with a teammate. Could you share a bit more detail?";
  }
  return "Hi! How can I help you today?";
}

export function activeProvider() {
  return liveModelEnabled() ? 'anthropic' : 'mock';
}
