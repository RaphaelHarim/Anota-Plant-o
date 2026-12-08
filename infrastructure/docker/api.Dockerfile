# Targets:
#   runtime (padrão): API HTTP + comandos de operação compilados (dist/cli/*). Sem CLI do Prisma.
#   migrate         : aplica migrations e sincroniza o catálogo RBAC (job de release).
#   docker build -f infrastructure/docker/api.Dockerfile -t anota-api .
#   docker build -f infrastructure/docker/api.Dockerfile --target migrate -t anota-api-migrate .
# Redes com proxy TLS corporativo: passe a CA como secret (não fica gravada na imagem):
#   docker build --secret id=extra_ca,src=/caminho/ca.crt ...

ARG NODE_IMAGE=node:22-bookworm-slim
FROM ${NODE_IMAGE} AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH
RUN corepack enable && apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /repo

FROM base AS build
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json turbo.json ./
COPY packages/config/package.json packages/config/
COPY packages/domain/package.json packages/domain/
COPY apps/api/package.json apps/api/
RUN --mount=type=cache,id=pnpm,target=/pnpm/store --mount=type=secret,id=extra_ca,required=false \
  NODE_EXTRA_CA_CERTS=/run/secrets/extra_ca pnpm install --frozen-lockfile --filter "@anota/api..."
COPY packages/ packages/
COPY apps/api/ apps/api/
RUN pnpm --filter @anota/domain build && pnpm --filter @anota/api build
# Pacote autocontido apenas com dependências de produção.
RUN --mount=type=cache,id=pnpm,target=/pnpm/store --mount=type=secret,id=extra_ca,required=false \
  export NODE_EXTRA_CA_CERTS=/run/secrets/extra_ca \
  && pnpm --filter @anota/api deploy --legacy --prod /out \
  && cd /out && /repo/apps/api/node_modules/.bin/prisma generate --schema prisma/schema.prisma

# Job de release: migrations + catálogo. Usa o estágio de build (tem o CLI do Prisma).
FROM build AS migrate
WORKDIR /repo/apps/api
USER node
CMD ["sh", "-c", "node_modules/.bin/prisma migrate deploy && node dist/cli/seed-catalog.js"]

FROM ${NODE_IMAGE} AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates tini \
  && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=node:node /out/package.json ./
COPY --from=build --chown=node:node /out/node_modules ./node_modules
COPY --from=build --chown=node:node /out/dist ./dist
COPY --from=build --chown=node:node /out/prisma ./prisma
USER node
EXPOSE 3333
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3333)+'/v1/health/live').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "dist/main.js"]
