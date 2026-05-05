/**
 * Webzen — Irys (Arweave) Uploader
 *
 * Uses the @irys/sdk to upload a complete static build directory to Arweave
 * with a proper Arweave Path Manifest so the site is accessible at:
 *   https://gateway.irys.xyz/<manifest_id>
 * 
 * The returned manifest transaction ID is stored on-chain via the
 * `update_deployment_hash` Anchor instruction.
 */

import Irys from "@irys/sdk";
import fs from "fs";
import path from "path";
import mime from "mime-types";

// ─────────────────────────────────────────────────────────────────────────────
// TYPES
// ─────────────────────────────────────────────────────────────────────────────

export interface IrysUploadResult {
  success: boolean;
  manifestId?: string;          // Root Arweave Manifest TX ID — stored on-chain
  manifestUrl?: string;         // https://gateway.irys.xyz/<manifestId>
  fileCount?: number;
  totalBytes?: number;
  fileIndex?: Record<string, string>;  // relativePath -> txId
  error?: string;
}

export interface IrysConfig {
  /** Irys node URL: "https://node1.irys.xyz" (mainnet) or "https://devnet.irys.xyz" */
  nodeUrl: string;
  /** "solana" — pays via Solana/USDC. Use "arweave" for AR token payments */
  token: "solana" | "arweave" | "ethereum";
  /** Private key for the payment wallet (base58 for Solana, JWK for Arweave) */
  privateKey: string;
  /** RPC endpoint for Solana devnet/mainnet (only needed for solana token) */
  rpcUrl?: string;
  /** Tags to add to every transaction */
  globalTags?: Array<{ name: string; value: string }>;
}

// ─────────────────────────────────────────────────────────────────────────────
// MAIN UPLOADER
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Uploads an entire static build directory to Arweave via Irys.
 *
 * Steps:
 *   1. Fund the Irys node if balance is insufficient
 *   2. Upload every file individually (retries on failure)
 *   3. Build an Arweave Path Manifest
 *   4. Upload the manifest
 *   5. Return the root manifest ID
 *
 * @param buildDir  Absolute path to the static build output (e.g. /tmp/webzen-build-xxx/out)
 * @param config    Irys configuration (node, token, wallet key)
 * @param tags      Optional per-deployment metadata tags
 */
export async function uploadToIrys(
  buildDir: string,
  config: IrysConfig,
  tags: Array<{ name: string; value: string }> = []
): Promise<IrysUploadResult> {
  try {
    // ── Validate build dir ──────────────────────────────────────────────────
    if (!fs.existsSync(buildDir)) {
      return { success: false, error: `Build directory not found: ${buildDir}` };
    }
    if (!fs.statSync(buildDir).isDirectory()) {
      return { success: false, error: `Path is not a directory: ${buildDir}` };
    }

    // ── Initialize Irys client ──────────────────────────────────────────────
    const irysConfig: Record<string, any> = {
      url: config.nodeUrl,
      token: config.token,
      key: config.privateKey,
    };

    if (config.token === "solana" && config.rpcUrl) {
      irysConfig.config = { providerUrl: config.rpcUrl };
    }

    const irys = new Irys(irysConfig as any);

    // ── Check and fund balance ──────────────────────────────────────────────
    const allFiles = getAllFiles(buildDir);
    if (allFiles.length === 0) {
      return { success: false, error: "Build directory is empty — nothing to upload" };
    }

    const totalBytes = allFiles.reduce((sum, f) => sum + fs.statSync(f).size, 0);
    console.log(`[Irys] Found ${allFiles.length} files (${(totalBytes / 1024).toFixed(1)} KB)`);

    // Fund if needed (adds ~20% buffer)
    await ensureFunded(irys, totalBytes * 1.2);

    // ── Upload individual files ─────────────────────────────────────────────
    const fileIndex: Record<string, string> = {};
    const globalTags = [
      { name: "App-Name", value: "Webzen" },
      { name: "App-Version", value: "1.0.0" },
      { name: "Protocol", value: "WebzenCICD" },
      ...(config.globalTags ?? []),
      ...tags,
    ];

    let uploadedBytes = 0;
    for (const filePath of allFiles) {
      const relativePath = path.relative(buildDir, filePath).replace(/\\/g, "/");
      const contentType = (mime.lookup(filePath) || "application/octet-stream") as string;

      const fileTags = [
        ...globalTags,
        { name: "Content-Type", value: contentType },
        { name: "File-Path", value: relativePath },
      ];

      const txId = await uploadFileWithRetry(irys, filePath, fileTags);
      fileIndex[relativePath] = txId;
      uploadedBytes += fs.statSync(filePath).size;

      const progress = ((uploadedBytes / totalBytes) * 100).toFixed(0);
      console.log(`[Irys] [${progress}%] Uploaded ${relativePath} → ${txId}`);
    }

    // ── Build Arweave Path Manifest ─────────────────────────────────────────
    const paths: Record<string, { id: string }> = {};
    for (const [relPath, txId] of Object.entries(fileIndex)) {
      // Normalize: map "" (root) and "index.html" both to the root path
      const manifestPath = relPath === "index.html" ? "" : relPath;
      paths[manifestPath] = { id: txId };
      // Also keep the explicit path for direct linking
      if (relPath !== "index.html") {
        paths[relPath] = { id: txId };
      }
    }

    const manifest = {
      manifest: "arweave/paths",
      version: "0.1.0",
      index: { path: "index.html" },
      paths,
    };

    const manifestTags = [
      ...globalTags,
      { name: "Content-Type", value: "application/x.arweave-manifest+json" },
      { name: "Type", value: "path-manifest" },
    ];

    console.log(`[Irys] Uploading manifest (${Object.keys(paths).length} paths)...`);
    const manifestReceipt = await irys.upload(JSON.stringify(manifest), {
      tags: manifestTags,
    });

    const manifestId = manifestReceipt.id;
    const manifestUrl = `https://gateway.irys.xyz/${manifestId}`;

    console.log(
      `[Irys] ✅ Deployment complete!\n  Manifest ID: ${manifestId}\n  URL: ${manifestUrl}`
    );

    return {
      success: true,
      manifestId,
      manifestUrl,
      fileCount: allFiles.length,
      totalBytes,
      fileIndex,
    };
  } catch (error: any) {
    console.error("[Irys] Upload failed:", error);
    return {
      success: false,
      error: error?.message ?? String(error),
    };
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// HELPERS
// ─────────────────────────────────────────────────────────────────────────────

/** Upload a single file with up to 3 retries on network errors */
async function uploadFileWithRetry(
  irys: Irys,
  filePath: string,
  tags: Array<{ name: string; value: string }>,
  maxRetries = 3
): Promise<string> {
  let lastError: Error | null = null;

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const receipt = await irys.uploadFile(filePath, { tags });
      return receipt.id;
    } catch (err: any) {
      lastError = err;
      console.warn(
        `[Irys] Upload attempt ${attempt}/${maxRetries} failed for ${path.basename(filePath)}: ${err.message}`
      );
      if (attempt < maxRetries) {
        // Exponential backoff: 1s, 2s, 4s
        await sleep(1000 * 2 ** (attempt - 1));
      }
    }
  }

  throw new Error(
    `Failed to upload ${filePath} after ${maxRetries} attempts: ${lastError?.message}`
  );
}

/** Ensure the Irys node has enough balance, topping it up if needed */
async function ensureFunded(irys: Irys, requiredBytes: number): Promise<void> {
  try {
    const balance = await irys.getLoadedBalance();
    const price = await irys.getPrice(requiredBytes);

    console.log(
      `[Irys] Balance: ${irys.utils.fromAtomic(balance)} ${irys.token} | Required: ${irys.utils.fromAtomic(price)} ${irys.token}`
    );

    if (balance.lt(price)) {
      const topUp = price.minus(balance).multipliedBy(1.1); // 10% buffer
      console.log(`[Irys] Funding ${irys.utils.fromAtomic(topUp)} ${irys.token}...`);
      await irys.fund(topUp);
      console.log("[Irys] Funded successfully");
    } else {
      console.log("[Irys] Sufficient balance, no funding needed");
    }
  } catch (err) {
    // On devnet, balance checks may fail — proceed anyway
    console.warn("[Irys] Could not verify balance (devnet mode?):", err);
  }
}

/** Recursively collect all files in a directory */
function getAllFiles(dir: string): string[] {
  const results: string[] = [];

  function recurse(currentDir: string) {
    const entries = fs.readdirSync(currentDir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        recurse(fullPath);
      } else if (entry.isFile()) {
        results.push(fullPath);
      }
    }
  }

  recurse(dir);
  return results;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ─────────────────────────────────────────────────────────────────────────────
// VERIFY DEPLOYMENT (useful for frontend status checks)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Checks if a given Irys transaction ID has been confirmed on Arweave.
 * Returns true if the transaction is fully seeded (status 200).
 */
export async function verifyIrysDeployment(manifestId: string): Promise<boolean> {
  try {
    const url = `https://gateway.irys.xyz/${manifestId}`;
    const res = await fetch(url, { method: "HEAD" });
    return res.ok;
  } catch {
    return false;
  }
}
