# Multi-stage Dockerfile for Boardflow (Unified Client + Sync Server)
FROM node:22-alpine AS builder

WORKDIR /app

# Copy all files for workspace resolution
COPY package*.json ./
COPY tsconfig.base.json ./
COPY packages/shared ./packages/shared
COPY packages/client ./packages/client
COPY packages/server ./packages/server

# Install all workspace dependencies
RUN npm ci

# Build client SPA and server bundle
RUN npm run build --workspace @boardflow/client
RUN npm run build --workspace @boardflow/server

# Production runner stage
FROM node:22-alpine AS runner

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=8080
ENV CLIENT_ORIGIN=*

# Copy manifests and install production dependencies
COPY package*.json ./
COPY packages/shared/package.json ./packages/shared/package.json
COPY packages/server/package.json ./packages/server/package.json
COPY packages/client/package.json ./packages/client/package.json

RUN npm ci --omit=dev

# Copy compiled bundles from builder stage
COPY --from=builder /app/packages/client/dist ./packages/client/dist
COPY --from=builder /app/packages/server/dist ./packages/server/dist

EXPOSE 8080
USER node
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD node -e "fetch('http://127.0.0.1:' + process.env.PORT + '/health').then(r => { if (!r.ok) process.exit(1) }).catch(() => process.exit(1))"

CMD ["node", "packages/server/dist/index.js"]
