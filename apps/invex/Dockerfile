FROM node:22-alpine AS dependencies
RUN apk add --no-cache openssl
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM dependencies AS migrator
WORKDIR /app
COPY . .
RUN npx prisma generate
CMD ["npx", "prisma", "migrate", "deploy"]

FROM node:22-alpine AS builder
RUN apk add --no-cache openssl
WORKDIR /app
ARG NEXT_PUBLIC_INVEX_TURNSTILE_SITE_KEY
ENV NEXT_PUBLIC_INVEX_TURNSTILE_SITE_KEY=$NEXT_PUBLIC_INVEX_TURNSTILE_SITE_KEY
COPY --from=dependencies /app/node_modules ./node_modules
COPY . .
RUN npm run build
# Tesseract loads its worker dependencies through Node at runtime. Next output
# tracing does not discover all of them, so include the exact installed closure.
RUN mkdir -p /ocr-runtime/node_modules && \
    for package in tesseract.js bmp-js idb-keyval is-url node-fetch whatwg-url tr46 webidl-conversions opencollective-postinstall regenerator-runtime tesseract.js-core wasm-feature-detect zlibjs; do \
      cp -a "node_modules/$package" /ocr-runtime/node_modules/; \
    done

FROM node:22-alpine AS runner
RUN apk add --no-cache openssl
RUN addgroup -g 10001 -S invex && adduser -u 10001 -S -D -H -G invex invex
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000
ENV HOSTNAME=0.0.0.0
COPY --chown=invex:invex --from=builder /app/.next/standalone ./
COPY --chown=invex:invex --from=builder /ocr-runtime/node_modules ./node_modules
COPY --chown=invex:invex --from=builder /app/.next/static ./.next/static
COPY --chown=invex:invex --from=builder /app/public ./public
USER invex
EXPOSE 3000
CMD ["node", "server.js"]
