FROM node:22-alpine

# Install minimal runtime utilities (Docker CLI, SSH client, Ping, Bash)
RUN apk add --no-cache docker-cli openssh-client iputils bash \
  && rm -rf /var/cache/apk/* /tmp/*

WORKDIR /app

# Install production-only dependencies and strip docs/types/tests/maps to minimize image size
COPY package*.json ./
RUN npm ci --omit=dev --no-audit --no-fund \
  && npm cache clean --force \
  && find node_modules -type f \( -name "*.md" -o -name "*.map" -o -name "*.d.ts" -o -name "LICENSE*" \) -delete \
  && find node_modules -type d \( -name "test" -o -name "tests" -o -name "docs" -o -name "examples" \) -prune -exec rm -rf {} + \
  && rm -rf /root/.npm /tmp/*

# Copy only pre-compiled runtime artifacts (public assets are already bundled in dist/)
COPY bin ./bin
COPY dist ./dist
COPY dist-server ./dist-server

# Persistent data directory for Admin PIN, Hub Token, Uptime Monitors, Alerts & 7d SQLite metrics
RUN mkdir -p /app/data

ENV NODE_ENV=production
ENV PORT=4000
ENV HOST=0.0.0.0
ENV SMARTMAC_DATA_DIR=/app/data

EXPOSE 4000

CMD ["node", "./dist-server/index.js"]
