#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
# Solynx Confidential Builder — Build & Upload Script
#
# Runs INSIDE the Nillion nilCC TEE. Every variable prefixed with SEALED_
# is injected by nilCC from the encrypted sealed environment.
#
# Exit codes:
#   0 — success
#   1 — build/upload failure (triggers mark_deployment_failed on-chain)
# ─────────────────────────────────────────────────────────────────────────────

set -euo pipefail

# ── Log helper ────────────────────────────────────────────────────────────────
log() { echo "[$(date -Iseconds)] [Solynx-Builder] $*"; }
err() { echo "[$(date -Iseconds)] [Solynx-Builder] ERROR: $*" >&2; }

# ── Validate required env vars ────────────────────────────────────────────────
REQUIRED_VARS=(
  GITHUB_REPO_URL
  COMMIT_HASH
  DOMAIN_NAME
  PROJECT_PUBKEY
  IRYS_PRIVATE_KEY
  BACKEND_SIGNER_KEY
  SOLANA_RPC
  SOLYNX_PROGRAM_ID
)

for var in "${REQUIRED_VARS[@]}"; do
  if [[ -z "${!var:-}" ]]; then
    err "Required environment variable '$var' is not set"
    exit 1
  fi
done

BRANCH="${BRANCH:-main}"
REPO_DIR="/tmp/solynx-repo"
BUILD_START=$(date +%s)

log "═══════════════════════════════════════════════════════"
log "  Solynx Confidential Build — nilCC TEE"
log "  Domain   : ${DOMAIN_NAME}"
log "  Repo     : ${GITHUB_REPO_URL}"
log "  Branch   : ${BRANCH}"
log "  Commit   : ${COMMIT_HASH}"
log "  Project  : ${PROJECT_PUBKEY}"
log "═══════════════════════════════════════════════════════"

# ── Clone the repository ──────────────────────────────────────────────────────
log "Cloning repository..."
rm -rf "${REPO_DIR}"

# Use GitHub PAT if provided (private repos)
CLONE_URL="${GITHUB_REPO_URL}"
if [[ -n "${GITHUB_PAT:-}" ]]; then
  # Inject PAT into HTTPS URL: https://<pat>@github.com/user/repo.git
  CLONE_URL=$(echo "${GITHUB_REPO_URL}" | sed "s|https://|https://${GITHUB_PAT}@|")
fi

git clone \
  --depth 1 \
  --branch "${BRANCH}" \
  "${CLONE_URL}" \
  "${REPO_DIR}"

# Checkout to the exact commit
cd "${REPO_DIR}"
git checkout "${COMMIT_HASH}"

log "Repository cloned. Commit: $(git log -1 --oneline)"

# ── Detect project type ───────────────────────────────────────────────────────
DETECTED_TYPE="unknown"
BUILD_OUTPUT_DIR=""

if [[ -f "package.json" ]]; then
  if grep -q '"next"' package.json 2>/dev/null; then
    DETECTED_TYPE="nextjs"
    BUILD_OUTPUT_DIR="${REPO_DIR}/out"
    log "Detected: Next.js project"
  elif grep -q '"react-scripts"' package.json 2>/dev/null || grep -q '"react"' package.json 2>/dev/null; then
    DETECTED_TYPE="react"
    BUILD_OUTPUT_DIR="${REPO_DIR}/build"
    log "Detected: React (CRA) project"
  elif grep -q '"vite"' package.json 2>/dev/null; then
    DETECTED_TYPE="vite"
    BUILD_OUTPUT_DIR="${REPO_DIR}/dist"
    log "Detected: Vite project"
  else
    DETECTED_TYPE="node"
    BUILD_OUTPUT_DIR="${REPO_DIR}/dist"
    log "Detected: Generic Node.js project"
  fi
else
  DETECTED_TYPE="static"
  BUILD_OUTPUT_DIR="${REPO_DIR}"
  log "Detected: Static HTML site"
fi

# ── Inject .env secrets ───────────────────────────────────────────────────────
# The nilCC sealed environment may contain DOTENV_CONTENT as a base64-encoded
# .env file. Decode and write it to the project root.
if [[ -n "${DOTENV_CONTENT:-}" ]]; then
  log "Injecting encrypted .env secrets..."
  echo "${DOTENV_CONTENT}" | base64 -d > "${REPO_DIR}/.env"
  echo "${DOTENV_CONTENT}" | base64 -d > "${REPO_DIR}/.env.local"
  echo "${DOTENV_CONTENT}" | base64 -d > "${REPO_DIR}/.env.production"
  log ".env files written (${#DOTENV_CONTENT} base64 chars)"
fi

# ── Patch next.config for static export ──────────────────────────────────────
if [[ "${DETECTED_TYPE}" == "nextjs" ]]; then
  CONFIG_FILE=""
  for ext in js ts mjs cjs; do
    if [[ -f "next.config.${ext}" ]]; then
      CONFIG_FILE="next.config.${ext}"
      break
    fi
  done

  if [[ -n "${CONFIG_FILE}" ]]; then
    # Ensure output: 'export' is set
    if ! grep -q "output.*export" "${CONFIG_FILE}"; then
      log "Patching ${CONFIG_FILE} to add output: 'export'..."
      # Handle 'const nextConfig = {' and 'const nextConfig: NextConfig = {'
      sed -i -E "s/(const[[:space:]]+nextConfig[^=]*=[[:space:]]*\{)/\1\n  output: 'export',\n  trailingSlash: true,\n  images: { unoptimized: true },/g" "${CONFIG_FILE}" || true
    fi
  else
    log "Creating next.config.js with static export..."
    cat > next.config.js << 'EOF'
/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'export',
  trailingSlash: true,
  images: { unoptimized: true },
};
module.exports = nextConfig;
EOF
  fi
fi

# ── Install dependencies ──────────────────────────────────────────────────────
if [[ -f "package.json" ]]; then
  log "Installing dependencies (npm ci --include=dev)..."
  # Use --ignore-scripts for security (prevents postinstall attacks)
  npm ci --include=dev --ignore-scripts 2>&1 | tail -20
  log "Dependencies installed"
fi

# ── Run the build ─────────────────────────────────────────────────────────────
log "Building project..."

if [[ "${DETECTED_TYPE}" == "static" ]]; then
  log "Static site — skipping build step"
else
  npm run build 2>&1
fi

BUILD_END=$(date +%s)
BUILD_DURATION=$((BUILD_END - BUILD_START))
log "Build completed in ${BUILD_DURATION}s"

# ── Verify build output exists ────────────────────────────────────────────────
if [[ ! -d "${BUILD_OUTPUT_DIR}" ]]; then
  err "Build output directory not found: ${BUILD_OUTPUT_DIR}"
  exit 1
fi

OUTPUT_FILE_COUNT=$(find "${BUILD_OUTPUT_DIR}" -type f | wc -l)
log "Build output: ${OUTPUT_FILE_COUNT} files in ${BUILD_OUTPUT_DIR}"

if [[ "${OUTPUT_FILE_COUNT}" -eq 0 ]]; then
  err "Build output directory is empty!"
  exit 1
fi

# ── Upload to Irys ────────────────────────────────────────────────────────────
log "Uploading to Arweave via Irys..."

# Detect whether to use devnet or mainnet Irys based on Solana RPC
IRYS_NODE_URL="https://node1.irys.xyz"
if [[ "${SOLANA_RPC}" == *"devnet"* ]]; then
  IRYS_NODE_URL="https://devnet.irys.xyz"
fi

node /solynx-builder/uploader/upload.js \
  --dir "${BUILD_OUTPUT_DIR}" \
  --token "solana" \
  --node "${IRYS_NODE_URL}" \
  --rpc "${SOLANA_RPC}" 2>&1 | tee /tmp/upload.log

IRYS_MANIFEST_ID=$(grep "MANIFEST_ID=" /tmp/upload.log | cut -d= -f2 || echo "")

if [[ -z "${IRYS_MANIFEST_ID}" ]]; then
  err "Irys upload failed — no manifest ID returned"
  exit 1
fi

log "✅ Upload complete! Manifest ID: ${IRYS_MANIFEST_ID}"
log "   URL: https://gateway.irys.xyz/${IRYS_MANIFEST_ID}"

# ── Submit result back to Solana program ──────────────────────────────────────
log "Submitting deployment hash to Solana..."

node /solynx-builder/uploader/submit.js \
  --program "${SOLYNX_PROGRAM_ID}" \
  --project "${PROJECT_PUBKEY}" \
  --irys-id "${IRYS_MANIFEST_ID}" \
  --commit "${COMMIT_HASH}" \
  --duration "${BUILD_DURATION}" \
  --domain "${DOMAIN_NAME}" \
  --rpc "${SOLANA_RPC}"

SUBMIT_STATUS=$?

if [[ "${SUBMIT_STATUS}" -ne 0 ]]; then
  err "Failed to submit deployment hash to Solana (exit: ${SUBMIT_STATUS})"
  exit 1
fi

TOTAL_END=$(date +%s)
TOTAL_DURATION=$((TOTAL_END - BUILD_START))

log "═══════════════════════════════════════════════════════"
log "  ✅ Solynx Deployment Complete"
log "  Domain    : ${DOMAIN_NAME}"
log "  Irys ID   : ${IRYS_MANIFEST_ID}"
log "  Irys URL  : https://gateway.irys.xyz/${IRYS_MANIFEST_ID}"
log "  Duration  : ${TOTAL_DURATION}s"
log "═══════════════════════════════════════════════════════"
