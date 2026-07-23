/**
 * Symmetric encryption for secrets at rest (e.g. the Telegram bot token).
 * AES-256-GCM with a key derived from config.secretKey via scrypt.
 */
import crypto from 'node:crypto';
import { config } from '../config.js';

const keyCache = new Map();

function deriveKey() {
  if (keyCache.has('k')) return keyCache.get('k');
  const key = crypto.scryptSync(config.secretKey, 'tcw-secret-salt', 32);
  keyCache.set('k', key);
  return key;
}

export function encryptSecret(plaintext) {
  if (!plaintext) return null;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', deriveKey(), iv);
  const enc = Buffer.concat([cipher.update(String(plaintext), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64')}:${tag.toString('base64')}:${enc.toString('base64')}`;
}

export function decryptSecret(payload) {
  if (!payload) return null;
  try {
    const [ivB64, tagB64, dataB64] = payload.split(':');
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      deriveKey(),
      Buffer.from(ivB64, 'base64'),
    );
    decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
    return Buffer.concat([
      decipher.update(Buffer.from(dataB64, 'base64')),
      decipher.final(),
    ]).toString('utf8');
  } catch {
    return null;
  }
}

/** Redact a secret for logs/UX, e.g. 8277…86s9M */
export function maskSecret(secret) {
  if (!secret) return '';
  const s = String(secret);
  if (s.length <= 8) return '••••';
  return `${s.slice(0, 4)}…${s.slice(-4)}`;
}
