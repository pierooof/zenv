# syntax=docker/dockerfile:1
FROM node:26.15.1-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33 AS base
WORKDIR /zenv
ENV NODE_ENV=production

FROM base AS build
RUN npm install --global pnpm@12.21.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
# Sin el paquete raíz (herramientas de desarrollo) ni otra copia de Node.
RUN pnpm install --store-dir /store --fetch-timeout 10000 --no-runtime --frozen-lockfile --prod=false --filter @zenv/api... --filter @zenv/web...
COPY . .
RUN cd apps/api && node_modules/.bin/prisma generate && cd ../web && node_modules/.bin/vite build

# Solo las dependencias de ejecución de la API.
FROM build AS production
RUN rm -rf node_modules apps/*/node_modules packages/*/node_modules \
  && pnpm install --store-dir /store --no-runtime --frozen-lockfile --prod --ignore-scripts --filter @zenv/api...

# Lleva la CLI de Prisma, que la aplicación no necesita.
FROM build AS migrate
USER 10001:10001
WORKDIR /zenv/apps/api
CMD ["node_modules/.bin/prisma", "migrate", "deploy"]

FROM base AS app
COPY --from=production /zenv/node_modules node_modules
COPY --from=production /zenv/package.json ./
COPY --from=production /zenv/packages packages
COPY --from=production /zenv/apps/api apps/api
COPY --from=production /zenv/apps/web/dist apps/web/dist
USER 10001:10001
EXPOSE 3000
CMD ["node", "apps/api/src/server.ts"]

# Railway construye la última etapa: un solo contenedor que se prepara y migra al arrancar.
FROM build AS railway
RUN apk add --no-cache postgresql18-client su-exec
CMD ["deploy/railway.sh"]
