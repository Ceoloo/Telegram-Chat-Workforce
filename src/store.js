/**
 * Higher-level data access used by the pipeline and API.
 * Keeps SQL out of the business logic.
 */
import { get, all, insert, update, uuid, now } from './db/db.js';

// ── Customers ────────────────────────────────────────────────
export function upsertCustomer(workspaceId, tgUser) {
  const existing = get(
    'SELECT * FROM customers WHERE workspace_id = ? AND telegram_user_id = ?',
    [workspaceId, String(tgUser.id)],
  );
  if (existing) {
    update('customers', existing.id, {
      username: tgUser.username || existing.username,
      first_name: tgUser.first_name || existing.first_name,
      last_name: tgUser.last_name || existing.last_name,
      language: tgUser.language_code || existing.language,
      updated_at: now(),
    });
    return get('SELECT * FROM customers WHERE id = ?', [existing.id]);
  }
  const id = uuid();
  const ts = now();
  insert('customers', {
    id,
    workspace_id: workspaceId,
    telegram_user_id: String(tgUser.id),
    username: tgUser.username || null,
    first_name: tgUser.first_name || null,
    last_name: tgUser.last_name || null,
    language: tgUser.language_code || null,
    tags: '[]',
    lead_stage: 'new',
    marketing_opt_in: 0,
    lifetime_value: 0,
    status: 'active',
    created_at: ts,
    updated_at: ts,
  });
  return get('SELECT * FROM customers WHERE id = ?', [id]);
}

export function setMarketingConsent(customerId, optIn, source) {
  update('customers', customerId, {
    marketing_opt_in: optIn ? 1 : 0,
    consent_source: source || 'telegram_command',
    consent_timestamp: optIn ? now() : null,
    unsubscribed_at: optIn ? null : now(),
    updated_at: now(),
  });
}

// ── Conversations ────────────────────────────────────────────
export function upsertConversation(workspaceId, chat, customerId) {
  const existing = get(
    'SELECT * FROM conversations WHERE workspace_id = ? AND telegram_chat_id = ?',
    [workspaceId, String(chat.id)],
  );
  if (existing) return existing;
  const id = uuid();
  const ts = now();
  insert('conversations', {
    id,
    workspace_id: workspaceId,
    customer_id: customerId || null,
    telegram_chat_id: String(chat.id),
    chat_type: chat.type || 'private',
    title: chat.title || chat.first_name || null,
    status: 'open',
    active_agent_id: null,
    ai_paused: 0,
    assigned_human: null,
    created_at: ts,
    updated_at: ts,
  });
  return get('SELECT * FROM conversations WHERE id = ?', [id]);
}

export function touchConversation(convId, fields = {}) {
  update('conversations', convId, { ...fields, updated_at: now(), last_message_at: now() });
}

// ── Messages ─────────────────────────────────────────────────
export function recordMessage(m) {
  const id = uuid();
  insert('messages', {
    id,
    workspace_id: m.workspaceId,
    conversation_id: m.conversationId,
    direction: m.direction,
    sender: m.sender,
    telegram_message_id: m.telegramMessageId ? String(m.telegramMessageId) : null,
    text: m.text || null,
    agent_id: m.agentId || null,
    intent: m.intent || null,
    confidence: m.confidence ?? null,
    meta: JSON.stringify(m.meta || {}),
    created_at: now(),
  });
  return id;
}

export function conversationHistory(convId, limit = 12) {
  const rows = all(
    'SELECT direction, sender, text, agent_id FROM messages WHERE conversation_id = ? ORDER BY created_at DESC LIMIT ?',
    [convId, limit],
  );
  return rows.reverse();
}

// ── Governance / analytics ───────────────────────────────────
export function audit(workspaceId, actor, action, target, meta = {}) {
  insert('audit_events', {
    id: uuid(),
    workspace_id: workspaceId,
    actor,
    action,
    target: target || null,
    meta: JSON.stringify(meta),
    created_at: now(),
  });
}

export function recordHandoff(workspaceId, convId, fromAgentId, toAgentId, reason) {
  insert('agent_handoffs', {
    id: uuid(),
    workspace_id: workspaceId,
    conversation_id: convId,
    from_agent_id: fromAgentId || null,
    to_agent_id: toAgentId || null,
    reason: reason || null,
    created_at: now(),
  });
}

export function recordOutcome(o) {
  insert('agent_outcomes', {
    id: uuid(),
    workspace_id: o.workspaceId,
    conversation_id: o.conversationId,
    agent_id: o.agentId || null,
    intent: o.intent || null,
    resolved: o.resolved ? 1 : 0,
    escalated: o.escalated ? 1 : 0,
    confidence: o.confidence ?? null,
    created_at: now(),
  });
}

export function createApproval(a) {
  const id = uuid();
  insert('approvals', {
    id,
    workspace_id: a.workspaceId,
    conversation_id: a.conversationId || null,
    agent_id: a.agentId || null,
    type: a.type,
    summary: a.summary || null,
    payload: JSON.stringify(a.payload || {}),
    status: 'pending',
    created_at: now(),
  });
  return id;
}

export function createLead(l) {
  const id = uuid();
  const ts = now();
  insert('leads', {
    id,
    workspace_id: l.workspaceId,
    customer_id: l.customerId || null,
    conversation_id: l.conversationId || null,
    stage: l.stage || 'new',
    interest: l.interest || null,
    details: JSON.stringify(l.details || {}),
    source_agent_id: l.agentId || null,
    created_at: ts,
    updated_at: ts,
  });
  return id;
}

export function getWorkspace(workspaceId) {
  return get('SELECT * FROM workspaces WHERE id = ?', [workspaceId]);
}

export function getProducts(workspaceId) {
  return all(
    "SELECT * FROM products WHERE workspace_id = ? AND status = 'active' ORDER BY price ASC",
    [workspaceId],
  );
}
