# syntax=docker/dockerfile:1
FROM node:22.19.0-alpine AS base
RUN apk add --no-cache git && corepack enable
WORKDIR /app

# Dev stage — deps only, source bind-mounted
FROM base AS dev
COPY package.json yarn.lock ./
RUN --mount=type=cache,target=/root/.yarn/cache \
    YARN_CACHE_FOLDER=/root/.yarn/cache yarn install --frozen-lockfile
EXPOSE 3000
CMD ["yarn", "dev"]

# Builder
FROM base AS builder
COPY package.json yarn.lock ./
RUN --mount=type=cache,target=/root/.yarn/cache \
    YARN_CACHE_FOLDER=/root/.yarn/cache yarn install --frozen-lockfile
COPY . .
RUN yarn build

# Prod
FROM node:22.19.0-alpine AS prod
RUN apk add --no-cache git
WORKDIR /app
ENV NODE_ENV=production
ENV HOSTNAME=0.0.0.0
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
EXPOSE 3000
CMD ["node", "server.js"]
