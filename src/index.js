/**
 * Application entry point.
 * Seeds the database, starts the HTTP/dashboard server and (if configured)
 * connects the Telegram gateway in polling or webhook mode.
 */
import { config, telegramEnabled } from './config.js';
import { seed } from './db/seed.js';
import { createServer } from './api/server.js';
import { TelegramGateway } from './telegram/gateway.js';
import { get, update, now } from './db/db.js';

async function main() {
  console.log('┌────────────────────────────────────────────┐');
  console.log('│   Telegram Chat Workforce — starting up     │');
  console.log('└────────────────────────────────────────────┘');

  // 1. Ensure schema + default workspace/agents exist.
  seed();

  // 2. Telegram gateway.
  let gateway = null;
  if (telegramEnabled()) {
    gateway = new TelegramGateway();
    try {
      const info = await gateway.init();
      if (info.connected) {
        console.log(`✓ Telegram bot connected: @${info.username}`);
        // Persist bot identity on the connection record.
        const conn = get("SELECT id FROM telegram_connections WHERE workspace_id='ws_default'");
        if (conn) update('telegram_connections', conn.id, { bot_username: info.username, bot_id: String(info.id), status: 'connected', last_checked_at: now() });
      }
    } catch (err) {
      console.error(`✗ Telegram connect failed: ${err.message}`);
      console.error('  The dashboard and simulator still work. Fix the token and restart to go live.');
      gateway = null;
    }
  } else {
    console.log('• No TELEGRAM_BOT_TOKEN set — running in dashboard/simulator-only mode.');
  }

  // 3. HTTP server (dashboard + API + webhook).
  const server = createServer(gateway);
  server.listen(config.port, () => {
    console.log(`✓ Dashboard:  ${config.publicUrl}`);
    console.log(`✓ API:        ${config.publicUrl}/api/overview`);
    console.log(`✓ Model:      ${config.model.provider}${config.model.provider === 'mock' ? ' (no API key needed)' : ` (${config.model.name})`}`);
  });

  // 4. Start Telegram intake.
  if (gateway) {
    if (config.telegram.mode === 'webhook') {
      try {
        await gateway.configureWebhook();
      } catch (err) {
        console.error('✗ webhook setup failed, falling back to polling:', err.message);
        await gateway.startPolling();
      }
    } else if (config.telegram.mode !== 'off') {
      await gateway.startPolling();
    }
  }

  const shutdown = () => {
    console.log('\nShutting down…');
    if (gateway) gateway.stopPolling();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 1500);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('Fatal:', err);
  process.exit(1);
});
