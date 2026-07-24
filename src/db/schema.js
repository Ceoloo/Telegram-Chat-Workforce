/**
 * Database schema (DDL).
 *
 * A pragmatic subset of the platform blueprint's data model, focused on the
 * Phase-1 MVP but including the commerce, marketing and governance tables so
 * the model is coherent end to end. Every configurable object carries
 * workspace_id + timestamps to keep the design multi-tenant / white-label ready.
 */
export const SCHEMA_SQL = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

-- ── Tenancy ──────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS workspaces (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  mode          TEXT NOT NULL DEFAULT 'auto',      -- auto | approval | copilot | takeover
  brand_name    TEXT,
  timezone      TEXT NOT NULL DEFAULT 'UTC',
  emergency_stop INTEGER NOT NULL DEFAULT 0,       -- global agent kill switch
  status        TEXT NOT NULL DEFAULT 'active',
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS telegram_connections (
  id            TEXT PRIMARY KEY,
  workspace_id  TEXT NOT NULL REFERENCES workspaces(id),
  bot_username  TEXT,
  bot_id        TEXT,
  bot_token_enc TEXT,                              -- encrypted at rest
  webhook_url   TEXT,
  mode          TEXT NOT NULL DEFAULT 'polling',
  status        TEXT NOT NULL DEFAULT 'disconnected',
  last_checked_at TEXT,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);

-- ── People ───────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS customers (
  id               TEXT PRIMARY KEY,
  workspace_id     TEXT NOT NULL REFERENCES workspaces(id),
  telegram_user_id TEXT NOT NULL,
  username         TEXT,
  first_name       TEXT,
  last_name        TEXT,
  language         TEXT,
  tags             TEXT NOT NULL DEFAULT '[]',     -- JSON array
  lead_stage       TEXT NOT NULL DEFAULT 'new',    -- new | engaged | qualified | customer
  marketing_opt_in INTEGER NOT NULL DEFAULT 0,
  consent_source   TEXT,
  consent_timestamp TEXT,
  unsubscribed_at  TEXT,
  lifetime_value   REAL NOT NULL DEFAULT 0,
  notes            TEXT,
  status           TEXT NOT NULL DEFAULT 'active',
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL,
  UNIQUE(workspace_id, telegram_user_id)
);

-- ── Agents ───────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS agents (
  id            TEXT PRIMARY KEY,
  workspace_id  TEXT NOT NULL REFERENCES workspaces(id),
  name          TEXT NOT NULL,
  role          TEXT NOT NULL,
  department    TEXT,
  is_supervisor INTEGER NOT NULL DEFAULT 0,
  visible       INTEGER NOT NULL DEFAULT 1,
  priority      INTEGER NOT NULL DEFAULT 50,
  status        TEXT NOT NULL DEFAULT 'active',    -- active | paused
  config        TEXT NOT NULL,                     -- JSON: full agent object
  version       INTEGER NOT NULL DEFAULT 1,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);

-- ── Conversations & messages ─────────────────────────────────
CREATE TABLE IF NOT EXISTS conversations (
  id               TEXT PRIMARY KEY,
  workspace_id     TEXT NOT NULL REFERENCES workspaces(id),
  customer_id      TEXT REFERENCES customers(id),
  telegram_chat_id TEXT NOT NULL,
  chat_type        TEXT NOT NULL DEFAULT 'private', -- private | group | supergroup | channel
  title            TEXT,
  status           TEXT NOT NULL DEFAULT 'open',    -- open | resolved | snoozed
  active_agent_id  TEXT REFERENCES agents(id),
  ai_paused        INTEGER NOT NULL DEFAULT 0,
  assigned_human   TEXT,
  sentiment        TEXT,
  last_message_at  TEXT,
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL,
  UNIQUE(workspace_id, telegram_chat_id)
);

CREATE TABLE IF NOT EXISTS messages (
  id                  TEXT PRIMARY KEY,
  workspace_id        TEXT NOT NULL REFERENCES workspaces(id),
  conversation_id     TEXT NOT NULL REFERENCES conversations(id),
  direction           TEXT NOT NULL,               -- inbound | outbound | internal
  sender              TEXT NOT NULL,               -- customer | agent | human | system
  telegram_message_id TEXT,
  text                TEXT,
  agent_id            TEXT REFERENCES agents(id),
  intent              TEXT,
  confidence          REAL,
  meta                TEXT NOT NULL DEFAULT '{}',   -- JSON
  created_at          TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_messages_conv ON messages(conversation_id, created_at);

CREATE TABLE IF NOT EXISTS agent_handoffs (
  id              TEXT PRIMARY KEY,
  workspace_id    TEXT NOT NULL REFERENCES workspaces(id),
  conversation_id TEXT NOT NULL REFERENCES conversations(id),
  from_agent_id   TEXT,
  to_agent_id     TEXT,
  reason          TEXT,
  created_at      TEXT NOT NULL
);

-- ── Knowledge ────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS knowledge_items (
  id            TEXT PRIMARY KEY,
  workspace_id  TEXT NOT NULL REFERENCES workspaces(id),
  title         TEXT NOT NULL,
  category      TEXT NOT NULL DEFAULT 'general',
  content       TEXT NOT NULL,
  agent_scope   TEXT NOT NULL DEFAULT '[]',        -- JSON array of agent roles; [] = all
  priority      INTEGER NOT NULL DEFAULT 50,
  status        TEXT NOT NULL DEFAULT 'published',
  source_url    TEXT,
  last_verified_at TEXT,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS faq_items (
  id            TEXT PRIMARY KEY,
  workspace_id  TEXT NOT NULL REFERENCES workspaces(id),
  question      TEXT NOT NULL,
  answer        TEXT NOT NULL,
  tags          TEXT NOT NULL DEFAULT '[]',
  status        TEXT NOT NULL DEFAULT 'published',
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);

-- ── Commerce ─────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS products (
  id            TEXT PRIMARY KEY,
  workspace_id  TEXT NOT NULL REFERENCES workspaces(id),
  name          TEXT NOT NULL,
  description   TEXT,
  type          TEXT NOT NULL DEFAULT 'physical',  -- physical | digital | service
  price         REAL NOT NULL DEFAULT 0,
  currency      TEXT NOT NULL DEFAULT 'USD',
  status        TEXT NOT NULL DEFAULT 'active',
  tags          TEXT NOT NULL DEFAULT '[]',
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS orders (
  id               TEXT PRIMARY KEY,
  workspace_id     TEXT NOT NULL REFERENCES workspaces(id),
  customer_id      TEXT REFERENCES customers(id),
  conversation_id  TEXT REFERENCES conversations(id),
  status           TEXT NOT NULL DEFAULT 'draft',
  items            TEXT NOT NULL DEFAULT '[]',      -- JSON
  subtotal         REAL NOT NULL DEFAULT 0,
  discounts        REAL NOT NULL DEFAULT 0,
  total            REAL NOT NULL DEFAULT 0,
  currency         TEXT NOT NULL DEFAULT 'USD',
  payment_status   TEXT NOT NULL DEFAULT 'unpaid',
  fulfillment_status TEXT NOT NULL DEFAULT 'unfulfilled',
  source_agent_id  TEXT,
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL
);

-- ── Leads ────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS leads (
  id              TEXT PRIMARY KEY,
  workspace_id    TEXT NOT NULL REFERENCES workspaces(id),
  customer_id     TEXT REFERENCES customers(id),
  conversation_id TEXT REFERENCES conversations(id),
  stage           TEXT NOT NULL DEFAULT 'new',
  interest        TEXT,
  details         TEXT NOT NULL DEFAULT '{}',
  source_agent_id TEXT,
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL
);

-- ── Marketing ────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS campaigns (
  id            TEXT PRIMARY KEY,
  workspace_id  TEXT NOT NULL REFERENCES workspaces(id),
  name          TEXT NOT NULL,
  goal          TEXT,
  segment       TEXT NOT NULL DEFAULT '{}',        -- JSON audience filter
  message       TEXT,
  sending_agent TEXT,
  schedule_at   TEXT,
  frequency_cap INTEGER NOT NULL DEFAULT 1,
  status        TEXT NOT NULL DEFAULT 'draft',     -- draft | pending_approval | scheduled | sent | stopped
  approval_id   TEXT,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);

-- ── Governance ───────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS approvals (
  id              TEXT PRIMARY KEY,
  workspace_id    TEXT NOT NULL REFERENCES workspaces(id),
  conversation_id TEXT,
  agent_id        TEXT,
  type            TEXT NOT NULL,                    -- e.g. refund, discount, campaign_launch
  summary         TEXT,
  payload         TEXT NOT NULL DEFAULT '{}',
  status          TEXT NOT NULL DEFAULT 'pending',  -- pending | approved | rejected
  decided_by      TEXT,
  decided_at      TEXT,
  created_at      TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_events (
  id            TEXT PRIMARY KEY,
  workspace_id  TEXT NOT NULL REFERENCES workspaces(id),
  actor         TEXT NOT NULL,                      -- system | agent:<id> | human:<id>
  action        TEXT NOT NULL,
  target        TEXT,
  meta          TEXT NOT NULL DEFAULT '{}',
  created_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tool_executions (
  id              TEXT PRIMARY KEY,
  workspace_id    TEXT NOT NULL REFERENCES workspaces(id),
  conversation_id TEXT,
  agent_id        TEXT,
  tool            TEXT NOT NULL,
  params          TEXT NOT NULL DEFAULT '{}',
  result          TEXT,
  status          TEXT NOT NULL DEFAULT 'ok',
  created_at      TEXT NOT NULL
);

-- ── Analytics (denormalised events for the dashboard) ────────
CREATE TABLE IF NOT EXISTS agent_outcomes (
  id              TEXT PRIMARY KEY,
  workspace_id    TEXT NOT NULL REFERENCES workspaces(id),
  conversation_id TEXT,
  agent_id        TEXT,
  intent          TEXT,
  resolved        INTEGER NOT NULL DEFAULT 0,
  escalated       INTEGER NOT NULL DEFAULT 0,
  confidence      REAL,
  created_at      TEXT NOT NULL
);
`;
