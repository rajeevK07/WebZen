#!/usr/bin/env node
// upload.js — Uploads a static build directory to Arweave via Irys
// Outputs "MANIFEST_ID=<id>" to stdout on success so build_and_upload.sh can parse it.
//
// Usage:
//   node upload.js --dir ./out --token solana --node https://node1.irys.xyz --rpc <RPC>

import Irys from "@irys/sdk";
import fs from "fs";
import path from "path";
import mime from "mime-types";
import { glob } from "glob";
import minimist from "minimist";

const argv = minimist(process.argv.slice(2));
const BUILD_DIR = argv.dir;
const TOKEN = argv.token || "solana";
const NODE_URL = argv.node || "https://node1.irys.xyz";
const RPC = argv.rpc || process.env.SOLANA_RPC || "https://api.devnet.solana.com";
const PRIVATE_KEY = process.env.IRYS_PRIVATE_KEY || process.env.BACKEND_SIGNER_KEY;

if (!BUILD_DIR) {
  console.error("ERROR: --dir is required");
  process.exit(1);
}
if (!PRIVATE_KEY) {
  console.error("ERROR: IRYS_PRIVATE_KEY or BACKEND_SIGNER_KEY env var is required");
  process.exit(1);
}
if (!fs.existsSync(BUILD_DIR)) {
  console.error(`ERROR: Build directory does not exist: ${BUILD_DIR}`);
  process.exit(1);
}

console.log(`[Upload] Connecting to Irys: ${NODE_URL} (${TOKEN})`);
console.log(`[Upload] RPC: ${RPC}`);
console.log(`[Upload] Build dir: ${BUILD_DIR}`);

const irys = new Irys({
  url: NODE_URL,
  token: TOKEN,
  key: PRIVATE_KEY,
  config: {
    providerUrl: RPC,
  },
});

async function fundIfNeeded(cost) {
  const balance = await irys.getLoadedBalance();
  console.log(`[Upload] Balance: ${irys.utils.fromAtomic(balance)} ${TOKEN}`);
  if (balance.lt(cost.multipliedBy(1.1))) {
    const fund = cost.multipliedBy(1.2).minus(balance).integerValue();
    console.log(`[Upload] Funding ${irys.utils.fromAtomic(fund)} ${TOKEN}...`);
    await irys.fund(fund);
  }
}

async function main() {
  // Gather all files
  const files = await glob("**/*", {
    cwd: BUILD_DIR,
    nodir: true,
    absolute: false,
  });

  if (files.length === 0) {
    console.error("ERROR: No files found in build directory");
    process.exit(1);
  }

  console.log(`[Upload] Found ${files.length} files to upload`);

  // Build the upload array
  const uploads = files.map((relPath) => {
    const absPath = path.join(BUILD_DIR, relPath);
    const contentType = mime.lookup(relPath) || "application/octet-stream";
    return {
      path: absPath,
      tags: [
        { name: "Content-Type", value: contentType },
        { name: "App-Name", value: "Webzen" },
        { name: "File-Path", value: relPath },
      ],
    };
  });

  // Estimate cost
  let totalSize = 0;
  for (const u of uploads) {
    totalSize += fs.statSync(u.path).size;
  }
  const price = await irys.getPrice(totalSize + 1024 * 100); // add manifest overhead
  console.log(`[Upload] Estimated cost: ${irys.utils.fromAtomic(price)} ${TOKEN}`);

  await fundIfNeeded(price);

  // Upload folder → returns a manifest transaction
  console.log(`[Upload] Uploading ${files.length} files...`);
  const receipt = await irys.uploadFolder(BUILD_DIR, {
    indexFile: "index.html",
    batchSize: 10,
    keepDeleted: false,
    logFunction: (log) => console.log(`  [Irys] ${log}`),
  });

  const manifestId = receipt.manifestId ?? receipt.id;
  console.log(`[Upload] ✅ Upload complete`);
  console.log(`[Upload]    Manifest ID: ${manifestId}`);
  console.log(`[Upload]    URL: https://gateway.irys.xyz/${manifestId}`);

  // This line is parsed by build_and_upload.sh
  console.log(`MANIFEST_ID=${manifestId}`);
}

main().catch((err) => {
  console.error("[Upload] FATAL:", err.message || err);
  process.exit(1);
});
