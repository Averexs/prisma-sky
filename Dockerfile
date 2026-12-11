FROM node:22-bookworm-slim

LABEL org.opencontainers.image.title="Prisma Sky" \
      org.opencontainers.image.description="Self-hosted family wall calendar & dashboard for old iPads" \
      org.opencontainers.image.source="https://github.com/Averexs/prisma-sky" \
      org.opencontainers.image.licenses="MIT"

ENV NODE_ENV=production \
    PORT=8080 \
    DATA_DIR=/data \
    CHROMIUM_PATH=/usr/bin/chromium

# Chromium is used to open recipe pages like a real browser when importing
# (the same approach RecipeSage uses with its Browserless container).
# It only runs during an import. Set BROWSER_IMPORT=0 to turn it off.
RUN apt-get update \
 && apt-get install -y --no-install-recommends chromium fonts-liberation ca-certificates \
 && rm -rf /var/lib/apt/lists/* /usr/share/doc/* /usr/share/man/*

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force

COPY server ./server
COPY public ./public

RUN mkdir -p /data
VOLUME ["/data"]
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8080)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server/index.js"]
