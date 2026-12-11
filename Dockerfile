# syntax=docker/dockerfile:1
# Central de Tarefas IA (Nico Task). O banco fica no volume /app/data.

FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:24-bookworm-slim AS dependencias
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force

FROM node:24-bookworm-slim AS runtime
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=4190 \
    NICO_DATA_DIR=/app/data \
    NICO_BACKUP_DIR=/app/copias
WORKDIR /app
COPY --from=dependencias --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/package.json ./package.json
COPY --from=build --chown=node:node /app/server ./server
COPY --from=build --chown=node:node /app/scripts ./scripts
COPY --from=build --chown=node:node /app/dist ./dist
RUN mkdir -p /app/data /app/copias && chown node:node /app/data /app/copias
# Cópias diárias do banco ficam num volume separado do banco
VOLUME ["/app/data", "/app/copias"]
EXPOSE 4190
USER node
# http.get e não fetch: o fetch do Node recusa a porta 4190 ("bad port", lista de portas bloqueadas do WHATWG)
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "require('http').get('http://127.0.0.1:4190/api/saude',r=>process.exit(r.statusCode===200?0:1)).on('error',()=>process.exit(1))"
CMD ["node", "server/index.mjs"]
