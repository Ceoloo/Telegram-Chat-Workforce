/**
 * Knowledge retrieval.
 *
 * A dependency-free lexical retriever (TF-style keyword overlap) over FAQ and
 * knowledge items, scoped by agent role. Returns snippets plus a confidence
 * score used by the answer-confidence policy:
 *   >= 0.80  answer automatically
 *   0.60–0.79 answer with qualification / ask to clarify
 *   < 0.60   escalate or say it could not be verified
 *
 * The interface (search + confidence) is stable, so this can later be swapped
 * for pgvector/embedding search without touching callers.
 */
import { all } from '../db/db.js';

const STOPWORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'but', 'is', 'are', 'was', 'were', 'be', 'been',
  'to', 'of', 'in', 'on', 'for', 'with', 'at', 'by', 'from', 'up', 'about', 'as',
  'i', 'you', 'he', 'she', 'it', 'we', 'they', 'my', 'your', 'me', 'do', 'does',
  'did', 'can', 'could', 'would', 'should', 'will', 'how', 'what', 'when', 'where',
  'why', 'which', 'who', 'that', 'this', 'these', 'those', 'have', 'has', 'had',
]);

function tokenize(text) {
  return String(text || '')
    .toLowerCase()
    .split(/\W+/)
    .filter((w) => w.length > 2 && !STOPWORDS.has(w));
}

function overlapScore(queryTokens, docTokens) {
  if (queryTokens.length === 0 || docTokens.length === 0) return 0;
  const docSet = new Set(docTokens);
  let hits = 0;
  for (const q of queryTokens) if (docSet.has(q)) hits += 1;
  // Normalise by query length, lightly reward longer overlaps.
  return hits / queryTokens.length;
}

/**
 * Search FAQ + knowledge for a workspace, optionally scoped to an agent role.
 * @returns {{items: Array, topScore: number, confidence: number}}
 */
export function searchKnowledge(workspaceId, query, agentRole = null, limit = 3) {
  const queryTokens = tokenize(query);
  if (queryTokens.length === 0) return { items: [], topScore: 0, confidence: 0 };

  const faqs = all(
    "SELECT id, question, answer, tags FROM faq_items WHERE workspace_id = ? AND status = 'published'",
    [workspaceId],
  );
  const knowledge = all(
    "SELECT id, title, content, category, agent_scope FROM knowledge_items WHERE workspace_id = ? AND status = 'published'",
    [workspaceId],
  );

  const candidates = [];

  for (const f of faqs) {
    const docText = `${f.question} ${f.answer} ${(f.tags || '')}`;
    const score = Math.max(
      overlapScore(queryTokens, tokenize(f.question)) * 1.15, // question match weighted
      overlapScore(queryTokens, tokenize(docText)),
    );
    if (score > 0)
      candidates.push({ type: 'faq', id: f.id, title: f.question, text: f.answer, score });
  }

  for (const k of knowledge) {
    let scope = [];
    try {
      scope = JSON.parse(k.agent_scope || '[]');
    } catch { /* ignore */ }
    if (agentRole && scope.length && !scope.includes(agentRole)) continue;
    const score = overlapScore(queryTokens, tokenize(`${k.title} ${k.content}`));
    if (score > 0)
      candidates.push({ type: 'knowledge', id: k.id, title: k.title, text: k.content, score });
  }

  candidates.sort((a, b) => b.score - a.score);
  const items = candidates.slice(0, limit);
  const topScore = items.length ? items[0].score : 0;

  // Map raw overlap to a calibrated confidence. Overlap of ~0.5 of query
  // terms is already a strong signal for short questions.
  const confidence = Math.min(1, topScore * 1.4);

  return { items, topScore, confidence };
}

/** Confidence → action band. */
export function confidenceBand(confidence) {
  if (confidence >= 0.8) return 'auto';
  if (confidence >= 0.6) return 'qualify';
  return 'escalate';
}
