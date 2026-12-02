# syntax=docker/dockerfile:1.29.0@sha256:572cebbc2b15e6f84c077742952674889cb63cd5e9b80abdffcbe587b6f19183
ARG NODE_VERSION=24.22.3-alpine@sha256:116b800c3754b440ee0aa3ed2f20f5bf3d99a554bfd9adeea09ea8017f6e85f5
ARG NGINX_VERSION=1.31.10-alpine@sha256:7fc0fb4af7bf006aeb31aea88069976060f8f0a0a86b667126742cc17f4e31ae

FROM node:${NODE_VERSION} AS build
WORKDIR /repo
RUN npm install -g pnpm@12.14.0

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN node -e 'if (!process.release.lts) throw new Error("An actual Node LTS build runtime is required")' \
  && test "$(pnpm --version)" = "$(node -p 'require("./package.json").packageManager.split("@")[1]')"
COPY apps/landing/package.json apps/landing/package.json
COPY packages/contracts/package.json packages/contracts/package.json
COPY packages/legal-content/package.json packages/legal-content/package.json

COPY apps/landing apps/landing
COPY packages/contracts packages/contracts
COPY packages/legal-content packages/legal-content
RUN pnpm install --frozen-lockfile \
  --filter siteinabox-landing... \
  --store-dir=/pnpm/store

ARG SITE_URL=https://example.com
ARG POSTHOG_PROJECT_TOKEN=
ARG POSTHOG_PUBLIC_HOST=https://r.siteinabox.nl
ARG POSTHOG_HOST=https://eu.posthog.com
ARG PUBLIC_TURNSTILE_SITE_KEY=0x4AAAAAAEAdWyBLvR8Rjeaz
ENV SITE_URL=${SITE_URL}
ENV NODE_ENV=production
RUN POSTHOG_PROJECT_TOKEN=${POSTHOG_PROJECT_TOKEN} POSTHOG_PUBLIC_HOST=${POSTHOG_PUBLIC_HOST} POSTHOG_HOST=${POSTHOG_HOST} PUBLIC_TURNSTILE_SITE_KEY=${PUBLIC_TURNSTILE_SITE_KEY} pnpm --filter siteinabox-landing build

FROM nginx:${NGINX_VERSION}
# Patch affected base-image libraries without changing Nginx itself.
RUN apk add --no-cache --upgrade 'brotli-libs>=1.2.1-r0' 'curl>=8.23.0-r0' 'libcurl>=8.23.0-r0' 'libexpat>=2.11.0-r0' 'libxslt>=1.1.43-r4' 'busybox>=1.37.0-r32' 'busybox-binsh>=1.37.0-r32' 'ssl_client>=1.37.0-r32'
RUN rm -f /etc/nginx/conf.d/default.conf
COPY apps/landing/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /repo/apps/landing/dist /usr/share/nginx/html

HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1/ >/dev/null || exit 1
EXPOSE 80
