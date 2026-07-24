/**
 * Telegram gateway.
 *
 * Turns raw Telegram updates into pipeline calls and sends replies back.
 * Supports long-polling (dev) and webhook (prod) intake. The same
 * `handleUpdate` is used by both.
 */
import { config, telegramEnabled } from '../config.js';
import { TelegramClient } from './client.js';
import { processMessage } from '../pipeline.js';
import { agentBadge } from '../agents/promptCompiler.js';
import { DEFAULT_WORKSPACE_ID } from '../db/seed.js';
import { COMMAND_LIST } from '../commands.js';

export class TelegramGateway {
  constructor(workspaceId = DEFAULT_WORKSPACE_ID) {
    this.workspaceId = workspaceId;
    this.client = new TelegramClient();
    this.botUsername = null;
    this.botId = null;
    this._polling = false;
    this._offset = 0;
  }

  async init() {
    if (!telegramEnabled()) return { connected: false };
    const me = await this.client.getMe();
    this.botUsername = me.username;
    this.botId = me.id;
    return { connected: true, username: me.username, id: me.id };
  }

  /** Process one Telegram update object. */
  async handleUpdate(update) {
    const msg = update.message || update.edited_message;

    // New chat members → community welcome trigger.
    if (msg?.new_chat_members?.length) {
      for (const member of msg.new_chat_members) {
        if (member.is_bot) continue;
        await this._process({
          from: member,
          chat: msg.chat,
          text: '',
          messageId: msg.message_id,
          isNewMember: true,
        });
      }
      return;
    }

    if (!msg || !msg.text) return;

    const botMentioned =
      Boolean(this.botUsername && msg.text.includes(`@${this.botUsername}`)) ||
      Boolean(msg.reply_to_message?.from?.id && this.botId && msg.reply_to_message.from.id === this.botId);

    await this._process({
      from: msg.from,
      chat: msg.chat,
      text: msg.text,
      messageId: msg.message_id,
      botMentioned,
    });
  }

  async _process(input) {
    try {
      await this.client.sendChatAction(input.chat.id, 'typing');
      const result = await processMessage({ workspaceId: this.workspaceId, ...input });
      for (const reply of result.replies) {
        const text = reply.badge ? `*${reply.badge}*\n${reply.text}` : reply.text;
        await this.client.sendMessage(input.chat.id, text);
      }
    } catch (err) {
      console.error('[gateway] error handling update:', err.message);
    }
  }

  // ── Long polling ───────────────────────────────────────────
  async startPolling() {
    if (this._polling) return;
    this._polling = true;
    // Ensure no webhook is set (conflicts with getUpdates).
    await this.client.deleteWebhook().catch(() => {});
    await this.syncCommands().catch(() => {});
    console.log(`[gateway] polling as @${this.botUsername}`);
    this._pollLoop();
  }

  async _pollLoop() {
    while (this._polling) {
      try {
        const updates = await this.client.getUpdates(this._offset, 25);
        for (const u of updates) {
          this._offset = u.update_id + 1;
          await this.handleUpdate(u);
        }
      } catch (err) {
        console.error('[gateway] poll error:', err.message);
        await sleep(3000);
      }
    }
  }

  stopPolling() {
    this._polling = false;
  }

  // ── Webhook ────────────────────────────────────────────────
  async configureWebhook() {
    const url = `${config.publicUrl.replace(/\/$/, '')}/telegram/webhook/${config.telegram.webhookSecret}`;
    await this.client.setWebhook(url, config.telegram.webhookSecret);
    await this.syncCommands().catch(() => {});
    console.log(`[gateway] webhook set: ${url}`);
    return url;
  }

  async syncCommands() {
    await this.client.setMyCommands(COMMAND_LIST);
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
