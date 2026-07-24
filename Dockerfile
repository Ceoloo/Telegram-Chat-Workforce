# Telegram Chat Workforce — production image.
# Zero runtime dependencies: just the Node.js built-ins, so there is nothing
# to `npm install`. Small, fast, and reproducible.
FROM node:22-alpine

# Non-root for safety.
WORKDIR /app

# Copy only what the app needs at runtime.
COPY package.json ./
COPY src ./src
COPY scripts ./scripts

# Persistent data lives here (SQLite db). Mount a volume at this path,
# or override with DATA_DIR to point at a mounted disk elsewhere.
RUN mkdir -p /app/data && chown -R node:node /app
USER node

ENV NODE_ENV=production \
    PORT=3000 \
    TELEGRAM_MODE=webhook \
    DATA_DIR=/app/data

EXPOSE 3000
VOLUME ["/app/data"]

# Liveness: the API exposes /api/health.
HEALTHCHECK --interval=30s --timeout=5s --start-period=8s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["npm", "start"]
