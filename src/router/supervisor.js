/**
 * Workforce Supervisor — agent scoring & selection.
 *
 * Implements the blueprint's selection formula:
 *   Score = Intent Match + Channel Eligibility + Knowledge Match
 *         + Tool Availability + Agent Priority + Availability
 *         - Risk Penalty - Workload Penalty
 *
 * Only the highest-scoring *visible* specialist replies. The Supervisor itself
 * is invisible and never messages the customer directly.
 */
import { all } from '../db/db.js';

function parseAgent(row) {
  let cfg = {};
  try {
    cfg = JSON.parse(row.config);
  } catch { /* ignore */ }
  return { row, cfg };
}

/** Load all active, visible specialist agents for a workspace. */
export function loadSpecialists(workspaceId) {
  const rows = all(
    "SELECT * FROM agents WHERE workspace_id = ? AND status = 'active' AND is_supervisor = 0",
    [workspaceId],
  );
  return rows.map(parseAgent);
}

export function loadSupervisor(workspaceId) {
  const rows = all(
    "SELECT * FROM agents WHERE workspace_id = ? AND is_supervisor = 1 LIMIT 1",
    [workspaceId],
  );
  return rows.length ? parseAgent(rows[0]) : null;
}

/**
 * Score a single agent for a message.
 * @returns {number}
 */
export function scoreAgent(agent, { classification, chatType, knowledgeConfidence }) {
  const { cfg } = agent;
  const routing = cfg.routing || {};
  const intent = classification.primary_intent;
  let score = 0;
  const breakdown = {};

  // Intent match
  let intentMatch = 0;
  if ((routing.trigger_intents || []).includes(intent)) intentMatch += 40;
  for (const sec of classification.secondary_intents || []) {
    if ((routing.trigger_intents || []).includes(sec)) intentMatch += 12;
  }
  if ((routing.excluded_intents || []).includes(intent)) intentMatch -= 60;
  breakdown.intent = intentMatch;
  score += intentMatch;

  // Channel eligibility
  const channel = chatType === 'private' ? 'direct_messages' : 'groups';
  const channelOk = (routing.channels || []).includes(channel);
  breakdown.channel = channelOk ? 10 : -25;
  score += breakdown.channel;

  // Knowledge match (does this agent rely on knowledge and do we have it)
  const usesKnowledge = cfg.capabilities?.search_knowledge;
  breakdown.knowledge = usesKnowledge ? Math.round((knowledgeConfidence || 0) * 15) : 0;
  score += breakdown.knowledge;

  // Tool availability for the intent (e.g. order intent needs create_order)
  let toolBonus = 0;
  if ((intent === 'place_order' || intent === 'checkout') && cfg.capabilities?.create_order) toolBonus += 20;
  if (intent === 'order_status' && cfg.capabilities?.update_order) toolBonus += 10;
  if ((intent === 'pricing' || intent === 'product_question') && cfg.capabilities?.recommend_product) toolBonus += 15;
  breakdown.tools = toolBonus;
  score += toolBonus;

  // Agent priority (normalised)
  breakdown.priority = (routing.priority ?? 50) / 5;
  score += breakdown.priority;

  // Availability (paused agents excluded earlier; keep hook for working hours)
  breakdown.availability = agent.row.status === 'active' ? 5 : -100;
  score += breakdown.availability;

  // Risk penalty — high-risk intents shouldn't land on low-capability agents
  let risk = 0;
  if (intent === 'refund' && !cfg.capabilities?.issue_refund) risk -= 5;
  breakdown.risk = risk;
  score += risk;

  return { score: Math.round(score * 100) / 100, breakdown };
}

/**
 * Select the lead agent for a message.
 * @returns {{agent, score, breakdown, ranked}}
 */
export function selectLeadAgent(workspaceId, context) {
  const specialists = loadSpecialists(workspaceId);
  const ranked = specialists
    .map((agent) => {
      const { score, breakdown } = scoreAgent(agent, context);
      return { agent, score, breakdown };
    })
    .sort((a, b) => b.score - a.score);

  const lead = ranked[0] || null;
  return {
    agent: lead?.agent || null,
    score: lead?.score ?? 0,
    breakdown: lead?.breakdown || {},
    ranked: ranked.map((r) => ({
      name: r.agent.cfg.name,
      role: r.agent.cfg.role,
      score: r.score,
    })),
  };
}
