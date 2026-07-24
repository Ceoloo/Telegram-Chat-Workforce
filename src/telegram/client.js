/**
 * Minimal Telegram Bot API client built on native fetch (no dependency).
 * Only the methods the workforce needs are implemented.
 */
import { config } from '../config.js';

export class TelegramClient {
  constructor(token = config.telegram.token, apiBase = config.telegram.apiBase) {
    this.token = token;
    this.apiBase = apiBase;
  }

  get configured() {
    return Boolean(this.token);
  }

  async call(method, params = {}) {
    if (!this.token) throw new Error('Telegram bot token not configured');
    const res = await fetch(`${this.apiBase}/bot${this.token}/${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(params),
    });
    const data = await res.json().catch(() => ({ ok: false, description: 'invalid json' }));
    if (!data.ok) {
      throw new Error(`Telegram ${method} failed: ${data.description || res.status}`);
    }
    return data.result;
  }

  getMe() {
    return this.call('getMe');
  }

  sendMessage(chatId, text, extra = {}) {
    return this.call('sendMessage', {
      chat_id: chatId,
      text,
      parse_mode: 'Markdown',
      disable_web_page_preview: true,
      ...extra,
    });
  }

  sendChatAction(chatId, action = 'typing') {
    return this.call('sendChatAction', { chat_id: chatId, action }).catch(() => {});
  }

  getUpdates(offset, timeout = 25) {
    return this.call('getUpdates', {
      offset,
      timeout,
      allowed_updates: ['message', 'edited_message', 'chat_member', 'my_chat_member'],
    });
  }

  setWebhook(url, secretToken) {
    return this.call('setWebhook', {
      url,
      secret_token: secretToken || undefined,
      allowed_updates: ['message', 'edited_message', 'chat_member', 'my_chat_member'],
    });
  }

  deleteWebhook() {
    return this.call('deleteWebhook', { drop_pending_updates: false });
  }

  setMyCommands(commands) {
    return this.call('setMyCommands', { commands });
  }
}
