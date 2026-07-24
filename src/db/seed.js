/**
 * Seed a default workspace with the starter workforce, FAQs, knowledge and
 * a demo product catalogue. Idempotent: safe to run repeatedly.
 *
 * Run directly:  npm run seed
 */
import { getDb, get, insert, uuid, now } from './db.js';
import { WORKFORCE_TEMPLATES } from '../agents/templates.js';
import { encryptSecret } from '../lib/crypto.js';
import { config, telegramEnabled } from '../config.js';

export const DEFAULT_WORKSPACE_ID = 'ws_default';

const FAQS = [
  {
    question: 'What are your business hours?',
    answer:
      'Our team is available Monday to Friday, 9am–6pm. Our AI assistant is here to help 24/7, and a human can pick up during business hours.',
    tags: ['hours', 'support'],
  },
  {
    question: 'What is your return policy?',
    answer:
      'You can return most items within 30 days of delivery for a full refund, provided they are in original condition. Digital goods are non-refundable once accessed.',
    tags: ['returns', 'refund', 'policy'],
  },
  {
    question: 'How long does shipping take?',
    answer:
      'Standard shipping takes 3–5 business days. Express shipping (1–2 business days) is available at checkout.',
    tags: ['shipping', 'delivery'],
  },
  {
    question: 'How can I talk to a human?',
    answer:
      'Just send /human at any time and we will connect you with a member of our team. You can also ask to "speak to a person".',
    tags: ['support', 'human', 'escalation'],
  },
];

const KNOWLEDGE = [
  {
    title: 'Return & Refund Policy',
    category: 'policies',
    content:
      'Returns are accepted within 30 days of delivery for physical goods in original condition. Refunds are issued to the original payment method within 5–7 business days of receiving the returned item. Digital goods are non-refundable once accessed. Refunds must be approved by a human before being promised to a customer.',
    agent_scope: ['Customer Support Specialist', 'Order Specialist'],
  },
  {
    title: 'Shipping & Delivery',
    category: 'policies',
    content:
      'Standard shipping is 3–5 business days (free over $50). Express shipping is 1–2 business days for a flat $12. We currently ship domestically only. Tracking numbers are emailed once an order is fulfilled.',
    agent_scope: [],
  },
  {
    title: 'Product Line Overview',
    category: 'sales',
    content:
      'We offer three plans. Starter ($29/mo) is for individuals getting started. Growth ($79/mo) adds automation and analytics for growing teams — our most popular plan. Scale ($199/mo) adds priority support, SSO and unlimited seats for larger organisations.',
    agent_scope: ['Sales Specialist', 'Order Specialist'],
  },
  {
    title: 'Community Guidelines',
    category: 'community',
    content:
      'Be respectful, stay on-topic, no spam or self-promotion without permission, and no sharing of others’ private information. Repeated violations lead to removal. New members are welcome — introduce yourself!',
    agent_scope: ['Community Manager'],
  },
];

const PRODUCTS = [
  { name: 'Starter Plan', description: 'For individuals getting started.', type: 'digital', price: 29, tags: ['plan', 'starter'] },
  { name: 'Growth Plan', description: 'Automation + analytics for growing teams. Most popular.', type: 'digital', price: 79, tags: ['plan', 'growth', 'popular'] },
  { name: 'Scale Plan', description: 'Priority support, SSO and unlimited seats.', type: 'digital', price: 199, tags: ['plan', 'scale', 'enterprise'] },
];

export function seed() {
  getDb();
  const ts = now();

  // Workspace
  let ws = get('SELECT * FROM workspaces WHERE id = ?', [DEFAULT_WORKSPACE_ID]);
  if (!ws) {
    insert('workspaces', {
      id: DEFAULT_WORKSPACE_ID,
      name: 'Demo Workspace',
      mode: 'auto',
      brand_name: 'Acme Co.',
      timezone: 'UTC',
      emergency_stop: 0,
      status: 'active',
      created_at: ts,
      updated_at: ts,
    });
    console.log('✓ workspace created');
  }

  // Telegram connection record (token stored encrypted, if provided via env)
  const conn = get('SELECT * FROM telegram_connections WHERE workspace_id = ?', [
    DEFAULT_WORKSPACE_ID,
  ]);
  if (!conn) {
    insert('telegram_connections', {
      id: uuid(),
      workspace_id: DEFAULT_WORKSPACE_ID,
      bot_username: null,
      bot_id: null,
      bot_token_enc: telegramEnabled() ? encryptSecret(config.telegram.token) : null,
      webhook_url: null,
      mode: config.telegram.mode,
      status: telegramEnabled() ? 'configured' : 'disconnected',
      last_checked_at: null,
      created_at: ts,
      updated_at: ts,
    });
    console.log('✓ telegram connection record created');
  }

  // Agents
  const existingAgents = get(
    'SELECT COUNT(*) AS n FROM agents WHERE workspace_id = ?',
    [DEFAULT_WORKSPACE_ID],
  );
  if (existingAgents.n === 0) {
    for (const cfg of WORKFORCE_TEMPLATES) {
      insert('agents', {
        id: uuid(),
        workspace_id: DEFAULT_WORKSPACE_ID,
        name: cfg.name,
        role: cfg.role,
        department: cfg.department,
        is_supervisor: cfg.is_supervisor ? 1 : 0,
        visible: cfg.visible ? 1 : 0,
        priority: cfg.routing.priority,
        status: 'active',
        config: JSON.stringify(cfg),
        version: 1,
        created_at: ts,
        updated_at: ts,
      });
    }
    console.log(`✓ ${WORKFORCE_TEMPLATES.length} agents created`);
  }

  // FAQs
  if (get('SELECT COUNT(*) AS n FROM faq_items WHERE workspace_id = ?', [DEFAULT_WORKSPACE_ID]).n === 0) {
    for (const f of FAQS) {
      insert('faq_items', {
        id: uuid(),
        workspace_id: DEFAULT_WORKSPACE_ID,
        question: f.question,
        answer: f.answer,
        tags: JSON.stringify(f.tags),
        status: 'published',
        created_at: ts,
        updated_at: ts,
      });
    }
    console.log(`✓ ${FAQS.length} FAQs created`);
  }

  // Knowledge
  if (get('SELECT COUNT(*) AS n FROM knowledge_items WHERE workspace_id = ?', [DEFAULT_WORKSPACE_ID]).n === 0) {
    for (const k of KNOWLEDGE) {
      insert('knowledge_items', {
        id: uuid(),
        workspace_id: DEFAULT_WORKSPACE_ID,
        title: k.title,
        category: k.category,
        content: k.content,
        agent_scope: JSON.stringify(k.agent_scope),
        priority: 50,
        status: 'published',
        source_url: null,
        last_verified_at: ts,
        created_at: ts,
        updated_at: ts,
      });
    }
    console.log(`✓ ${KNOWLEDGE.length} knowledge items created`);
  }

  // Products
  if (get('SELECT COUNT(*) AS n FROM products WHERE workspace_id = ?', [DEFAULT_WORKSPACE_ID]).n === 0) {
    for (const p of PRODUCTS) {
      insert('products', {
        id: uuid(),
        workspace_id: DEFAULT_WORKSPACE_ID,
        name: p.name,
        description: p.description,
        type: p.type,
        price: p.price,
        currency: 'USD',
        status: 'active',
        tags: JSON.stringify(p.tags),
        created_at: ts,
        updated_at: ts,
      });
    }
    console.log(`✓ ${PRODUCTS.length} products created`);
  }

  return DEFAULT_WORKSPACE_ID;
}

// Allow `npm run seed`
if (import.meta.url === `file://${process.argv[1]}`) {
  seed();
  console.log('\nSeed complete.');
}
