FROM node:22-alpine

WORKDIR /app

ENV NODE_ENV=production \
    PORT=3000 \
    DB_PATH=/app/data/weather.sqlite

# Copy only what the service needs at runtime. No dependencies to install:
# the HTTP server and the SQLite driver are both part of Node itself.
COPY package.json ./
COPY src ./src
COPY migrations ./migrations
COPY config ./config
COPY scripts ./scripts

# The database lives in a directory the unprivileged user can write to.
RUN mkdir -p /app/data && chown -R node:node /app

USER node

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "src/server.js"]
