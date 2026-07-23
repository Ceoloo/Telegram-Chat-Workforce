/**
 * Smoke tests for the routing pipeline. Uses the built-in node:test runner.
 * Run with:  npm test
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { seed } from '../src/db/seed.js';
import { processMessage } from '../src/pipeline.js';
import { classify } from '../src/router/classifier.js';
import { searchKnowledge } from '../src/knowledge/retrieval.js';

seed();

const from = { id: 'test-user', first_name: 'Test', username: 'test' };
const chat = { id: 'test-chat', type: 'private', first_name: 'Test' };

function send(text, extra = {}) {
  return processMessage({ workspaceId: 'ws_default', from, chat, text, ...extra });
}

test('classifier detects pricing intent', () => {
  const c = classify('How much does the Growth plan cost?');
  assert.equal(c.primary_intent, 'pricing');
});

test('classifier flags human request', () => {
  const c = classify('I want to talk to a real person');
  assert.equal(c.requires_human, true);
});

test('knowledge retrieval finds the return policy', () => {
  const r = searchKnowledge('ws_default', 'what is your return policy');
  assert.ok(r.items.length > 0);
  assert.ok(/return|refund/i.test(r.items[0].text));
});

test('pricing question routes to the Sales agent', async () => {
  const res = await send('How much is the Growth plan?');
  assert.equal(res.meta.agent.role, 'Sales Specialist');
  assert.ok(res.replies.length > 0);
});

test('order intent routes to the Order agent', async () => {
  const res = await send('I want to place an order now');
  assert.equal(res.meta.agent.role, 'Order Specialist');
});

test('angry refund request escalates to a human', async () => {
  const angryChat = { id: 'test-chat-2', type: 'private', first_name: 'Angry' };
  const res = await processMessage({
    workspaceId: 'ws_default',
    from: { id: 'angry-user', first_name: 'Angry' },
    chat: angryChat,
    text: 'This is terrible, I demand a refund immediately!',
  });
  assert.equal(res.meta.escalated, true);
});

test('/human command pauses the AI', async () => {
  const c2 = { id: 'test-chat-3', type: 'private', first_name: 'H' };
  const res = await processMessage({ workspaceId: 'ws_default', from: { id: 'h-user', first_name: 'H' }, chat: c2, text: '/human' });
  assert.ok(res.meta.humanRequested);
  // Follow-up message should be met with silence (AI paused).
  const res2 = await processMessage({ workspaceId: 'ws_default', from: { id: 'h-user', first_name: 'H' }, chat: c2, text: 'hello?' });
  assert.equal(res2.replies.length, 0);
});

test('bot stays silent on casual group chatter', async () => {
  const res = await processMessage({
    workspaceId: 'ws_default',
    from: { id: 'g-user', first_name: 'G' },
    chat: { id: 'group-1', type: 'group', title: 'Community' },
    text: 'lol that was funny',
  });
  assert.equal(res.replies.length, 0);
  assert.equal(res.meta.silentInGroup, true);
});
