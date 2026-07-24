/**
 * Bot command handlers (/start, /help, /products, /human, /stop, ...).
 * Commands short-circuit the AI pipeline with deterministic responses.
 */
import { getProducts } from './store.js';
import { touchConversation, setMarketingConsent, audit } from './store.js';

export const COMMAND_LIST = [
  { command: 'start', description: 'Start or restart the assistant' },
  { command: 'help', description: 'View available assistance' },
  { command: 'products', description: 'Browse products' },
  { command: 'order', description: 'Start an order' },
  { command: 'status', description: 'Check an existing order' },
  { command: 'support', description: 'Contact support' },
  { command: 'human', description: 'Request a team member' },
  { command: 'preferences', description: 'Manage communication settings' },
  { command: 'stop', description: 'Stop promotional communication' },
  { command: 'privacy', description: 'View privacy information' },
  { command: 'paysupport', description: 'Get payment support' },
];

/**
 * @returns {Promise<{replies:{text:string}[], meta?:object}|null>} null = not a handled command
 */
export async function handleCommand({ command, workspace, customer, conversation }) {
  const [rawCmd] = command.split(/\s+/);
  const cmd = rawCmd.replace(/^\//, '').replace(/@.*/, '').toLowerCase();
  const brand = workspace.brand_name || workspace.name;

  switch (cmd) {
    case 'start':
      return reply(
        `👋 Welcome to ${brand}! I'm your AI assistant and I work with a small team of specialists — support, sales and orders.\n\nAsk me anything, or use /help to see what I can do.`,
      );

    case 'help':
      return reply(
        [
          `Here's how I can help at ${brand}:`,
          '',
          '/products — browse what we offer',
          '/order — start an order',
          '/status — check an existing order',
          '/support — get help with a problem',
          '/human — talk to a real person',
          '/preferences — manage communication settings',
          '/stop — opt out of promotional messages',
          '/privacy — how we handle your data',
        ].join('\n'),
      );

    case 'products': {
      const products = getProducts(workspace.id);
      if (!products.length) return reply('Our catalogue is being updated — check back soon!');
      const lines = products.map(
        (p) => `• *${p.name}* — ${p.currency} ${p.price}\n  ${p.description || ''}`.trimEnd(),
      );
      return reply(`Here's what we offer:\n\n${lines.join('\n\n')}\n\nSay "I'd like the Growth Plan" to get started, or /order.`);
    }

    case 'order':
      return reply('Great — let\'s set up your order. Which product would you like? You can see options with /products.');

    case 'status':
      return reply('Sure — what\'s your order number? I can look up the status for you.');

    case 'support':
      return reply('I\'m here to help. Please describe the issue you\'re running into and I\'ll do my best — or type /human to reach our team.');

    case 'human':
      touchConversation(conversation.id, { ai_paused: 1, assigned_human: 'unassigned' });
      audit(workspace.id, `customer:${customer.id}`, 'requested_human', conversation.id);
      return reply('✅ Got it — I\'ve flagged this conversation for our team. A human will be with you shortly. The assistant will pause here.', { humanRequested: true });

    case 'preferences':
      return reply(
        `Your communication preferences:\n• Marketing messages: ${customer.marketing_opt_in ? 'ON' : 'OFF'}\n\nUse /stop to opt out of promotional messages at any time.`,
      );

    case 'stop':
      setMarketingConsent(customer.id, false, 'stop_command');
      audit(workspace.id, `customer:${customer.id}`, 'marketing_opt_out', conversation.id);
      return reply('You\'ve been unsubscribed from promotional messages. You\'ll still receive replies to questions you ask. 👍', { optOut: true });

    case 'privacy':
      return reply(
        'We use your Telegram profile and messages only to provide support and process your requests. You can opt out of marketing with /stop and request data deletion at any time by asking for a human.',
      );

    case 'paysupport':
      return reply('For payment issues, please describe what happened (order number if you have one) and I\'ll route you to the right team. No sensitive card details in chat, please.');

    default:
      return null; // unknown command → let the AI pipeline handle it
  }
}

function reply(text, meta = {}) {
  return { replies: [{ text }], meta };
}
