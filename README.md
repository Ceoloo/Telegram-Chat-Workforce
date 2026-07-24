# Telegram Chat Workforce

A white-label **Telegram AI Workforce** platform. A business connects **one**
Telegram bot, and behind it runs an invisible **Supervisor** plus a team of
configurable virtual agents — Support, Sales, Orders, Community and Marketing —
all managed from a visual dashboard. Members chat with one consistent bot; the
supervisor classifies each message, routes it to the right specialist, and the
specialist replies grounded in your approved knowledge.

This repository is the **Phase‑1 MVP**: the workforce foundation, a shared
inbox, the no‑code agent builder, a knowledge/FAQ base, human takeover, an
approval engine and analytics — plus a live simulator so you can watch routing
happen without a bot.

> Built to run with **zero dependencies** — just Node.js ≥ 22.5. No `npm install`,
> no build step, no database server. Storage is the built‑in `node:sqlite`; the
> model gateway ships with a **mock provider** so the whole thing works offline.

---

## Quick start

```bash
# 1. (optional) configure — the app runs fine with defaults
cp .env.example .env

# 2. run the platform (seeds the DB on first boot)
npm start

# open the dashboard
#   → http://localhost:3000
```

No API key and no Telegram token are required to explore: the dashboard,
simulator, routing, knowledge grounding and approval flow all work out of the box.

### Try it without a bot

Open the **Simulator** tab and send messages, or use the CLI:

```bash
npm run simulate -- "How much is the Growth plan?"
npm run simulate                 # runs a scripted demo conversation
npm test                         # routing/pipeline smoke tests
```

---

## Connecting a Telegram bot

1. Create a bot with [@BotFather](https://t.me/BotFather) and copy the token.
2. Put it in `.env`:
   ```ini
   TELEGRAM_BOT_TOKEN=123456:your-token-here
   TELEGRAM_MODE=polling          # easiest for local dev
   ```
3. `npm start`. Message your bot — the workforce is live.

The token is **encrypted at rest** (AES‑256‑GCM) and never logged or committed.

### Production (webhook)

```ini
TELEGRAM_MODE=webhook
PUBLIC_URL=https://your-public-host
TELEGRAM_WEBHOOK_SECRET=a-long-random-string
```

`npm start` registers the webhook automatically, or run `npm run set-webhook`.
Use `npm run set-webhook -- delete` to revert to polling.

### Going live with a real LLM

The model gateway is provider‑agnostic. To use Claude instead of the mock:

```ini
MODEL_PROVIDER=anthropic
ANTHROPIC_API_KEY=sk-ant-...
MODEL_NAME=claude-sonnet-5
```

No agent hardcodes a model name — the gateway selects the provider and falls
back to the mock provider if the API errors, so customers are never left
without a reply.

---

## Architecture

```
Telegram members
      │
      ▼
Telegram Gateway ──(polling / webhook)
      │
      ▼
Message Pipeline  ── classify ▸ score agents ▸ retrieve knowledge
      │                        ▸ policy ▸ generate ▸ approval gate
      ▼
Workforce Supervisor (invisible)
      │
 ┌────┼──────────┬───────────┬──────────┐
 Nova   Atlas      Maya        Echo       Blaze
 Support Sales     Orders      Community  Marketing
 └────┼──────────┴───────────┴──────────┘
      ▼
Response Policy Engine ▸ Telegram reply
```

### Request flow (the pipeline)

`src/pipeline.js` implements the blueprint's predictable flow: identify
workspace/customer/conversation → store inbound → handle commands → moderate →
**classify intent** → **score & select the lead agent** → **retrieve
agent‑scoped knowledge** → apply **escalation/approval policy** → generate a
grounded reply via the **model gateway** → send → record analytics & audit.

### Agent selection

The supervisor (`src/router/supervisor.js`) scores every eligible specialist:

```
Score = Intent Match + Channel Eligibility + Knowledge Match
      + Tool Availability + Agent Priority + Availability
      − Risk Penalty − Workload Penalty
```

Only the highest‑scoring **visible** agent replies. The Supervisor itself is
invisible. You can watch the full ranking in the Simulator's routing trace.

### Knowledge grounding

`src/knowledge/retrieval.js` does dependency‑free lexical retrieval over FAQ +
knowledge items, scoped by agent role, and returns a confidence score:

| Confidence | Behaviour |
|-----------:|-----------|
| ≥ 0.80 | answer automatically |
| 0.60–0.79 | answer, then offer to confirm exact details |
| < 0.60 | escalate / say it couldn't be verified |

Agents never invent prices, policies, delivery times or testimonials — the
prompt compiler enforces this and the policy engine gates risky actions.

### Governance

Deterministic rules run **before and after** the model (`src/policy/engine.js`).
Action levels 0–5 map to capabilities; levels 4–5 (campaigns, discounts,
refunds) require human approval by default. Prompts can't override these — they
are enforced in code. Every action is written to the audit trail, and there's a
workspace‑level emergency stop.

---

## The dashboard

| Tab | What it does |
|-----|--------------|
| **Overview** | Messages, resolution rate, orders, leads, escalations, approvals, per‑agent performance |
| **Inbox** | Every conversation; pause the AI to take over (human takeover), resume, resolve |
| **Workforce** | Staff cards for each agent + a no‑code editor (identity, tone, tasks/capabilities, priority, visibility) |
| **Knowledge** | Manage FAQs and knowledge documents |
| **Products** | The catalogue Sales/Order agents draw on |
| **Approvals** | Approve/reject high‑risk actions |
| **Simulator** | Send messages as a customer and watch classification + routing live |
| **Audit** | Full action log |
| **Telegram** | Connection status + setup wizard |

The Agent Builder compiles no‑code settings (personality sliders, capability
checkboxes) into the system prompt and permission policy — customers never edit
code.

---

## Project layout

```
src/
├── index.js               entry: seed → HTTP server → Telegram gateway
├── config.js              env loader (no dependency)
├── pipeline.js            the message processing pipeline
├── commands.js            /start /help /products /human /stop …
├── store.js               data access (customers, conversations, messages…)
├── db/                    node:sqlite connection, schema, seed
├── agents/                templates, prompt compiler
├── router/                intent classifier, supervisor scoring
├── knowledge/             lexical retrieval + confidence bands
├── policy/                permissions, approvals, escalation
├── runtime/               provider-agnostic model gateway (mock + anthropic)
├── telegram/              Bot API client + gateway (polling/webhook)
├── api/                   HTTP server + REST routes
└── web/                   vanilla dashboard SPA (no build step)
scripts/                   simulate.js, set-webhook.js
test/                      pipeline smoke tests (node:test)
```

The schema (`src/db/schema.js`) covers the wider blueprint — commerce,
marketing, consent, approvals, audit — so the data model is coherent as later
phases (orders, campaigns, visual workflow builder, multi‑bot) are built on top.

---

## Configuration reference

See `.env.example`. Everything has a safe default; the only value you need for a
live bot is `TELEGRAM_BOT_TOKEN`, and the only value for a live LLM is
`ANTHROPIC_API_KEY` (with `MODEL_PROVIDER=anthropic`).

## Security notes

- Bot token encrypted at rest; secrets are never logged or committed (`.env` is gitignored).
- Optional `DASHBOARD_TOKEN` bearer‑protects the dashboard + API.
- Server‑side validation, per‑action approval gates, full audit trail, emergency stop.
- Marketing is consent‑based only: the bot never messages users who haven't
  opted in, and `/stop` unsubscribes immediately.

## Roadmap

Phase 1 (this repo) — workforce foundation, inbox, agent builder, knowledge,
human takeover, approvals, analytics. Later phases add the product/order
workflows, consent‑based campaigns, a visual workflow builder, multiple bots and
a Telegram Mini App storefront.

## License

MIT
