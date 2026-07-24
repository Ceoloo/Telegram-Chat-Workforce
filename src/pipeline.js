/**
 * Message processing pipeline — the heart of the workforce.
 *
 * Implements the blueprint's predictable flow:
 *   receive → identify workspace/customer/conversation → store inbound →
 *   commands → moderate → classify → score agents → select lead →
 *   retrieve knowledge → policy → generate → approval gate →
 *   send reply → record outcome/analytics.
 *
 * `processMessage` is transport-agnostic: the Telegram gateway and the
 * dashboard "simulator" both call it. It returns the reply(s) to send.
 */
import { getWorkspace, getProducts } from './store.js';
import {
  upsertCustomer,
  upsertConversation,
  touchConversation,
  recordMessage,
  conversationHistory,
  audit,
  recordHandoff,
  recordOutcome,
  createApproval,
  createLead,
  setMarketingConsent,
} from './store.js';
import { classify } from './router/classifier.js';
import { selectLeadAgent } from './router/supervisor.js';
import { searchKnowledge, confidenceBand } from './knowledge/retrieval.js';
import { compileSystemPrompt, agentBadge } from './agents/promptCompiler.js';
import { generate } from './runtime/modelGateway.js';
import { approvalRequired, shouldEscalate } from './policy/engine.js';
import { handleCommand } from './commands.js';

/**
 * @param {object} input
 * @param {string} input.workspaceId
 * @param {object} input.from       telegram user object
 * @param {object} input.chat       telegram chat object
 * @param {string} input.text
 * @param {number} [input.messageId]
 * @param {boolean} [input.isNewMember]
 * @returns {Promise<{replies: {text:string, badge?:string}[], meta: object}>}
 */
export async function processMessage(input) {
  const { workspaceId, from, chat, text } = input;
  const workspace = getWorkspace(workspaceId);
  if (!workspace) throw new Error(`unknown workspace ${workspaceId}`);

  // Global kill switch.
  if (workspace.emergency_stop) {
    return { replies: [], meta: { stopped: true, reason: 'emergency_stop' } };
  }

  // 4. Load member profile + conversation.
  const customer = upsertCustomer(workspaceId, from);
  const conversation = upsertConversation(workspaceId, chat, customer.id);

  // 3/5. Store inbound message.
  recordMessage({
    workspaceId,
    conversationId: conversation.id,
    direction: 'inbound',
    sender: 'customer',
    telegramMessageId: input.messageId,
    text,
  });
  touchConversation(conversation.id);

  const chatType = chat.type || 'private';

  // Commands (/start, /help, /human, /stop, ...). These short-circuit.
  if (text && text.trim().startsWith('/')) {
    const cmdResult = await handleCommand({
      command: text.trim(),
      workspace,
      customer,
      conversation,
    });
    if (cmdResult) {
      for (const r of cmdResult.replies) {
        recordMessage({
          workspaceId,
          conversationId: conversation.id,
          direction: 'outbound',
          sender: 'system',
          text: r.text,
        });
      }
      return { replies: cmdResult.replies, meta: { command: text.trim(), ...cmdResult.meta } };
    }
  }

  // If a human has taken over this conversation, the AI stays silent.
  if (conversation.ai_paused) {
    audit(workspaceId, 'system', 'message_received_ai_paused', conversation.id);
    return { replies: [], meta: { aiPaused: true } };
  }

  // 6. Moderate (lightweight).
  const moderation = moderate(text);
  if (moderation.blocked) {
    return {
      replies: [{ text: "I'm not able to help with that request." }],
      meta: { moderation },
    };
  }

  // 7. Classify intent.
  const classification = classify(text, { chatType, isNewMember: input.isNewMember });

  // In group chats, apply community "should I speak?" gating.
  if (chatType !== 'private') {
    const speak = shouldSpeakInGroup({ text, classification, botMentioned: input.botMentioned });
    if (!speak.reply) {
      recordOutcome({ workspaceId, conversationId: conversation.id, intent: classification.primary_intent, resolved: 0 });
      return { replies: [], meta: { silentInGroup: true, reason: speak.reason, classification } };
    }
  }

  // 8. Preliminary knowledge scan (used by scoring). Re-scoped per agent later.
  const preScan = searchKnowledge(workspaceId, text, null, 3);

  // 9. Score eligible agents, select lead.
  const selection = selectLeadAgent(workspaceId, {
    classification,
    chatType,
    knowledgeConfidence: preScan.confidence,
  });
  const lead = selection.agent;
  if (!lead) {
    return { replies: [{ text: "Thanks for your message — I'll make sure the right person gets back to you." }], meta: { classification, noAgent: true } };
  }
  const cfg = lead.cfg;

  // Record handoff if the active agent changed.
  if (conversation.active_agent_id && conversation.active_agent_id !== lead.row.id) {
    recordHandoff(workspaceId, conversation.id, conversation.active_agent_id, lead.row.id, `intent=${classification.primary_intent}`);
  }
  touchConversation(conversation.id, {
    active_agent_id: lead.row.id,
    sentiment: classification.sentiment,
  });

  // 9b. Agent-scoped knowledge retrieval.
  const knowledge = cfg.capabilities?.search_knowledge
    ? searchKnowledge(workspaceId, text, cfg.role, 3)
    : { items: [], confidence: 0 };

  // 10/11. Escalation & approval policy.
  const escalation = shouldEscalate({
    classification,
    knowledgeConfidence: knowledge.confidence,
    agentCfg: cfg,
  });

  const meta = {
    classification,
    agent: { id: lead.row.id, name: cfg.name, role: cfg.role },
    selection: selection.ranked,
    knowledge: { confidence: round(knowledge.confidence), band: confidenceBand(knowledge.confidence), hits: knowledge.items.map((i) => i.title) },
    escalation,
  };

  if (escalation.escalate) {
    touchConversation(conversation.id, { ai_paused: 1, assigned_human: 'unassigned' });
    audit(workspaceId, `agent:${lead.row.id}`, 'escalated_to_human', conversation.id, { reason: escalation.reason });
    recordOutcome({ workspaceId, conversationId: conversation.id, agentId: lead.row.id, intent: classification.primary_intent, resolved: 0, escalated: 1, confidence: knowledge.confidence });
    const reply = {
      text: "Thanks — I'm connecting you with a member of our team who can help with this. They'll be with you shortly.",
      badge: cfg.visible ? agentBadge(cfg) : undefined,
    };
    recordMessage({ workspaceId, conversationId: conversation.id, direction: 'outbound', sender: 'agent', agentId: lead.row.id, text: reply.text, intent: classification.primary_intent });
    return { replies: [reply], meta: { ...meta, escalated: true } };
  }

  // Lead capture side-effect (sales).
  if (cfg.capabilities?.collect_lead && ['pricing', 'product_question', 'sales'].includes(classification.primary_intent)) {
    createLead({ workspaceId, customerId: customer.id, conversationId: conversation.id, stage: 'engaged', interest: classification.primary_intent, agentId: lead.row.id });
    touchConversation(conversation.id);
  }

  // 10. Build response with the model gateway.
  const products = cfg.capabilities?.recommend_product || cfg.capabilities?.create_order ? getProducts(workspaceId) : [];
  const system = compileSystemPrompt(cfg, {
    workspace,
    knowledge: knowledge.items.map((i) => i.text),
    customer,
    products,
  });
  const history = conversationHistory(conversation.id, 10);
  const messages = history
    .filter((h) => h.text)
    .map((h) => ({ role: h.direction === 'inbound' ? 'user' : 'assistant', content: h.text }));
  // Ensure the latest user turn is present.
  if (!messages.length || messages[messages.length - 1].role !== 'user') {
    messages.push({ role: 'user', content: text });
  }

  const gen = await generate({
    system,
    messages,
    temperature: cfg.model?.temperature,
    knowledge: knowledge.items.map((i) => i.text),
    badge: agentBadge(cfg),
  });

  let replyText = gen.text;
  meta.provider = gen.provider;

  // 11. Post-generation approval gate for risky follow-up actions.
  // (In this MVP the model only produces text; tool actions like discounts
  // are gated here as a demonstration of the approval flow.)
  if (/discount|coupon|% off/i.test(replyText) && !cfg.capabilities?.send_campaign) {
    const chk = approvalRequired(cfg, 'apply_discount', { workspaceMode: workspace.mode });
    if (chk.required) {
      const approvalId = createApproval({ workspaceId, conversationId: conversation.id, agentId: lead.row.id, type: 'apply_discount', summary: 'Agent proposed a discount', payload: { draft: replyText } });
      meta.approval = { id: approvalId, reason: chk.reason };
      replyText = "Let me check what I can offer you and get back to you shortly.";
    }
  }

  // Confidence-band qualification.
  if (cfg.capabilities?.search_knowledge && knowledge.items.length && confidenceBand(knowledge.confidence) === 'qualify') {
    replyText += "\n\nIf you need the exact details, I can confirm with the team.";
  }

  const reply = { text: replyText, badge: cfg.visible ? agentBadge(cfg) : undefined };

  recordMessage({
    workspaceId,
    conversationId: conversation.id,
    direction: 'outbound',
    sender: 'agent',
    agentId: lead.row.id,
    text: replyText,
    intent: classification.primary_intent,
    confidence: classification.confidence,
    meta: { provider: gen.provider },
  });
  recordOutcome({ workspaceId, conversationId: conversation.id, agentId: lead.row.id, intent: classification.primary_intent, resolved: 1, escalated: 0, confidence: knowledge.confidence });
  audit(workspaceId, `agent:${lead.row.id}`, 'replied', conversation.id, { intent: classification.primary_intent, provider: gen.provider });

  return { replies: [reply], meta };
}

// ── Helpers ──────────────────────────────────────────────────
function moderate(text) {
  const t = String(text || '').toLowerCase();
  const banned = ['kill yourself', 'child porn', 'make a bomb'];
  for (const b of banned) if (t.includes(b)) return { blocked: true, rule: b };
  return { blocked: false };
}

/** Community "should the bot reply in a group?" scoring. */
function shouldSpeakInGroup({ text, classification, botMentioned }) {
  if (botMentioned) return { reply: true, reason: 'mentioned' };
  const engageIntents = ['support', 'pricing', 'product_question', 'place_order', 'order_status', 'human', 'faq', 'new_member', 'refund'];
  if (engageIntents.includes(classification.primary_intent)) return { reply: true, reason: `intent=${classification.primary_intent}` };
  if (/\?$/.test(String(text).trim())) return { reply: true, reason: 'direct_question' };
  return { reply: false, reason: 'casual_chatter' };
}

const round = (n) => Math.round((n || 0) * 100) / 100;
