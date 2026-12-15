FROM node:26-slim AS build
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
RUN corepack enable && corepack prepare pnpm@12.29.0 --activate
WORKDIR /repo
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml tsconfig.base.json ./
COPY apps/api/package.json apps/api/
COPY packages/api-types/package.json packages/api-types/
COPY packages/shared/package.json packages/shared/
RUN pnpm install --frozen-lockfile --filter @lanefold/api...
COPY packages/shared packages/shared
COPY apps/api apps/api
RUN pnpm --filter @lanefold/shared build && pnpm --filter @lanefold/api exec prisma generate && pnpm --filter @lanefold/api build

FROM node:26-slim
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
RUN corepack enable && corepack prepare pnpm@12.29.0 --activate
WORKDIR /repo
COPY --from=build /repo /repo
WORKDIR /repo/apps/api
RUN mkdir -p uploads && chown -R node:node uploads
ENV NODE_ENV=production
USER node
HEALTHCHECK --interval=10s --timeout=3s --start-period=20s --retries=6 CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health/live').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/main.js"]
