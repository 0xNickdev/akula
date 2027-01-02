# Runs untrusted skill code. Started with no network, a read-only root and no capabilities.
FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-pip git jq ca-certificates \
  && rm -rf /var/lib/apt/lists/*

# Outcome checks (render, behaviour) drive a headless Chromium. Everything they need lives in
# /opt/akula, outside the workspace, so nothing the agent writes can replace the grader's modules.
ENV PLAYWRIGHT_BROWSERS_PATH=/opt/akula/browsers
WORKDIR /opt/akula
RUN npm init -y >/dev/null \
  && npm install --no-audit --no-fund playwright@1.66.1 pngjs@8.0.0 esbuild@0.28.2 react@19.3.1 react-dom@19.3.1 \
  && npx playwright install --with-deps --only-shell chromium \
  && rm -rf /var/lib/apt/lists/* /root/.npm \
  && chmod -R a+rX /opt/akula
COPY browser-check.mjs /opt/akula/browser-check.mjs

USER 1000:1000
WORKDIR /workspace
