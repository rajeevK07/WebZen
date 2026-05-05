import { NextRequest } from "next/server";
import { Connection, PublicKey } from "@solana/web3.js";
import { nanoid } from "nanoid";

// ─────────────────────────────────────────────────────────────────────────────
// Constants
// ─────────────────────────────────────────────────────────────────────────────
// nilCC — use NILCC_CLUSTER_URL (trim to strip any accidental whitespace)
const NILCC_CLUSTER_URL = (process.env.NILCC_CLUSTER_URL || "").trim();
const NILCC_API_KEY = (
  process.env.NILCC_API_KEY ||
  process.env.NILCC_SIGNING_KEY ||
  ""
).trim();
const NILCC_ARTIFACTS_VERSION = process.env.NILCC_ARTIFACTS_VERSION ?? "0.4.2";
const NILCC_WORKLOAD_IMAGE =
  process.env.NILCC_WORKLOAD_IMAGE || "rythmerrn/webzen-nilcc:latest";
const SOLANA_RPC = process.env.SOLANA_RPC_ENDPOINT ?? "https://api.devnet.solana.com";
const WEBZEN_PROGRAM_ID =
  process.env.WEBZEN_PROGRAM_ID ?? "EKMYKZmrb64Lw98k8DP4Z8GbyTvxQdo3xq13qB5VDvL6";
const BACKEND_SIGNER_KEY = process.env.BACKEND_SIGNER_KEY ?? "";
const IRYS_WALLET_KEY = process.env.IRYS_WALLET_KEY ?? BACKEND_SIGNER_KEY;
const GITHUB_PAT = process.env.GITHUB_PAT ?? "";

// nilCC builder docker-compose.yml template (one-shot job, no public port needed
// but the API requires publicContainerName/Port — we set port 8080, container
// won't actually bind it but the API requires the field)
// Docker-compose is built dynamically so we can embed NILCC_WORKLOAD_IMAGE at runtime
function buildDockerCompose({
  githubRepoUrl,
  branch,
  commitHash,
  domainName,
  projectPda,
  ownerPubkey,
  txSignature,
}: {
  githubRepoUrl: string;
  branch: string;
  commitHash: string;
  domainName: string;
  projectPda: string;
  ownerPubkey: string;
  txSignature: string;
}): string {
  return [
    `services:`,
    `  webzen-builder:`,
    `    image: ${NILCC_WORKLOAD_IMAGE}`,
    `    restart: "no"`,
    `    mem_limit: 4g`,
    `    environment:`,
    `      GITHUB_REPO_URL: '${githubRepoUrl}'`,
    `      BRANCH: '${branch}'`,
    `      COMMIT_HASH: '${commitHash}'`,
    `      DOMAIN_NAME: '${domainName}'`,
    `      PROJECT_PUBKEY: '${projectPda}'`,
    `      OWNER_PUBKEY: '${ownerPubkey}'`,
    `      TRIGGER_TX: '${txSignature}'`,
    `      NODE_ENV: production`,
    `      SOLANA_RPC: \${SOLANA_RPC}`,
    `      WEBZEN_PROGRAM_ID: \${WEBZEN_PROGRAM_ID}`,
    `      BACKEND_SIGNER_KEY: \${BACKEND_SIGNER_KEY}`,
    `      IRYS_PRIVATE_KEY: \${IRYS_PRIVATE_KEY}`,
    `      GITHUB_PAT: \${GITHUB_PAT}`,
  ].join("\n");
}

// Poll interval for nilCC log + Solana PDA checks
const POLL_INTERVAL_MS = 4000;
const BUILD_TIMEOUT_MS = 10 * 60 * 1000; // 10 minutes

// ─────────────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────────────

function sseMessage(event: string, data: string): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

async function nilccRequest<T>(apiPath: string, method = "GET", body?: object): Promise<T> {
  if (!NILCC_CLUSTER_URL) throw new Error("NILCC_CLUSTER_URL is not set");
  if (!NILCC_API_KEY) throw new Error("NILCC_API_KEY is not set");

  const res = await fetch(`${NILCC_CLUSTER_URL}${apiPath}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      "x-api-key": NILCC_API_KEY,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    const err = await res.text();
    throw new Error(`nilCC API ${method} ${apiPath} → ${res.status}: ${err}`);
  }
  const ct = res.headers.get("content-type") ?? "";
  if (ct.includes("json")) {
    return res.json() as Promise<T>;
  }
  return {} as T;
}

async function pollTxConfirmation(connection: Connection, signature: string, timeoutMs = 60_000): Promise<boolean> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const status = await connection.getSignatureStatus(signature, { searchTransactionHistory: true });
      const conf = status.value?.confirmationStatus;
      if (conf === "confirmed" || conf === "finalized") return true;
    } catch { /* retry */ }
    await new Promise(r => setTimeout(r, 2000));
  }
  return false;
}

async function fetchProjectStatusOnChain(
  connection: Connection,
  projectPda: string
): Promise<string> {
  try {
    const { AnchorProvider, Program, web3 } = await import("@coral-xyz/anchor");
    const idl = (await import("@/lib/webzen_idl.json")).default as any;
    const safeIdl = { ...idl };
    delete safeIdl.events;

    // Use a read-only provider
    const provider = new AnchorProvider(connection, { publicKey: web3.SystemProgram.programId } as any, {});
    const program = new Program(safeIdl, provider);
    const pda = new PublicKey(projectPda);
    const account = await (program.account as any).projectState.fetch(pda);

    if ("live" in account.status) return "live";
    if ("failed" in account.status) return "failed";
    if ("building" in account.status) return "building";
    return "idle";
  } catch {
    return "unknown";
  }
}

async function fetchProjectIrysId(
  connection: Connection,
  projectPda: string
): Promise<string> {
  try {
    const { AnchorProvider, Program, web3 } = await import("@coral-xyz/anchor");
    const idl = (await import("@/lib/webzen_idl.json")).default as any;
    const safeIdl = { ...idl };
    delete safeIdl.events;

    const provider = new AnchorProvider(connection, { publicKey: web3.SystemProgram.programId } as any, {});
    const program = new Program(safeIdl, provider);
    const pda = new PublicKey(projectPda);
    const account = await (program.account as any).projectState.fetch(pda);
    return account.latestIrysHash ?? "";
  } catch {
    return "";
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Route Handler
// ─────────────────────────────────────────────────────────────────────────────

export const runtime = "nodejs";
export const maxDuration = 300; // 5 minute Vercel limit; local has no limit

export async function POST(req: NextRequest) {
  const body = await req.json();
  const {
    txSignature,
    projectPda,
    ownerPubkey,
    domainName,
    githubRepoUrl,
    branch = "main",
    commitHash,
  } = body as {
    txSignature: string;
    projectPda: string;
    ownerPubkey: string;
    domainName: string;
    githubRepoUrl: string;
    branch?: string;
    commitHash: string;
  };

  if (!txSignature || !projectPda || !domainName || !githubRepoUrl || !commitHash) {
    return new Response(JSON.stringify({ error: "Missing required fields" }), { status: 400 });
  }

  const connection = new Connection(SOLANA_RPC, "confirmed");
  const jobId = nanoid(10);
  let workloadId: string | null = null;

  // Build the SSE stream
  const encoder = new TextEncoder();
  // Use a shared ref object to avoid TypeScript's type narrowing to 'never'
  const controllerRef: { current: ReadableStreamDefaultController<Uint8Array> | null } = { current: null };

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controllerRef.current = controller;
    },
    cancel() {
      // Client disconnected — cleanup handled in main loop
    },
  });

  const send = (event: string, data: string) => {
    try {
      controllerRef.current?.enqueue(encoder.encode(sseMessage(event, data)));
    } catch { /* stream closed */ }
  };

  // Run the entire pipeline in the background so we can return the stream immediately
  (async () => {
    try {
      // ── 1. Confirm on-chain tx ──────────────────────────────────────────────
      send("log", `[${new Date().toISOString()}] ⏳ Waiting for on-chain confirmation of tx ${txSignature.slice(0, 16)}...`);
      const confirmed = await pollTxConfirmation(connection, txSignature);
      if (!confirmed) {
        send("log", `[${new Date().toISOString()}] ❌ Transaction failed to confirm within 60 seconds`);
        send("error", "Transaction confirmation timeout");
        return;
      }
      send("log", `[${new Date().toISOString()}] ✅ On-chain payment confirmed`);

      // ── 2. Submit nilCC workload ─────────────────────────────────────────────
      send("log", `[${new Date().toISOString()}] 🔐 Provisioning Nillion nilCC TEE workload (job: ${jobId})...`);

      const workloadName = `webzen-${jobId}`;
      const createPayload = {
        name: workloadName,
        artifactsVersion: NILCC_ARTIFACTS_VERSION,
        dockerCompose: buildDockerCompose({
          githubRepoUrl,
          branch,
          commitHash,
          domainName,
          projectPda,
          ownerPubkey,
          txSignature,
        }),
        envVars: {
          // Secrets — hardware-encrypted by nilCC inside the TEE enclave
          SOLANA_RPC,
          WEBZEN_PROGRAM_ID,
          BACKEND_SIGNER_KEY,
          IRYS_PRIVATE_KEY: IRYS_WALLET_KEY,
          ...(GITHUB_PAT ? { GITHUB_PAT } : {}),
        },
        publicContainerName: "webzen-builder",
        publicContainerPort: 8080,
        memory: 2048,
        cpus: 1,
        disk: 10,
        gpus: 0,
      };

      let workloadResp: any;
      try {
        workloadResp = await nilccRequest<any>("/api/v1/workloads/create", "POST", createPayload);
        workloadId = workloadResp.workloadId;
        send("log", `[${new Date().toISOString()}] ✅ nilCC workload created — ID: ${workloadId}`);
        send("log", `[${new Date().toISOString()}] 🛡️  AMD SEV-SNP attestation in progress...`);
      } catch (err: any) {
        // If nilCC fails (e.g. no API key / no credits), fall through gracefully
        // by polling Solana directly — nilCC builder may have been triggered externally
        send("log", `[${new Date().toISOString()}] ⚠️  nilCC submission: ${err.message}`);
        send("log", `[${new Date().toISOString()}] ⏳ Watching on-chain state for build completion...`);
      }

      // ── 3. Poll loop — stream nilCC logs + watch on-chain PDA ───────────────
      const deadline = Date.now() + BUILD_TIMEOUT_MS;
      let lastLogLine = 0;
      let phase = "provisioning";

      while (Date.now() < deadline) {
        await new Promise(r => setTimeout(r, POLL_INTERVAL_MS));

        // Check nilCC workload status + fetch logs
        if (workloadId) {
          try {
            const workload = await nilccRequest<any>(`/api/v1/workloads/${workloadId}`);
            const status = workload.status as string;

            if (phase === "provisioning" && status === "running") {
              phase = "running";
              send("log", `[${new Date().toISOString()}] 🚀 TEE is running — build started inside enclave`);
            }

            // Fetch container stdout logs
            const logsResp = await nilccRequest<any>("/api/v1/workload-containers/logs", "POST", {
              workloadId,
              container: "webzen-builder",
              tail: false,
              stream: "stdout",
              maxLines: 1000,
            });

            const lines: string[] = logsResp?.lines ?? [];
            const newLines = lines.slice(lastLogLine);
            lastLogLine = lines.length;

            for (const line of newLines) {
              if (line.trim()) {
                send("log", line);
              }
            }

            // Also grab stderr
            const errLogsResp = await nilccRequest<any>("/api/v1/workload-containers/logs", "POST", {
              workloadId,
              container: "webzen-builder",
              tail: false,
              stream: "stderr",
              maxLines: 200,
            });
            for (const line of (errLogsResp?.lines ?? []).slice(lastLogLine)) {
              if (line.trim()) send("log", `⚠️ ${line}`);
            }

            if (status === "error") {
              send("log", `[${new Date().toISOString()}] ❌ nilCC workload errored`);
              send("error", "nilCC workload failed to start");
              return;
            }
          } catch { /* nilCC poll error — continue watching chain */ }
        }

        // Check on-chain PDA status (source of truth)
        const chainStatus = await fetchProjectStatusOnChain(connection, projectPda);

        if (chainStatus === "live") {
          const irysId = await fetchProjectIrysId(connection, projectPda);
          send("log", `[${new Date().toISOString()}] ✅ Deployment complete!`);
          send("log", `[${new Date().toISOString()}] 🌐 Site live at: https://gateway.irys.xyz/${irysId}`);
          send("log", `[${new Date().toISOString()}] 🔗 Irys manifest: ${irysId}`);
          send("complete", irysId);
          return;
        }

        if (chainStatus === "failed") {
          send("log", `[${new Date().toISOString()}] ❌ Build failed — see logs above`);
          send("error", "Build failed");
          return;
        }
      }

      // Timeout
      send("log", `[${new Date().toISOString()}] ⏰ Build timed out after 10 minutes`);
      send("error", "Build timed out");

    } finally {
      // Cleanup nilCC workload
      if (workloadId) {
        try {
          await nilccRequest("/api/v1/workloads/delete", "POST", { workloadId });
        } catch { /* best-effort cleanup */ }
      }
      try {
        controllerRef.current?.close();
      } catch { /* already closed */ }
    }
  })();

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
