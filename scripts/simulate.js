/**
 * CLI simulator — exercise the full pipeline without Telegram or a server.
 * Usage:  npm run simulate -- "What is your return policy?"
 *         npm run simulate            (runs a built-in demo script)
 */
import { seed } from '../src/db/seed.js';
import { processMessage } from '../src/pipeline.js';

seed();

const DEMO = [
  'Hi there!',
  'What is your return policy?',
  'How much is the Growth plan?',
  'I want to order the Growth Plan',
  "This is terrible, I've been waiting for days. I want a refund now",
  'I want to talk to a human',
];

const arg = process.argv.slice(2).join(' ').trim();
const script = arg ? [arg] : DEMO;

const user = { id: 'cli-1', first_name: 'Alex', username: 'alex' };
const chat = { id: 'cli-chat-1', type: 'private', first_name: 'Alex' };

for (const text of script) {
  const res = await processMessage({ workspaceId: 'ws_default', from: user, chat, text });
  const c = res.meta.classification || {};
  console.log(`\n\x1b[36m👤 ${text}\x1b[0m`);
  console.log(`   ↳ intent=${c.primary_intent} conf=${c.confidence} → ${res.meta.agent?.name || '—'} (${res.meta.agent?.role || ''})`);
  if (res.meta.escalated) console.log('   ⚠ escalated to human');
  for (const r of res.replies) {
    console.log(`\x1b[32m🤖 ${r.badge ? `[${r.badge}] ` : ''}${r.text}\x1b[0m`);
  }
  if (!res.replies.length) console.log('   (no reply)');
}
console.log('\nDone.');
process.exit(0);
