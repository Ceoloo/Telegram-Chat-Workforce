# Deploying in webhook mode

In production, run the workforce with **webhooks** instead of polling: Telegram
pushes each update to your public HTTPS endpoint, which is lower-latency and
scales better.

The app registers the webhook **for you** on startup when:

```ini
TELEGRAM_MODE=webhook
TELEGRAM_BOT_TOKEN=123456:your-token
PUBLIC_URL=https://your-public-host      # the HTTPS URL that reaches this app
TELEGRAM_WEBHOOK_SECRET=a-long-random-string
```

It calls `setWebhook` to `${PUBLIC_URL}/telegram/webhook/${TELEGRAM_WEBHOOK_SECRET}`
and verifies Telegram's `X-Telegram-Bot-Api-Secret-Token` header on every
request. Requirements Telegram imposes: **HTTPS**, a valid certificate, and port
443/80/88/8443 on the public side (your host/proxy handles this).

> `PUBLIC_URL` is auto-detected on Render, Fly and Railway (via their injected
> URL vars), so on those platforms you don't need to set it.

---

## Option A — Render (one click, free HTTPS)

Best if you want a public URL with zero networking setup.

1. Push this repo to GitHub.
2. In Render: **New +** → **Blueprint** → select the repo. It reads
   [`render.yaml`](./render.yaml).
3. When prompted, paste your `TELEGRAM_BOT_TOKEN` (kept out of git). The webhook
   secret, `SECRET_KEY` and a `DASHBOARD_TOKEN` are generated automatically.
4. Deploy. On boot the log prints `✓ webhook set: https://…onrender.com/telegram/webhook/…`.

Persistent SQLite is on a 1 GB disk mounted at `/var/data` (`DATA_DIR`).

## Option B — Fly.io (one command, persistent volume)

```bash
fly launch --copy-config --now                 # uses fly.toml + Dockerfile
fly volumes create data --size 1               # persistent SQLite
fly secrets set TELEGRAM_BOT_TOKEN=123456:your-token \
                SECRET_KEY=$(openssl rand -hex 24) \
                TELEGRAM_WEBHOOK_SECRET=$(openssl rand -hex 16)
fly deploy
```

`PUBLIC_URL` resolves to `https://<app>.fly.dev` automatically.

## Option C — Docker / Docker Compose (your own host)

You provide the public HTTPS endpoint (reverse proxy or tunnel).

```bash
cp .env.example .env      # set TELEGRAM_BOT_TOKEN, PUBLIC_URL, TELEGRAM_MODE=webhook, TELEGRAM_WEBHOOK_SECRET
docker compose up -d --build
docker compose logs -f    # watch for "webhook set"
```

Put HTTPS in front of the container on port 3000. Two common ways:

**Caddy** (automatic TLS) — `Caddyfile`:
```
workforce.example.com {
    reverse_proxy localhost:3000
}
```
Then set `PUBLIC_URL=https://workforce.example.com` in `.env`.

**Cloudflare Tunnel** (no open ports / public IP needed):
```bash
cloudflared tunnel --url http://localhost:3000
# use the printed https://<name>.trycloudflare.com as PUBLIC_URL
```

### Plain Docker (no compose)
```bash
docker build -t telegram-chat-workforce .
docker run -d --name workforce -p 3000:3000 \
  --env-file .env -e TELEGRAM_MODE=webhook \
  -v workforce-data:/app/data telegram-chat-workforce
```

---

## Managing the webhook manually

```bash
npm run set-webhook            # register PUBLIC_URL/telegram/webhook/<secret>
npm run set-webhook -- delete  # remove it (revert to polling)
```

Check status any time (shows pending update count, last error) via Telegram:
`https://api.telegram.org/bot<token>/getWebhookInfo`.

## Operational notes

- **Health check:** `GET /api/health` returns `200` — wired into the Docker
  `HEALTHCHECK`, Compose, Render `healthCheckPath` and Fly checks.
- **Persistence:** SQLite lives under `DATA_DIR`. Mount a volume/disk there or
  the database resets on redeploy.
- **Secrets:** the bot token is encrypted at rest with `SECRET_KEY` — set a
  strong, stable `SECRET_KEY` in production (changing it invalidates the stored
  encrypted token). Never commit `.env`.
- **Dashboard auth:** set `DASHBOARD_TOKEN` so the dashboard/API require a bearer
  token (the UI prompts for it and stores it locally).
- **Switching to a live LLM:** set `MODEL_PROVIDER=anthropic` and
  `ANTHROPIC_API_KEY`; otherwise the deterministic mock provider is used.
- **Scaling:** webhook intake is stateless per request; run behind a load
  balancer. If you run multiple instances, point them at one shared database
  (migrate from SQLite to Postgres — the data-access layer is isolated in
  `src/store.js` / `src/db/` for exactly this).
