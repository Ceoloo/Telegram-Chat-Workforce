/**
 * Centralised runtime configuration.
 *
 * Loads a local `.env` file (no external dependency) and exposes a typed-ish
 * config object. Nothing secret is ever logged.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, '..');

/** Minimal .env parser — supports KEY=value, comments and quoted values. */
function loadEnvFile(file) {
  if (!fs.existsSync(file)) return;
  const text = fs.readFileSync(file, 'utf8');
  for (const rawLine of text.split('\n')) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = val;
  }
}

loadEnvFile(path.join(ROOT_DIR, '.env'));

const env = process.env;

/** Strip a trailing slash so `${publicUrl}/path` never doubles up. */
function normalizeUrl(url) {
  return String(url || '').replace(/\/+$/, '');
}

const dataDir = env.DATA_DIR ? path.resolve(env.DATA_DIR) : path.join(ROOT_DIR, 'data');

export const config = {
  port: parseInt(env.PORT || '3000', 10),
  // PUBLIC_URL wins; several PaaS hosts inject their own public URL var, so
  // fall back to those to keep webhook deploys zero-config.
  publicUrl: normalizeUrl(
    env.PUBLIC_URL ||
      env.RENDER_EXTERNAL_URL ||
      (env.FLY_APP_NAME && `https://${env.FLY_APP_NAME}.fly.dev`) ||
      (env.RAILWAY_PUBLIC_DOMAIN && `https://${env.RAILWAY_PUBLIC_DOMAIN}`) ||
      `http://localhost:${env.PORT || '3000'}`,
  ),
  // DATA_DIR lets a host mount a persistent disk anywhere (e.g. /var/data).
  dataDir,
  dbPath: path.join(dataDir, 'workforce.sqlite'),

  telegram: {
    token: env.TELEGRAM_BOT_TOKEN || '',
    mode: (env.TELEGRAM_MODE || 'polling').toLowerCase(), // polling | webhook | off
    webhookSecret: env.TELEGRAM_WEBHOOK_SECRET || '',
    apiBase: env.TELEGRAM_API_BASE || 'https://api.telegram.org',
  },

  model: {
    provider: (env.MODEL_PROVIDER || 'mock').toLowerCase(), // mock | anthropic
    name: env.MODEL_NAME || 'claude-sonnet-5',
    temperature: parseFloat(env.MODEL_TEMPERATURE || '0.5'),
    anthropicApiKey: env.ANTHROPIC_API_KEY || '',
    anthropicVersion: '2023-06-01',
  },

  dashboardToken: env.DASHBOARD_TOKEN || '',
  secretKey: env.SECRET_KEY || 'insecure-development-secret-key-change-me',
};

/** True when we have enough config to actually talk to Telegram. */
export const telegramEnabled = () => Boolean(config.telegram.token);

/** True when the real model provider is configured. */
export const liveModelEnabled = () =>
  config.model.provider === 'anthropic' && Boolean(config.model.anthropicApiKey);
