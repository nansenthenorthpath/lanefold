FROM node:22-slim AS build
RUN corepack enable && corepack prepare pnpm@12.29.0 --activate
WORKDIR /repo
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml tsconfig.base.json ./
COPY apps/web/package.json apps/web/
COPY packages/api-types/package.json packages/api-types/
COPY packages/shared/package.json packages/shared/
RUN pnpm install --frozen-lockfile --filter @lanefold/web...
COPY apps/web apps/web
COPY packages/api-types packages/api-types
COPY packages/shared packages/shared
RUN pnpm --filter @lanefold/shared build && pnpm --filter @lanefold/web build

FROM nginx:1.27-alpine
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /repo/apps/web/dist /usr/share/nginx/html
