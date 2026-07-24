/**
 * Policy engine.
 *
 * Deterministic permission + approval checks that run BEFORE and AFTER the
 * model. Prompts can never override these rules — they are enforced in code.
 *
 * Agent action levels (from the blueprint):
 *   0 read knowledge   1 send messages   2 update customer
 *   3 create order/ticket   4 campaign/discount   5 refund/delete
 * Levels 4–5 require approval by default.
 */

export const ACTION_LEVELS = {
  read_knowledge: 0,
  send_message: 1,
  update_customer: 2,
  create_order: 3,
  create_ticket: 3,
  send_campaign: 4,
  apply_discount: 4,
  issue_refund: 5,
  delete_record: 5,
};

const CAPABILITY_FOR_ACTION = {
  create_order: 'create_order',
  update_order: 'update_order',
  send_campaign: 'send_campaign',
  issue_refund: 'issue_refund',
  collect_lead: 'collect_lead',
  recommend_product: 'recommend_product',
};

/**
 * Can this agent perform an action at all (capability gate)?
 */
export function isActionAllowed(agentCfg, action) {
  const cap = CAPABILITY_FOR_ACTION[action];
  if (!cap) return true; // messaging / reading are always allowed
  return Boolean(agentCfg.capabilities?.[cap]);
}

/**
 * Does this action require human approval given the agent + workspace mode?
 * @returns {{required:boolean, reason?:string}}
 */
export function approvalRequired(agentCfg, action, context = {}) {
  const level = ACTION_LEVELS[action] ?? 1;

  // Workspace-level approval mode gates everything above messaging.
  if (context.workspaceMode === 'approval' && level >= 2) {
    return { required: true, reason: 'workspace is in approval mode' };
  }

  // Agent-declared approvals.
  const requireList = agentCfg.approvals?.require_approval_for || [];
  if (requireList.includes(action)) {
    return { required: true, reason: `agent requires approval for ${action}` };
  }
  // Map high-risk actions.
  if (action === 'apply_discount' && requireList.includes('discount')) {
    return { required: true, reason: 'discounts require approval' };
  }

  // Default: levels 4–5 always require approval.
  if (level >= 4) return { required: true, reason: `action level ${level} requires approval` };

  // High-value order threshold.
  if (action === 'create_order' && (context.orderTotal || 0) >= (context.highValueThreshold || 500)) {
    return { required: true, reason: 'high-value order requires approval' };
  }

  return { required: false };
}

/**
 * Should this conversation be handed to a human right now?
 */
export function shouldEscalate({ classification, knowledgeConfidence, agentCfg }) {
  if (classification.requires_human) {
    return { escalate: true, reason: 'customer requested a human or high-risk intent' };
  }
  if (classification.sentiment === 'negative' && classification.urgency === 'high') {
    return { escalate: true, reason: 'urgent negative sentiment' };
  }
  // If the agent depends on knowledge but confidence is very low on a
  // fact-seeking intent, escalate rather than guess.
  const factIntents = ['refund', 'account', 'complaint'];
  if (
    factIntents.includes(classification.primary_intent) &&
    (knowledgeConfidence || 0) < 0.4 &&
    !agentCfg.capabilities?.issue_refund
  ) {
    return { escalate: true, reason: 'insufficient knowledge for a sensitive request' };
  }
  return { escalate: false };
}
