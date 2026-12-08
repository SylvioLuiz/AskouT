# API do AskouT. Contexto de construção = raiz do repositório:
#   docker build -f apps/api/Dockerfile -t askout-api .
# NÃO foi construída nem rodada ainda (o ambiente de desenvolvimento não tem Docker em funcionamento): ver deploy/README.md.
FROM node:22-slim

RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app

# Só os package.json primeiro, para o cache das dependências.
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
COPY apps/admin/package.json apps/admin/package.json
COPY apps/mobile/package.json apps/mobile/package.json
COPY packages/availability-engine/package.json packages/availability-engine/package.json
RUN npm ci --workspace=@askout/api --include-workspace-root --include=dev

COPY packages packages
COPY apps/api apps/api
RUN npx prisma generate --schema apps/api/prisma/schema.prisma

ENV NODE_ENV=production
EXPOSE 3000
# Aplica as migrações pendentes e sobe a API. Em segundo plano, com prioridade baixa (nice) para não disputar CPU com a API:
# aplica os SQL de prisma/sql (restrições; ver apps/api/scripts/apply-sql.mjs) e, BACKGROUND_DELAY segundos depois
# (padrão 120, para a API terminar de subir e o deploy anterior sair do ar), roda um depois do outro o histórico de exemplo
# com lugares do Google (uma vez por banco; ver apps/api/scripts/seed-history-places.ts) e a importação dos eventos reais
# (a cada deploy, sem duplicar; IMPORT_EVENTS=off desliga; ver apps/api/scripts/import-real-events.ts).
# Antes tudo rodava junto com a subida da API, e vários deploys seguidos deixavam os endpoints com timeout.
# A porta vem da variável PORT (a hospedagem define).
CMD ["sh", "-c", "npx prisma migrate deploy --schema apps/api/prisma/schema.prisma && (nice -n 19 node apps/api/scripts/apply-sql.mjs &) && ((sleep ${BACKGROUND_DELAY:-120}; nice -n 19 npx tsx apps/api/scripts/seed-history-places.ts; nice -n 19 npx tsx apps/api/scripts/import-real-events.ts --apply) &) && exec npx tsx --tsconfig apps/api/tsconfig.build.json apps/api/src/http/main.ts"]
