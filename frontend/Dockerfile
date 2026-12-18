# One image per site: build with --build-arg BRAND=tts or BRAND=ikms.
# The brand is frozen into the bundle; an image cannot be re-branded at runtime.

# ---------- Build ----------
FROM node:20.18-alpine AS builder
WORKDIR /usr/src/app

ARG BRAND
ENV NEXT_PUBLIC_BRAND=$BRAND

COPY package*.json ./
RUN npm ci

COPY . .
RUN npm run build

# ---------- Runtime ----------
FROM node:20.18-alpine
WORKDIR /usr/src/app
ENV NODE_ENV=production

# next.config.ts reads the brand again at start-up to find the build folder.
ARG BRAND
ENV NEXT_PUBLIC_BRAND=$BRAND

COPY --from=builder /usr/src/app/public ./public
COPY --from=builder /usr/src/app/.next-$BRAND ./.next-$BRAND
COPY --from=builder /usr/src/app/node_modules ./node_modules
COPY --from=builder /usr/src/app/package.json ./
COPY --from=builder /usr/src/app/next.config.ts ./
# next.config.ts imports the brand list from here.
COPY --from=builder /usr/src/app/src/brand/ids.ts ./src/brand/ids.ts

# `npm start` runs `next start`, which listens on $PORT (set in docker-compose.yml).
CMD ["npm", "start"]
