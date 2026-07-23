/**
 * Register (or clear) the Telegram webhook.
 * Usage:  npm run set-webhook           → sets PUBLIC_URL/telegram/webhook/<secret>
 *         npm run set-webhook -- delete  → removes the webhook (back to polling)
 */
import { config, telegramEnabled } from '../src/config.js';
import { TelegramClient } from '../src/telegram/client.js';
import { COMMAND_LIST } from '../src/commands.js';

if (!telegramEnabled()) {
  console.error('TELEGRAM_BOT_TOKEN is not set. Add it to .env first.');
  process.exit(1);
}

const client = new TelegramClient();
const action = process.argv[2];

if (action === 'delete') {
  await client.deleteWebhook();
  console.log('Webhook deleted. The bot will use long polling on next start.');
} else {
  const url = `${config.publicUrl.replace(/\/$/, '')}/telegram/webhook/${config.telegram.webhookSecret}`;
  await client.setWebhook(url, config.telegram.webhookSecret);
  await client.setMyCommands(COMMAND_LIST);
  console.log('Webhook set to:', url);
  const me = await client.getMe();
  console.log('Bot:', '@' + me.username);
}
process.exit(0);
