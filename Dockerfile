# agenticreddie: HG Chat Center di dalam container.
# Tanpa dependency npm dan tanpa build step; butuh Node >= 22.5 (node:sqlite).
FROM node:22-alpine

# git dipakai Settings > Sistem untuk menampilkan versi; wget untuk healthcheck.
RUN apk add --no-cache git wget

WORKDIR /app
COPY --chown=node:node . .
RUN mkdir -p /app/data && chown node:node /app/data

USER node
ENV NODE_ENV=production
CMD ["node", "server.js"]
