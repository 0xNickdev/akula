# Runs untrusted skill code. Started with no network, a read-only root and no capabilities.
FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-pip git jq ca-certificates \
  && rm -rf /var/lib/apt/lists/*
USER 1000:1000
WORKDIR /workspace
