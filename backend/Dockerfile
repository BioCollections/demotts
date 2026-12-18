# ---------- Build ----------
FROM node:22-slim AS builder
WORKDIR /usr/src/app

COPY package*.json ./
RUN npm ci

COPY . .
RUN npm run build && npm prune --omit=dev

# ---------- Runtime ----------
FROM node:22-slim
WORKDIR /usr/src/app
# Demo build: src/demo-env.ts sets NODE_ENV=demo and sample data at start-up.

COPY --from=builder /usr/src/app/node_modules ./node_modules
COPY --from=builder /usr/src/app/package*.json ./
COPY --from=builder /usr/src/app/dist ./dist

# Configuration comes from the container environment
# (docker-compose env_file: backend/.env.production); no .env file is baked in.
EXPOSE 3020
CMD ["npm", "run", "start:prod"]
