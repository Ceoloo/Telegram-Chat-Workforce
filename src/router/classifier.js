/**
 * Intent classifier.
 *
 * Deterministic, rule-based classification runs first (fast, auditable, free)
 * and is always available. It produces the structured classification object
 * used by the supervisor and pipeline. This is intentionally the "deterministic
 * rules before model execution" layer from the blueprint.
 */

const INTENT_RULES = [
  { intent: 'place_order', keywords: ['buy now', 'checkout', 'place order', 'i want to order', 'purchase', 'add to cart', 'order now'] },
  { intent: 'order_status', keywords: ['order status', 'track', 'tracking', 'where is my order', 'my order', 'delivery status', 'shipped'] },
  { intent: 'pricing', keywords: ['price', 'pricing', 'cost', 'how much', 'plans', 'plan', 'package', 'quote', 'discount'] },
  { intent: 'product_question', keywords: ['do you have', 'feature', 'does it', 'compare', 'difference between', 'which plan', 'recommend', 'best for'] },
  { intent: 'refund', keywords: ['refund', 'money back', 'return', 'cancel my order', 'chargeback'] },
  { intent: 'support', keywords: ['help', 'problem', 'issue', 'not working', 'broken', 'error', 'trouble', 'cannot', "can't", 'stuck'] },
  { intent: 'account', keywords: ['login', 'password', 'account', 'sign in', 'reset', 'email change'] },
  { intent: 'faq', keywords: ['hours', 'policy', 'shipping', 'return policy', 'how do i', 'how to', 'when do', 'do you'] },
  { intent: 'human', keywords: ['human', 'agent', 'real person', 'speak to someone', 'talk to a person', 'representative', 'support team'] },
  { intent: 'greeting', keywords: ['hi', 'hello', 'hey', 'gm', 'good morning', 'good evening', 'howdy'] },
  { intent: 'complaint', keywords: ['angry', 'terrible', 'worst', 'disappointed', 'unacceptable', 'complaint', 'sue', 'awful'] },
  { intent: 'thanks', keywords: ['thanks', 'thank you', 'appreciate', 'cheers'] },
];

const POSITIVE = ['great', 'love', 'awesome', 'perfect', 'thanks', 'thank you', 'excellent', 'happy', 'good', 'nice'];
const NEGATIVE = ['angry', 'terrible', 'worst', 'hate', 'disappointed', 'unacceptable', 'awful', 'bad', 'broken', 'useless', 'frustrated'];
const URGENT = ['urgent', 'asap', 'immediately', 'now', 'right away', 'emergency', 'critical'];

function scoreSentiment(text) {
  const t = text.toLowerCase();
  let s = 0;
  for (const w of POSITIVE) if (t.includes(w)) s += 1;
  for (const w of NEGATIVE) if (t.includes(w)) s -= 1;
  if (s > 0) return 'positive';
  if (s < 0) return 'negative';
  return 'neutral';
}

/**
 * @param {string} text
 * @param {{chatType?: string, isCommand?: boolean, isNewMember?: boolean}} [ctx]
 * @returns {{primary_intent:string, secondary_intents:string[], sentiment:string,
 *   urgency:string, confidence:number, requires_human:boolean}}
 */
export function classify(text, ctx = {}) {
  const raw = String(text || '');
  const t = raw.toLowerCase();

  if (ctx.isNewMember) {
    return base('new_member', [], 'neutral', 'normal', 0.95, false);
  }

  const matches = [];
  for (const rule of INTENT_RULES) {
    let hits = 0;
    for (const kw of rule.keywords) {
      if (t.includes(kw)) hits += 1;
    }
    if (hits > 0) matches.push({ intent: rule.intent, hits });
  }
  matches.sort((a, b) => b.hits - a.hits);

  const sentiment = scoreSentiment(t);
  const urgency = URGENT.some((w) => t.includes(w)) ? 'high' : 'normal';

  if (matches.length === 0) {
    // Unknown → let a general specialist handle it, low confidence.
    const fallback = raw.trim().length < 40 ? 'greeting' : 'support';
    return base(fallback, [], sentiment, urgency, 0.35, false);
  }

  const primary = matches[0].intent;
  const secondary = matches.slice(1, 3).map((m) => m.intent);
  const requiresHuman =
    primary === 'human' ||
    primary === 'complaint' ||
    (sentiment === 'negative' && (primary === 'refund'));

  // Confidence from how dominant the top intent is.
  const totalHits = matches.reduce((s, m) => s + m.hits, 0);
  const confidence = Math.min(0.98, 0.55 + (matches[0].hits / totalHits) * 0.4);

  return base(primary, secondary, sentiment, urgency, round(confidence), requiresHuman);
}

function base(primary, secondary, sentiment, urgency, confidence, requiresHuman) {
  return {
    primary_intent: primary,
    secondary_intents: secondary,
    sentiment,
    urgency,
    confidence,
    requires_human: requiresHuman,
  };
}

const round = (n) => Math.round(n * 100) / 100;
