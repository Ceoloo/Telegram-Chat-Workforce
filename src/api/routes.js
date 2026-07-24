/**
 * Dashboard REST API handlers. Pure functions of (params, body) → json.
 */
import { get, all, update, insert, uuid, now } from '../db/db.js';
import { processMessage } from '../pipeline.js';
import { activeProvider } from '../runtime/modelGateway.js';
import { telegramEnabled, config } from '../config.js';
import { DEFAULT_WORKSPACE_ID } from '../db/seed.js';

const WS = DEFAULT_WORKSPACE_ID;

export const routes = {
  // ── Overview / analytics ───────────────────────────────────
  'GET /api/overview': () => {
    const today = new Date().toISOString().slice(0, 10);
    const msgs = get("SELECT COUNT(*) n FROM messages WHERE workspace_id=? AND substr(created_at,1,10)=?", [WS, today]).n;
    const inbound = get("SELECT COUNT(*) n FROM messages WHERE workspace_id=? AND direction='inbound' AND substr(created_at,1,10)=?", [WS, today]).n;
    const outcomes = all("SELECT resolved, escalated FROM agent_outcomes WHERE workspace_id=? AND substr(created_at,1,10)=?", [WS, today]);
    const resolved = outcomes.filter((o) => o.resolved).length;
    const escalated = outcomes.filter((o) => o.escalated).length;
    const resolutionRate = outcomes.length ? Math.round((resolved / outcomes.length) * 100) : 0;
    const orders = get("SELECT COUNT(*) n FROM orders WHERE workspace_id=?", [WS]).n;
    const leads = get("SELECT COUNT(*) n FROM leads WHERE workspace_id=?", [WS]).n;
    const openConvos = get("SELECT COUNT(*) n FROM conversations WHERE workspace_id=? AND status='open'", [WS]).n;
    const needHelp = get("SELECT COUNT(*) n FROM conversations WHERE workspace_id=? AND ai_paused=1", [WS]).n;
    const pendingApprovals = get("SELECT COUNT(*) n FROM approvals WHERE workspace_id=? AND status='pending'", [WS]).n;
    const agents = get("SELECT COUNT(*) n FROM agents WHERE workspace_id=? AND status='active'", [WS]).n;

    const perAgent = all(
      `SELECT a.name, a.role, a.visible,
              (SELECT COUNT(*) FROM agent_outcomes o WHERE o.agent_id=a.id AND substr(o.created_at,1,10)=?) handled,
              (SELECT COUNT(*) FROM agent_outcomes o WHERE o.agent_id=a.id AND o.escalated=1) escalations
       FROM agents a WHERE a.workspace_id=? ORDER BY handled DESC`,
      [today, WS],
    );

    return {
      messages_today: msgs,
      inbound_today: inbound,
      resolution_rate: resolutionRate,
      resolved,
      escalated,
      orders,
      leads,
      open_conversations: openConvos,
      conversations_needing_help: needHelp,
      pending_approvals: pendingApprovals,
      active_agents: agents,
      model_provider: activeProvider(),
      telegram_connected: telegramEnabled(),
      per_agent: perAgent,
    };
  },

  // ── Agents ─────────────────────────────────────────────────
  'GET /api/agents': () => {
    const rows = all("SELECT * FROM agents WHERE workspace_id=? ORDER BY is_supervisor DESC, priority DESC", [WS]);
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      role: r.role,
      department: r.department,
      is_supervisor: !!r.is_supervisor,
      visible: !!r.visible,
      status: r.status,
      priority: r.priority,
      config: safeParse(r.config),
      handled_today: get("SELECT COUNT(*) n FROM agent_outcomes WHERE agent_id=? AND substr(created_at,1,10)=?", [r.id, new Date().toISOString().slice(0, 10)]).n,
    }));
  },

  'GET /api/agents/:id': ({ params }) => {
    const r = get("SELECT * FROM agents WHERE id=? AND workspace_id=?", [params.id, WS]);
    if (!r) return { _status: 404, error: 'not found' };
    return { id: r.id, name: r.name, role: r.role, status: r.status, config: safeParse(r.config) };
  },

  'PUT /api/agents/:id': ({ params, body }) => {
    const r = get("SELECT * FROM agents WHERE id=? AND workspace_id=?", [params.id, WS]);
    if (!r) return { _status: 404, error: 'not found' };
    const patch = { updated_at: now() };
    if (body.status && ['active', 'paused'].includes(body.status)) patch.status = body.status;
    if (body.config) {
      patch.config = JSON.stringify(body.config);
      if (body.config.name) patch.name = body.config.name;
      if (body.config.role) patch.role = body.config.role;
      if (body.config.routing?.priority != null) patch.priority = body.config.routing.priority;
      if (body.config.visible != null) patch.visible = body.config.visible ? 1 : 0;
      patch.version = r.version + 1;
    }
    update('agents', params.id, patch);
    return { ok: true };
  },

  // ── Conversations / inbox ──────────────────────────────────
  'GET /api/conversations': () => {
    const rows = all(
      `SELECT c.*, cu.first_name, cu.username, a.name AS agent_name,
              (SELECT text FROM messages m WHERE m.conversation_id=c.id ORDER BY created_at DESC LIMIT 1) last_text
       FROM conversations c
       LEFT JOIN customers cu ON cu.id=c.customer_id
       LEFT JOIN agents a ON a.id=c.active_agent_id
       WHERE c.workspace_id=? ORDER BY c.updated_at DESC LIMIT 100`,
      [WS],
    );
    return rows.map((r) => ({
      id: r.id,
      customer: r.first_name || r.username || r.telegram_chat_id,
      chat_type: r.chat_type,
      status: r.status,
      ai_paused: !!r.ai_paused,
      assigned_human: r.assigned_human,
      agent: r.agent_name,
      sentiment: r.sentiment,
      last_text: r.last_text,
      updated_at: r.updated_at,
    }));
  },

  'GET /api/conversations/:id': ({ params }) => {
    const c = get("SELECT * FROM conversations WHERE id=? AND workspace_id=?", [params.id, WS]);
    if (!c) return { _status: 404, error: 'not found' };
    const messages = all("SELECT * FROM messages WHERE conversation_id=? ORDER BY created_at ASC", [params.id]);
    const customer = c.customer_id ? get("SELECT * FROM customers WHERE id=?", [c.customer_id]) : null;
    const handoffs = all("SELECT * FROM agent_handoffs WHERE conversation_id=? ORDER BY created_at ASC", [params.id]);
    return {
      conversation: { id: c.id, status: c.status, ai_paused: !!c.ai_paused, assigned_human: c.assigned_human, chat_type: c.chat_type, sentiment: c.sentiment },
      customer: customer && {
        name: [customer.first_name, customer.last_name].filter(Boolean).join(' ') || customer.username,
        username: customer.username,
        lead_stage: customer.lead_stage,
        tags: safeParse(customer.tags, []),
        marketing_opt_in: !!customer.marketing_opt_in,
        lifetime_value: customer.lifetime_value,
      },
      messages: messages.map((m) => ({ direction: m.direction, sender: m.sender, text: m.text, intent: m.intent, agent_id: m.agent_id, created_at: m.created_at })),
      handoffs,
    };
  },

  'POST /api/conversations/:id/pause': ({ params }) => {
    update('conversations', params.id, { ai_paused: 1, assigned_human: 'unassigned', updated_at: now() });
    return { ok: true };
  },
  'POST /api/conversations/:id/resume': ({ params }) => {
    update('conversations', params.id, { ai_paused: 0, assigned_human: null, updated_at: now() });
    return { ok: true };
  },
  'POST /api/conversations/:id/resolve': ({ params }) => {
    update('conversations', params.id, { status: 'resolved', updated_at: now() });
    return { ok: true };
  },
  'POST /api/conversations/:id/reply': ({ params, body }) => {
    const c = get("SELECT * FROM conversations WHERE id=?", [params.id]);
    if (!c) return { _status: 404, error: 'not found' };
    insert('messages', {
      id: uuid(), workspace_id: WS, conversation_id: params.id,
      direction: 'outbound', sender: 'human', telegram_message_id: null,
      text: body.text || '', agent_id: null, intent: null, confidence: null,
      meta: '{}', created_at: now(),
    });
    return { ok: true, note: 'Stored. In production this is delivered via the Telegram gateway.' };
  },

  // ── Knowledge ──────────────────────────────────────────────
  'GET /api/knowledge': () => ({
    faqs: all("SELECT * FROM faq_items WHERE workspace_id=? ORDER BY created_at DESC", [WS]).map((f) => ({ ...f, tags: safeParse(f.tags, []) })),
    knowledge: all("SELECT * FROM knowledge_items WHERE workspace_id=? ORDER BY created_at DESC", [WS]).map((k) => ({ ...k, agent_scope: safeParse(k.agent_scope, []) })),
  }),

  'POST /api/knowledge/faq': ({ body }) => {
    if (!body.question || !body.answer) return { _status: 400, error: 'question and answer required' };
    const id = uuid(); const ts = now();
    insert('faq_items', { id, workspace_id: WS, question: body.question, answer: body.answer, tags: JSON.stringify(body.tags || []), status: 'published', created_at: ts, updated_at: ts });
    return { ok: true, id };
  },

  'DELETE /api/knowledge/faq/:id': ({ params }) => {
    update('faq_items', params.id, { status: 'archived', updated_at: now() });
    return { ok: true };
  },

  // ── Products ───────────────────────────────────────────────
  'GET /api/products': () => all("SELECT * FROM products WHERE workspace_id=? ORDER BY price ASC", [WS]).map((p) => ({ ...p, tags: safeParse(p.tags, []) })),

  // ── Approvals ──────────────────────────────────────────────
  'GET /api/approvals': () => all("SELECT * FROM approvals WHERE workspace_id=? ORDER BY created_at DESC LIMIT 50", [WS]).map((a) => ({ ...a, payload: safeParse(a.payload, {}) })),
  'POST /api/approvals/:id/decision': ({ params, body }) => {
    const decision = body.decision === 'approve' ? 'approved' : 'rejected';
    update('approvals', params.id, { status: decision, decided_by: 'dashboard', decided_at: now() });
    return { ok: true, status: decision };
  },

  // ── Audit ──────────────────────────────────────────────────
  'GET /api/audit': () => all("SELECT * FROM audit_events WHERE workspace_id=? ORDER BY created_at DESC LIMIT 100", [WS]).map((a) => ({ ...a, meta: safeParse(a.meta, {}) })),

  // ── Telegram status ────────────────────────────────────────
  'GET /api/telegram/status': () => {
    const conn = get("SELECT bot_username, bot_id, mode, status, last_checked_at FROM telegram_connections WHERE workspace_id=?", [WS]);
    return { configured: telegramEnabled(), mode: config.telegram.mode, connection: conn || null };
  },

  // ── Simulator ("test agents in a simulation chat") ─────────
  'POST /api/simulate': async ({ body }) => {
    const userId = body.userId || 'sim-user-1';
    const name = body.name || 'Test User';
    const chatType = body.chatType || 'private';
    const result = await processMessage({
      workspaceId: WS,
      from: { id: userId, first_name: name, username: 'sim_user' },
      chat: { id: `sim-${userId}`, type: chatType, first_name: name },
      text: body.text || '',
      botMentioned: body.botMentioned || false,
    });
    return result;
  },

  'GET /api/health': () => ({ ok: true, provider: activeProvider(), time: now() }),
};

function safeParse(s, fallback = null) {
  try { return JSON.parse(s); } catch { return fallback; }
}
