import { NextRequest } from "next/server";
import { nanoid } from "nanoid";

// ─────────────────────────────────────────────────────────────────────────────
// nilCC Test Route — No Solana payment required
// Submits a raw workload to nilCC and streams back logs via SSE.
// USE FOR TESTING ONLY — not part of the production payment flow.
// ─────────────────────────────────────────────────────────────────────────────

export const runtime = "nodejs";
export const maxDuration = 300;

const NILCC_CLUSTER_URL = (process.env.NILCC_CLUSTER_URL || "").trim();
const NILCC_API_KEY = (
  process.env.NILCC_API_KEY ||
  process.env.NILCC_SIGNING_KEY ||
  ""
).trim();
const NILCC_WORKLOAD_IMAGE =
  process.env.NILCC_WORKLOAD_IMAGE || "rythmerrn/webzen-nilcc:latest";
const NILCC_ARTIFACTS_VERSION = process.env.NILCC_ARTIFACTS_VERSION ?? "0.4.2";
const GITHUB_PAT = process.env.GITHUB_PAT ?? "";

// Key resolution — fallback chain: IRYS_WALLET_KEY → BACKEND_SIGNER_KEY
// Filter out placeholder values like "<your_...>"
function resolveKey(raw: string | undefined): string {
  if (!raw || raw.startsWith("<") || raw.trim() === "") return "";
  return raw.trim();
}

// nilCC polls more often early on (container likely exits in <30s)
// We poll every 3s for the first 2 minutes, then every 8s
const EARLY_POLL_MS = 3_000;
const LATE_POLL_MS = 8_000;
const EARLY_CUTOFF = 2 * 60 * 1_000; // first 2 min use fast poll
const TIMEOUT_MS = 10 * 60 * 1_000;

function sseMsg(event: string, data: string): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

async function nilccFetch(apiPath: string, options: RequestInit = {}): Promise<Response> {
  const url = `${NILCC_CLUSTER_URL}${apiPath}`;
  const res = await fetch(url, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      "x-api-key": NILCC_API_KEY,
      ...(options.headers || {}),
    },
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`nilCC API ${options.method || "GET"} ${apiPath} → ${res.status}: ${text}`);
  }
  return res;
}

// Build a docker-compose that also starts a tiny HTTP health server
// so nilCC's Caddy proxy has something to talk to while the builder runs.
// We wrap the builder in a script that starts a background nc listener on 80.
function buildTestCompose(githubRepoUrl: string, branch: string): string {
  return [
    `services:`,
    `  webzen-builder:`,
    `    image: ${NILCC_WORKLOAD_IMAGE}`,
    `    restart: "no"`,
    `    environment:`,
    `      GITHUB_REPO_URL: '${githubRepoUrl}'`,
    `      BRANCH: '${branch}'`,
    `      COMMIT_HASH: 'HEAD'`,
    `      DOMAIN_NAME: 'test.sol'`,
    `      PROJECT_PUBKEY: 'test'`,
    `      OWNER_PUBKEY: 'test'`,
    `      TRIGGER_TX: 'test'`,
    `      NODE_ENV: production`,
    `      SOLANA_RPC: \${SOLANA_RPC}`,
    `      WEBZEN_PROGRAM_ID: \${WEBZEN_PROGRAM_ID}`,
    `      BACKEND_SIGNER_KEY: \${BACKEND_SIGNER_KEY}`,
    `      IRYS_PRIVATE_KEY: \${IRYS_PRIVATE_KEY}`,
    `      GITHUB_PAT: \${GITHUB_PAT}`,
  ].join("\n");
}

// Fetch container logs from nilCC.
// Returns array of new lines since `sinceCount`.
async function fetchLogs(
  workloadId: string,
  stream: "stdout" | "stderr",
  sinceCount: number,
  maxLines = 500
): Promise<string[]> {
  try {
    const res = await nilccFetch("/api/v1/workload-containers/logs", {
      method: "POST",
      body: JSON.stringify({
        workloadId,
        container: "webzen-builder",
        tail: false,
        stream,
        maxLines,
      }),
    });
    const data = await res.json() as any;
    const lines: string[] = data?.lines ?? data?.content?.split?.("\n") ?? [];
    return lines.slice(sinceCount).filter(Boolean);
  } catch {
    return [];
  }
}

export async function POST(req: NextRequest) {
  const body = await req.json();
  const { githubRepoUrl, branch = "main" } = body as { githubRepoUrl: string; branch?: string };

  const IRYS_KEY = resolveKey(process.env.IRYS_WALLET_KEY) || resolveKey(process.env.BACKEND_SIGNER_KEY);
  const BACKEND_KEY = resolveKey(process.env.BACKEND_SIGNER_KEY);
  const SOLANA_RPC = process.env.SOLANA_RPC_ENDPOINT || "https://api.devnet.solana.com";
  const PROGRAM_ID = process.env.WEBZEN_PROGRAM_ID || "";

  if (!githubRepoUrl?.trim()) {
    return new Response(JSON.stringify({ error: "githubRepoUrl is required" }), { status: 400 });
  }
  if (!NILCC_CLUSTER_URL || !NILCC_API_KEY) {
    return new Response(
      JSON.stringify({ error: "NILCC_CLUSTER_URL or NILCC_API_KEY not configured" }),
      { status: 500 }
    );
  }

  const jobId = nanoid(8);
  const controllerRef: { current: ReadableStreamDefaultController<Uint8Array> | null } = { current: null };
  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    start(controller) { controllerRef.current = controller; },
    cancel() { },
  });

  const send = (event: string, data: string) => {
    try { controllerRef.current?.enqueue(encoder.encode(sseMsg(event, data))); }
    catch { /* stream closed */ }
  };

  (async () => {
    let workloadId: string | null = null;
    try {
      // ── Pre-flight checks ─────────────────────────────────────────────────
      send("log", `[TEST] 🧪 nilCC Test Build — job: ${jobId}`);
      send("log", `[TEST] 🐙 Repo    : ${githubRepoUrl}`);
      send("log", `[TEST] 🌿 Branch  : ${branch}`);
      send("log", `[TEST] 🖼️  Image   : ${NILCC_WORKLOAD_IMAGE}`);
      send("log", `[TEST] 🔗 Cluster : ${NILCC_CLUSTER_URL}`);
      send("log", `[TEST] 🔑 IrysKey : ${IRYS_KEY ? IRYS_KEY.slice(0, 8) + "…" : "❌ NOT SET"}`);
      send("log", `[TEST] 🔑 BackKey : ${BACKEND_KEY ? BACKEND_KEY.slice(0, 8) + "…" : "❌ NOT SET"}`);
      send("log", `[TEST] ─────────────────────────────────────`);

      if (!IRYS_KEY) {
        send("log", `[TEST] ⚠️  WARNING: IRYS_WALLET_KEY and BACKEND_SIGNER_KEY are both unset/placeholder.`);
        send("log", `[TEST] ⚠️  The builder will fail its env-var check inside the TEE.`);
        send("log", `[TEST] ⚠️  Set IRYS_WALLET_KEY (or BACKEND_SIGNER_KEY) in your .env and restart the server.`);
        send("log", `[TEST] ─────────────────────────────────────`);
        send("log", `[TEST] ▶️  Submitting anyway so you can see the nilCC lifecycle...`);
      }

      // ── 1. Create workload ─────────────────────────────────────────────────
      send("log", `[TEST] 📤 Submitting workload to nilCC...`);
      const payload = {
        name: `webzen-test-${jobId}`,
        dockerCompose: buildTestCompose(githubRepoUrl, branch),
        envVars: {
          // Inject real keys — fall back to empty if still unset (will fail inside TEE with a clear error)
          SOLANA_RPC,
          WEBZEN_PROGRAM_ID: PROGRAM_ID,
          BACKEND_SIGNER_KEY: BACKEND_KEY,
          IRYS_PRIVATE_KEY: IRYS_KEY,
          ...(GITHUB_PAT ? { GITHUB_PAT } : {}),
        },
        artifactsVersion: NILCC_ARTIFACTS_VERSION,
        publicContainerName: "webzen-builder",
        publicContainerPort: 80,
        memory: 8192,
        cpus: 2,
        gpus: 0,
        disk: 20,
      };

      const createRes = await nilccFetch("/api/v1/workloads/create", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      const createData = await createRes.json() as any;
      workloadId = createData.workloadId || createData.id;

      if (!workloadId) {
        throw new Error(`No workloadId in response: ${JSON.stringify(createData)}`);
      }

      send("log", `[TEST] ✅ Workload created: ${workloadId}`);
      send("workloadId", workloadId);

      // ── 2. Poll for status + stream logs eagerly ──────────────────────────
      send("log", `[TEST] ⏳ Waiting for container to start (polling every ${EARLY_POLL_MS / 1000}s)...`);

      const deadline = Date.now() + TIMEOUT_MS;
      const startTime = Date.now();
      let stdoutCount = 0;
      let stderrCount = 0;
      let lastStatus = "";
      let lastLogFlush = Date.now();
      let containerExitDetected = false;

      while (Date.now() < deadline) {
        const elapsed = Date.now() - startTime;
        const pollMs = elapsed < EARLY_CUTOFF ? EARLY_POLL_MS : LATE_POLL_MS;
        await new Promise(r => setTimeout(r, pollMs));

        // Fetch workload status
        let status = lastStatus;
        try {
          const statusRes = await nilccFetch(`/api/v1/workloads/${workloadId}`);
          const statusData = await statusRes.json() as any;
          status = statusData.status as string;

          if (status !== lastStatus) {
            send("log", `[TEST] 📊 Workload status → ${status.toUpperCase()}`);
            lastStatus = status;
          }

          if (status === "error") {
            throw new Error(`Workload state: error`);
          }
        } catch (e: any) {
          if (e.message?.includes("Workload state:")) throw e;
          send("log", `[TEST] ⚠️  Status check failed: ${e.message}`);
        }

        // Fetch stdout/stderr whenever the workload is not pending
        if (status && status !== "pending" && status !== "scheduled") {
          // stdout
          const newStdout = await fetchLogs(workloadId!, "stdout", stdoutCount, 1000);
          if (newStdout.length > 0) {
            stdoutCount += newStdout.length;
            lastLogFlush = Date.now();
            for (const line of newStdout) {
              send("log", `  ${line}`);
              // Detect clean container exit from script output
              if (line.includes("Deployment Complete") || line.includes("✅ Webzen Deployment")) {
                containerExitDetected = true;
              }
            }
          }

          // stderr
          const newStderr = await fetchLogs(workloadId!, "stderr", stderrCount, 200);
          if (newStderr.length > 0) {
            stderrCount += newStderr.length;
            lastLogFlush = Date.now();
            for (const line of newStderr) {
              send("log", `⚠️  ${line}`);
              // Script from set -euo pipefail exits with "ERROR:" to stderr
              if (line.includes("ERROR:") || line.includes("Required environment variable")) {
                send("log", `[TEST] ❌ Container exited with error (see stderr above)`);
                containerExitDetected = true;
              }
            }
          }

          // If the container produced no new logs for 60s and was running → likely done
          const silentMs = Date.now() - lastLogFlush;
          if (stdoutCount > 0 && silentMs > 60_000) {
            send("log", `[TEST] ℹ️  No new logs for ${Math.round(silentMs / 1000)}s — container likely exited`);
            containerExitDetected = true;
          }
        }

        if (status === "stopped" || containerExitDetected) {
          send("log", `[TEST] 🏁 Build job finished (status: ${status || "exited"})`);
          if (stdoutCount === 0 && stderrCount === 0) {
            send("log", `[TEST] ℹ️  No container output captured. Check nilCC dashboard for logs.`);
            send("log", `[TEST] ℹ️  Common cause: IRYS_PRIVATE_KEY / BACKEND_SIGNER_KEY not set in .env`);
          }
          send("complete", workloadId!);
          return;
        }
      }

      throw new Error(`Timed out after ${TIMEOUT_MS / 1000}s — nilCC workload never stopped`);

    } catch (err: any) {
      send("log", `[TEST] ❌ ${err.message}`);
      send("error", err.message);
    } finally {
      if (workloadId) {
        try {
          await nilccFetch("/api/v1/workloads/delete", {
            method: "POST",
            body: JSON.stringify({ workloadId }),
          });
          send("log", `[TEST] 🗑️  Workload ${workloadId} deleted (credits returned)`);
        } catch (e: any) {
          send("log", `[TEST] ⚠️  Could not delete workload: ${e.message}`);
        }
      }
      try { controllerRef.current?.close(); } catch { /* already closed */ }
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
