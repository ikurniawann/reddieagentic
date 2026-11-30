# WhatsApp for Reddie (EPIC-039): one Hermes WhatsApp bridge (Baileys) per
# account, run by supervisor.js. The bridge code comes from the pinned Hermes
# image; its npm dependencies are installed here, so the app image stays
# dependency-free.
FROM nousresearch/hermes-agent:v0.23.5 AS hermes

FROM node:22-alpine
RUN apk add --no-cache git ffmpeg
WORKDIR /opt/bridge
COPY --from=hermes /opt/hermes/scripts/whatsapp-bridge/ ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
WORKDIR /opt/wa
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY supervisor.js ./
RUN mkdir -p /data/wa && chown node:node /data/wa
USER node
ENV NODE_ENV=production
CMD ["node", "supervisor.js"]
