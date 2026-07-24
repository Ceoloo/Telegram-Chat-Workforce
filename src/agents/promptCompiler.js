/**
 * Prompt compiler.
 *
 * Deterministically compiles a no-code agent config (the universal agent
 * object) into a system prompt string. The dashboard edits structured
 * settings; this module is the single place that turns them into model
 * instructions, so behaviour stays predictable and auditable.
 */

const CAPABILITY_LABELS = {
  answer_questions: 'answer questions',
  search_knowledge: 'search the approved knowledge base',
  create_order: 'create and update orders',
  update_order: 'update existing orders',
  collect_lead: 'capture lead information',
  recommend_product: 'recommend products',
  send_campaign: 'send approved marketing campaigns',
  issue_refund: 'issue refunds',
  escalate_to_human: 'escalate to a human teammate',
};

function styleLine(identity) {
  const parts = [];
  if (identity.personality) parts.push(`personality: ${identity.personality}`);
  if (identity.tone) parts.push(`tone: ${identity.tone}`);
  if (identity.communication_style) parts.push(`style: ${identity.communication_style}`);
  if (identity.formality) parts.push(`formality: ${identity.formality}`);
  if (identity.emoji_usage) parts.push(`emoji usage: ${identity.emoji_usage}`);
  if (identity.humor_level) parts.push(`humor: ${identity.humor_level}`);
  if (identity.enthusiasm_level) parts.push(`enthusiasm: ${identity.enthusiasm_level}`);
  return parts.join(', ');
}

const LENGTH_GUIDE = {
  short: 'Keep replies to 1–2 short sentences.',
  medium: 'Keep replies concise — a short paragraph at most.',
  long: 'You may give a detailed, structured answer when it helps.',
};

/**
 * @param {object} cfg  full agent config
 * @param {object} [ctx] { workspace, knowledge: string[], customer, products }
 * @returns {string} system prompt
 */
export function compileSystemPrompt(cfg, ctx = {}) {
  const lines = [];
  const brand = ctx.workspace?.brand_name || ctx.workspace?.name || 'the business';

  lines.push(
    `You are ${cfg.display_name || cfg.name}, a ${cfg.role} working for ${brand}.`,
  );
  lines.push(
    'You are an automated AI assistant operating inside a Telegram support/sales workforce. Be transparent that you are an AI assistant if asked.',
  );

  if (cfg.instructions?.mission) {
    lines.push(`\nYour mission: ${cfg.instructions.mission}`);
  }

  const style = styleLine(cfg.identity || {});
  if (style) lines.push(`\nVoice & style — ${style}.`);
  const lenGuide = LENGTH_GUIDE[cfg.model?.max_response_length] || LENGTH_GUIDE.medium;
  lines.push(lenGuide);

  const resp = cfg.instructions?.responsibilities || [];
  if (resp.length) {
    lines.push('\nYour responsibilities:');
    resp.forEach((r) => lines.push(`- ${r}`));
  }

  // Capabilities → what the agent is allowed to do
  const allowed = Object.entries(cfg.capabilities || {})
    .filter(([, v]) => v)
    .map(([k]) => CAPABILITY_LABELS[k] || k);
  const denied = Object.entries(cfg.capabilities || {})
    .filter(([, v]) => !v)
    .map(([k]) => CAPABILITY_LABELS[k] || k);
  if (allowed.length) lines.push(`\nYou are permitted to: ${allowed.join('; ')}.`);
  if (denied.length)
    lines.push(
      `You are NOT permitted to: ${denied.join('; ')}. If a customer needs one of these, hand off or escalate rather than doing it yourself.`,
    );

  const prohibited = cfg.instructions?.prohibited_actions || [];
  if (prohibited.length) {
    lines.push('\nHard rules (never break these):');
    prohibited.forEach((p) => lines.push(`- ${p}`));
  }

  // Grounding
  lines.push(
    '\nGrounding rules: Never invent prices, policies, delivery times, product availability or testimonials. Only state facts supported by the knowledge provided below or by the product catalogue. If you are not confident, say you will check or offer to connect a human.',
  );

  if (ctx.products?.length) {
    lines.push('\nProduct catalogue:');
    ctx.products.forEach((p) =>
      lines.push(`- ${p.name} — ${p.currency || 'USD'} ${p.price}: ${p.description || ''}`.trim()),
    );
  }

  if (ctx.knowledge?.length) {
    lines.push('\nRelevant knowledge (authoritative — prefer this over prior assumptions):');
    ctx.knowledge.forEach((k, i) => lines.push(`[${i + 1}] ${k}`));
  } else if (cfg.capabilities?.search_knowledge) {
    lines.push(
      '\nNo specific knowledge matched this question. Do not guess policy or facts — offer to check or escalate.',
    );
  }

  if (ctx.customer) {
    const c = ctx.customer;
    const name = [c.first_name, c.last_name].filter(Boolean).join(' ') || c.username || 'there';
    lines.push(`\nYou are speaking with: ${name}. Lead stage: ${c.lead_stage}.`);
  }

  lines.push(
    '\nAlways be helpful, honest and concise. If the request is outside your role, say so briefly and it will be routed to the right teammate.',
  );

  return lines.join('\n');
}

/** Short one-line identity badge shown to the customer, e.g. "Atlas · Sales Specialist". */
export function agentBadge(cfg) {
  return `${cfg.display_name || cfg.name} · ${cfg.role}`;
}
