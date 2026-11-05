FROM node:24-bookworm-slim
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
# better-sqlite3 is a native module; these tools build it when no prebuilt binary fits.
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ ca-certificates && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
RUN npm ci --foreground-scripts
COPY . .
RUN npm run build
ENV NODE_ENV=production
CMD ["node", "scripts/start.mjs"]
