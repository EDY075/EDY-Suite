FROM node:24-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS base
WORKDIR /srv

FROM base AS build
COPY package.json package-lock.json ./
COPY totvs/package*.json ./totvs/
RUN npm ci --no-fund --no-audit && npm ci --prefix totvs --no-fund --no-audit
COPY . .
RUN npm run build && npm prune --omit=dev --no-fund --no-audit

FROM base
ENV NODE_ENV=production CONTAINER=1 EDY_MODEL=off
ARG SUITE_UID=1000
RUN mkdir /srv/data && chown ${SUITE_UID}:node /srv/data
COPY --from=build /srv/node_modules ./node_modules
COPY --from=build /srv/dist ./dist
COPY server ./server
COPY scripts/backup.mjs ./scripts/backup.mjs
COPY package.json shared.ts scenario.ts ./
USER ${SUITE_UID}:node
EXPOSE 3411
CMD ["node", "server/start.ts"]
