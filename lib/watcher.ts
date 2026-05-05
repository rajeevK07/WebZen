/**
 * Webzen — On-Chain Event Watcher
 *
 * This is the "glue" between the Solana Anchor program and the Nillion nilCC
 * confidential builder. It subscribes to Solana program logs via WebSocket,
 * detects `DeploymentTriggered` events, and dispatches build jobs to nilCC.
 *
 * Running environment: Node.js server (NOT a browser / Next.js API route).
 * In production this runs as a systemd service or a long-lived container.
 *
 * Flow:
 *   1. Listen for DeploymentTriggered event (emitted by pay_for_deployment)
 *   2. Extract: project PDA, owner, domain, github_repo_url, branch, commit, nonce
 *   3. POST to nilCC REST API to spin up a confidential build container
 *   4. nilCC runs the Dockerfile (clone → inject env → build → upload to Irys)
 *   5. nilCC callback calls our /api/deploy/callback endpoint (or direct RPC)
 *   6. We sign and submit `update_deployment_hash` to the Anchor program
 */

import {
  Connection,
  Keypair,
  PublicKey,
  SystemProgram,
} from "@solana/web3.js";
import { Program, AnchorProvider, Wallet, BN, EventParser } from "@coral-xyz/anchor";
import * as bs58 from "bs58";
import axios from "axios";

// ─────────────────────────────────────────────────────────────────────────────
// CONFIG
// ─────────────────────────────────────────────────────────────────────────────

const WEBZEN_PROGRAM_ID = new PublicKey(
  process.env.WEBZEN_PROGRAM_ID ?? "WeBzEnPRoGrAmIDpLaChOLdErReP1aCeMe11111111"
);

const RPC_ENDPOINT =
  process.env.SOLANA_RPC_ENDPOINT ?? "https://api.mainnet-beta.solana.com";

const NILCC_API_URL =
  process.env.NILCC_API_URL ?? "https://api.nilcc.nillion.com/v1";

const NILCC_API_KEY = process.env.NILCC_API_KEY ?? "";

const BACKEND_SIGNER_SECRET = process.env.BACKEND_SIGNER_KEY ?? "";

const SNS_PROGRAM_ID = new PublicKey(
  "namesLPneVptA9Z5rqUDD9tMTWEJwofgaYwp8cawRkX"
);

// ─────────────────────────────────────────────────────────────────────────────
// TYPES
// ─────────────────────────────────────────────────────────────────────────────

interface DeploymentTriggeredEvent {
  project: PublicKey;
  owner: PublicKey;
  domainName: string;
  githubRepoUrl: string;
  branch: string;
  commitHash: string;
  deploymentNonce: BN;
  timestamp: BN;
}

interface NilCCWorkloadResponse {
  workloadId: string;
  status: "queued" | "running" | "completed" | "failed";
  attestationUrl?: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// WATCHER
// ─────────────────────────────────────────────────────────────────────────────

export class WebzenWatcher {
  private connection: Connection;
  private backendKeypair: Keypair;
  private programId: PublicKey;
  private logSubscriptionId: number | null = null;
  private activeBuilds: Map<string, string> = new Map(); // nonce -> workloadId

  constructor() {
    if (!BACKEND_SIGNER_SECRET) {
      throw new Error("BACKEND_SIGNER_KEY env variable is required");
    }

    this.connection = new Connection(RPC_ENDPOINT, {
      commitment: "confirmed",
      wsEndpoint: RPC_ENDPOINT.replace("https://", "wss://").replace("http://", "ws://"),
    });

    this.backendKeypair = Keypair.fromSecretKey(
      bs58.decode(BACKEND_SIGNER_SECRET)
    );
    this.programId = WEBZEN_PROGRAM_ID;

    console.log(`[Watcher] Backend signer: ${this.backendKeypair.publicKey.toBase58()}`);
    console.log(`[Watcher] Monitoring program: ${this.programId.toBase58()}`);
  }

  // ── Start watching ──────────────────────────────────────────────────────────

  async start(): Promise<void> {
    console.log("[Watcher] Starting event subscription...");

    this.logSubscriptionId = this.connection.onLogs(
      this.programId,
      async (logInfo) => {
        try {
          await this.handleProgramLog(logInfo.logs, logInfo.signature);
        } catch (err) {
          console.error("[Watcher] Error handling log:", err);
        }
      },
      "confirmed"
    );

    console.log(
      `[Watcher] ✅ Subscribed to program logs (id: ${this.logSubscriptionId})`
    );
  }

  async stop(): Promise<void> {
    if (this.logSubscriptionId !== null) {
      await this.connection.removeOnLogsListener(this.logSubscriptionId);
      this.logSubscriptionId = null;
      console.log("[Watcher] Stopped");
    }
  }

  // ── Parse logs for events ───────────────────────────────────────────────────

  private async handleProgramLog(logs: string[], signature: string): Promise<void> {
    // Anchor emits events as base64-encoded borsh in "Program data:" log lines
    const eventLogs = logs.filter((l) => l.startsWith("Program data:"));

    for (const logLine of eventLogs) {
      const base64Data = logLine.replace("Program data: ", "").trim();

      try {
        const decoded = Buffer.from(base64Data, "base64");

        // Anchor event discriminator is sha256("event:<EventName>")[0..8]
        // DeploymentTriggered discriminator (compute with: sha256("event:DeploymentTriggered")[0..8])
        const DEPLOYMENT_TRIGGERED_DISC = Buffer.from([
          0x1f, 0x3a, 0x55, 0xc8, 0x9d, 0x2e, 0x47, 0xb1,
        ]);

        if (decoded.slice(0, 8).equals(DEPLOYMENT_TRIGGERED_DISC)) {
          const event = this.decodeDeploymentTriggeredEvent(decoded.slice(8));
          console.log(
            `[Watcher] 🚀 DeploymentTriggered! domain=${event.domainName}, nonce=${event.deploymentNonce}, tx=${signature}`
          );
          await this.dispatchToBuildQueue(event, signature);
        }
      } catch {
        // Not a matching event — skip
      }
    }
  }

  /** Borsh-decode the DeploymentTriggered event payload (after the discriminator) */
  private decodeDeploymentTriggeredEvent(data: Buffer): DeploymentTriggeredEvent {
    let offset = 0;

    const readPubkey = (): PublicKey => {
      const pk = new PublicKey(data.slice(offset, offset + 32));
      offset += 32;
      return pk;
    };

    const readString = (): string => {
      const len = data.readUInt32LE(offset);
      offset += 4;
      const str = data.slice(offset, offset + len).toString("utf8");
      offset += len;
      return str;
    };

    const readU64 = (): BN => {
      const val = new BN(data.slice(offset, offset + 8), "le");
      offset += 8;
      return val;
    };

    return {
      project: readPubkey(),
      owner: readPubkey(),
      domainName: readString(),
      githubRepoUrl: readString(),
      branch: readString(),
      commitHash: readString(),
      deploymentNonce: readU64(),
      timestamp: readU64(),
    };
  }

  // ── Dispatch to nilCC ───────────────────────────────────────────────────────

  /**
   * Dispatches a confidential build job to the Nillion nilCC REST API.
   *
   * The nilCC workload runs our custom Dockerfile which:
   *   1. Clones the GitHub repo at the given commit
   *   2. Injects encrypted env secrets (passed via nilCC sealed env vars)
   *   3. Runs `npm run build`
   *   4. Uploads the `out/` folder to Irys
   *   5. POSTs the result back to our callback endpoint
   */
  private async dispatchToBuildQueue(
    event: DeploymentTriggeredEvent,
    txSignature: string
  ): Promise<void> {
    const nonce = event.deploymentNonce.toString();

    if (this.activeBuilds.has(nonce)) {
      console.warn(`[Watcher] Build already dispatched for nonce ${nonce}, skipping`);
      return;
    }

    try {
      // The Docker Compose spec is stored in our nilCC account / passed inline
      // nilCC will pull the image from our registry and run it in a TEE
      const workloadPayload = {
        name: `webzen-build-${nonce}`,
        docker_compose: getDockerComposeSpec(event, txSignature),
        // Sealed environment variables — nilCC encrypts these so even the
        // infrastructure provider cannot read them
        sealed_env: {
          GITHUB_PAT: process.env.GITHUB_PAT ?? "",
          IRYS_PRIVATE_KEY: process.env.IRYS_WALLET_KEY ?? "",
          BACKEND_SIGNER_KEY: BACKEND_SIGNER_SECRET,
          SOLANA_RPC: RPC_ENDPOINT,
          WEBZEN_PROGRAM_ID: WEBZEN_PROGRAM_ID.toBase58(),
          SNS_NAME_RECORD: await getSnsNameRecordAddress(event.domainName),
        },
      };

      const response = await axios.post<NilCCWorkloadResponse>(
        `${NILCC_API_URL}/workloads`,
        workloadPayload,
        {
          headers: {
            Authorization: `Bearer ${NILCC_API_KEY}`,
            "Content-Type": "application/json",
          },
          timeout: 30_000,
        }
      );

      const workloadId = response.data.workloadId;
      this.activeBuilds.set(nonce, workloadId);

      console.log(
        `[Watcher] ✅ nilCC workload dispatched: id=${workloadId}, domain=${event.domainName}`
      );

      // Start polling for completion (with timeout)
      this.pollWorkloadStatus(workloadId, event, nonce).catch(console.error);
    } catch (err: any) {
      console.error(`[Watcher] Failed to dispatch to nilCC:`, err?.message ?? err);
      // We don't call mark_deployment_failed here — let the timeout on
      // the frontend handle it, or implement a separate watchdog timer.
    }
  }

  // ── Poll nilCC workload status ──────────────────────────────────────────────

  private async pollWorkloadStatus(
    workloadId: string,
    event: DeploymentTriggeredEvent,
    nonce: string,
    maxWaitMs = 10 * 60 * 1000  // 10 minutes
  ): Promise<void> {
    const startTime = Date.now();
    const pollInterval = 15_000; // 15 seconds

    while (Date.now() - startTime < maxWaitMs) {
      await sleep(pollInterval);

      try {
        const { data } = await axios.get<{
          status: string;
          outputs?: { irys_manifest_id?: string; error?: string };
          attestation_url?: string;
        }>(`${NILCC_API_URL}/workloads/${workloadId}`, {
          headers: { Authorization: `Bearer ${NILCC_API_KEY}` },
        });

        console.log(`[Watcher] Workload ${workloadId}: status=${data.status}`);

        if (data.status === "completed" && data.outputs?.irys_manifest_id) {
          const irysId = data.outputs.irys_manifest_id;
          const buildDuration = Math.round((Date.now() - startTime) / 1000);

          console.log(
            `[Watcher] 🎉 Build complete! irys=${irysId}, attestation=${data.attestation_url}`
          );

          await this.submitDeploymentHash(event, irysId, buildDuration);
          this.activeBuilds.delete(nonce);
          return;
        }

        if (data.status === "failed") {
          const errMsg = data.outputs?.error ?? "Unknown build error";
          console.error(`[Watcher] Build failed: ${errMsg}`);
          await this.submitBuildFailure(event, errMsg);
          this.activeBuilds.delete(nonce);
          return;
        }
      } catch (err: any) {
        console.warn(`[Watcher] Poll error for ${workloadId}:`, err?.message);
      }
    }

    // Timeout
    console.error(`[Watcher] Build timed out for workload ${workloadId}`);
    await this.submitBuildFailure(event, "Build timed out after 10 minutes");
    this.activeBuilds.delete(nonce);
  }

  // ── Submit update_deployment_hash ───────────────────────────────────────────

  private async submitDeploymentHash(
    event: DeploymentTriggeredEvent,
    irysManifestId: string,
    buildDurationSecs: number
  ): Promise<void> {
    try {
      // Derive the project PDA
      const domainHash = await hashDomain(event.domainName);
      const [projectPda] = PublicKey.findProgramAddressSync(
        [Buffer.from("project"), event.owner.toBuffer(), domainHash],
        this.programId
      );

      // Derive the platform config PDA
      const [platformConfigPda] = PublicKey.findProgramAddressSync(
        [Buffer.from("platform_config")],
        this.programId
      );

      // Build the instruction data (update_deployment_hash)
      // Anchor discriminator for update_deployment_hash:
      // sha256("global:update_deployment_hash")[0..8]
      const disc = Buffer.from([0x7a, 0x5e, 0xc2, 0x3f, 0x11, 0x0f, 0x1a, 0xb6]);

      const irysBytes = Buffer.from(irysManifestId, "utf8");
      const commitBytes = Buffer.from(event.commitHash, "utf8");
      const durationBytes = Buffer.alloc(8);
      durationBytes.writeBigUInt64LE(BigInt(buildDurationSecs));

      const ixData = Buffer.concat([
        disc,
        encodeString(irysManifestId),
        encodeString(event.commitHash),
        durationBytes,
      ]);

      console.log(
        `[Watcher] Submitting update_deployment_hash: project=${projectPda.toBase58()}, irys=${irysManifestId}`
      );

      // Submit the transaction
      const { Transaction } = await import("@solana/web3.js");
      const { TransactionInstruction } = await import("@solana/web3.js");

      const ix = new TransactionInstruction({
        programId: this.programId,
        keys: [
          { pubkey: projectPda, isSigner: false, isWritable: true },
          { pubkey: platformConfigPda, isSigner: false, isWritable: false },
          { pubkey: this.backendKeypair.publicKey, isSigner: true, isWritable: false },
          // SNS name record — derive from domain and ARWEAVE_RECORD key
          {
            pubkey: new PublicKey(await getSnsNameRecordAddress(event.domainName)),
            isSigner: false,
            isWritable: true,
          },
          { pubkey: SNS_PROGRAM_ID, isSigner: false, isWritable: false },
          { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
        ],
        data: ixData,
      });

      const tx = new Transaction().add(ix);
      const sig = await this.connection.sendTransaction(tx, [this.backendKeypair], {
        skipPreflight: false,
        preflightCommitment: "confirmed",
      });

      await this.connection.confirmTransaction(sig, "confirmed");

      console.log(`[Watcher] ✅ update_deployment_hash confirmed: ${sig}`);
    } catch (err: any) {
      console.error("[Watcher] Failed to submit deployment hash:", err?.message ?? err);
      throw err;
    }
  }

  private async submitBuildFailure(
    event: DeploymentTriggeredEvent,
    errorMessage: string
  ): Promise<void> {
    // Similar to submitDeploymentHash but calls mark_deployment_failed
    // Simplified here — full implementation mirrors submitDeploymentHash
    console.error(
      `[Watcher] Marking build as failed for domain=${event.domainName}: ${errorMessage}`
    );
    // TODO: submit mark_deployment_failed instruction
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// DOCKER COMPOSE SPEC
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Generates the Docker Compose YAML spec that nilCC will run as a confidential
 * workload inside the TEE. This spec uses our custom Webzen builder image.
 */
function getDockerComposeSpec(
  event: DeploymentTriggeredEvent,
  txSignature: string
): string {
  return `
version: '3.8'
services:
  webzen-builder:
    image: ghcr.io/yourorg/webzen-builder:latest
    environment:
      - GITHUB_REPO_URL=${event.githubRepoUrl}
      - BRANCH=${event.branch}
      - COMMIT_HASH=${event.commitHash}
      - DOMAIN_NAME=${event.domainName}
      - PROJECT_PUBKEY=${event.project.toBase58()}
      - OWNER_PUBKEY=${event.owner.toBase58()}
      - TRIGGER_TX=${txSignature}
      - DEPLOYMENT_NONCE=${event.deploymentNonce.toString()}
      # Secrets injected by nilCC sealed env (not visible in this spec):
      # GITHUB_PAT, IRYS_PRIVATE_KEY, BACKEND_SIGNER_KEY, SOLANA_RPC, WEBZEN_PROGRAM_ID
    restart: "no"
    mem_limit: 4g
    cpus: "2.0"
`.trim();
}

// ─────────────────────────────────────────────────────────────────────────────
// UTILITIES
// ─────────────────────────────────────────────────────────────────────────────

async function hashDomain(domain: string): Promise<Buffer> {
  const { createHash } = await import("crypto");
  return Buffer.from(createHash("sha256").update(domain).digest());
}

async function getSnsNameRecordAddress(domainName: string): Promise<string> {
  // In production: derive the SNS ARWEAVE_RECORD PDA using the SNS SDK
  // sns.resolve(domainName) → get registry → derive sub-record for "arweave" key
  // For now returns a placeholder address
  // import { getRecordV2Key } from "@bonfida/spl-name-service";
  // const key = await getRecordV2Key(domainName, "ARWEAVE");
  // return key.toBase58();
  return "11111111111111111111111111111111"; // PLACEHOLDER — replace with SNS SDK call
}

function encodeString(s: string): Buffer {
  const strBytes = Buffer.from(s, "utf8");
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32LE(strBytes.length);
  return Buffer.concat([lenBuf, strBytes]);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ─────────────────────────────────────────────────────────────────────────────
// ENTRY POINT
// ─────────────────────────────────────────────────────────────────────────────

async function main() {
  const watcher = new WebzenWatcher();

  process.on("SIGINT", async () => {
    console.log("\n[Watcher] Shutting down...");
    await watcher.stop();
    process.exit(0);
  });

  await watcher.start();
  console.log("[Watcher] 👁  Watching for Webzen deployment events...");

  // Keep alive
  await new Promise(() => {});
}

main().catch((err) => {
  console.error("[Watcher] Fatal error:", err);
  process.exit(1);
});
