# ─────────────────────────────────────────────────────────────────────────────
# Solynx Confidential Builder — nilCC Dockerfile
#
# This image runs INSIDE a Nillion nilCC Trusted Execution Environment (TEE).
# It receives a GitHub repo URL and commit hash via environment variables,
# builds the project, uploads the static output to Arweave via Irys, and
# reports back to the Solana program.
#
# Hardware isolation guarantees: the build process, source code, and any
# injected .env secrets are NEVER visible to the infrastructure provider.
#
# Build image: ghcr.io/yourorg/solynx-builder:latest
# ─────────────────────────────────────────────────────────────────────────────

FROM node:20-alpine AS base

# Install system dependencies for building native addons and git operations
RUN apk add --no-cache \
    git \
    curl \
    bash \
    python3 \
    make \
    g++ \
    ca-certificates \
    openssh-client

WORKDIR /solynx-builder

# ── Copy the builder entrypoint scripts ──────────────────────────────────────
COPY build_and_upload.sh /solynx-builder/build_and_upload.sh
COPY uploader/ /solynx-builder/uploader/

# Install the TypeScript uploader dependencies
RUN cd /solynx-builder/uploader && npm ci --omit=dev

RUN chmod +x /solynx-builder/build_and_upload.sh

# ── Environment variables (injected by nilCC sealed env) ─────────────────────
# These are NOT embedded in the image; nilCC injects them at runtime
# inside the TEE, ensuring they are never visible outside the enclave.
ENV GITHUB_REPO_URL=""
ENV BRANCH="main"
ENV COMMIT_HASH=""
ENV DOMAIN_NAME=""
ENV PROJECT_PUBKEY=""
ENV OWNER_PUBKEY=""
ENV TRIGGER_TX=""
ENV DEPLOYMENT_NONCE=""

# Secrets (nilCC sealed env — hardware-encrypted):
# ENV GITHUB_PAT=""
# ENV IRYS_PRIVATE_KEY=""
# ENV BACKEND_SIGNER_KEY=""
# ENV SOLANA_RPC=""
# ENV SOLYNX_PROGRAM_ID=""

# ── Run the build ─────────────────────────────────────────────────────────────
ENTRYPOINT ["/bin/bash", "/solynx-builder/build_and_upload.sh"]
