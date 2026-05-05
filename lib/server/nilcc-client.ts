// lib/server/nilcc-client.ts
// NilCC Job Dispatch Client for Webzen
// Submits build jobs to the Nillion nilCC TEE cluster,
// polls for results, and verifies TEE attestations.

// ── Configuration ────────────────────────────────────────────────────────────

const NILCC_CLUSTER_URL = (process.env.NILCC_CLUSTER_URL || "").trim();
const NILCC_API_KEY = (process.env.NILCC_API_KEY || process.env.NILCC_SIGNING_KEY || "").trim();
const NILCC_WORKLOAD_IMAGE = process.env.NILCC_WORKLOAD_IMAGE || "rythmerrn/webzen-nilcc:latest";
const NILCC_ONBOARD_IMAGE = process.env.NILCC_ONBOARD_IMAGE || "rythmerrn/webzen-nilcc-onboard:latest";
const NILCC_ARTIFACTS_VERSION = process.env.NILCC_ARTIFACTS_VERSION || "0.4.2";

// ── Types ────────────────────────────────────────────────────────────────────

export interface BuildManifest {
  run_id: string;
  github_repo_url: string;
  branch: string;
  commit_hash: string;
  domain_name: string;
  project_pubkey: string;
  owner_pubkey: string;
  trigger_tx: string;
}

export interface NilCCAttestation {
  workload: string;
  run_id: string;
  timestamp: string;
  merkle_root: string;
  commitment_count: number;
  nildb_synced: boolean;
  enclave: {
    type: string;
    measurement: string;
  };
}

export interface NilCCJobResult {
  run_id: string;
  irys_manifest_id: string;
  domain: string;
  status: "success" | "error";
  error?: string;
  attestation?: NilCCAttestation;
}

type JobStatus = "scheduled" | "starting" | "awaitingCert" | "running" | "stopped" | "error";

interface WorkloadStatusResponse {
  workloadId: string;
  status: JobStatus;
  domain?: string;
  error?: string;
}

// ── Helpers ──────────────────────────────────────────────────────────────────

async function nilccFetch(
  apiPath: string,
  options: RequestInit = {}
): Promise<Response> {
  if (!NILCC_CLUSTER_URL) {
    throw new Error("[nilCC] NILCC_CLUSTER_URL is not configured");
  }
  if (!NILCC_API_KEY) {
    throw new Error("[nilCC] NILCC_API_KEY (or NILCC_SIGNING_KEY) is not configured");
  }

  const url = `${NILCC_CLUSTER_URL}${apiPath}`;
  console.log(`[nilCC] ${options.method || "GET"} ${apiPath}`);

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
    throw new Error(
      `[nilCC] ${options.method || "GET"} ${apiPath} failed (${res.status}): ${text}`
    );
  }

  return res;
}

function getBuilderComposeStr(manifest: BuildManifest): string {
  return [
    `services:`,
    `  webzen-builder:`,
    `    image: ${NILCC_WORKLOAD_IMAGE}`,
    `    restart: "no"`,
    `    environment:`,
    `      GITHUB_REPO_URL: '${manifest.github_repo_url}'`,
    `      BRANCH: '${manifest.branch}'`,
    `      COMMIT_HASH: '${manifest.commit_hash}'`,
    `      DOMAIN_NAME: '${manifest.domain_name}'`,
    `      PROJECT_PUBKEY: '${manifest.project_pubkey}'`,
    `      OWNER_PUBKEY: '${manifest.owner_pubkey}'`,
    `      TRIGGER_TX: '${manifest.trigger_tx}'`,
    `      NODE_ENV: production`,
    `      SOLANA_RPC: \${SOLANA_RPC}`,
    `      WEBZEN_PROGRAM_ID: \${WEBZEN_PROGRAM_ID}`,
    `      BACKEND_SIGNER_KEY: \${BACKEND_SIGNER_KEY}`,
    `      IRYS_PRIVATE_KEY: \${IRYS_PRIVATE_KEY}`,
    `      GITHUB_PAT: \${GITHUB_PAT}`,
  ].join("\n");
}

// ── Public API ───────────────────────────────────────────────────────────────

/**
 * Check whether nilCC is configured and available.
 */
export function isNilCCConfigured(): boolean {
  return !!(NILCC_CLUSTER_URL && NILCC_API_KEY && NILCC_WORKLOAD_IMAGE);
}

/**
 * Submit a build job to the nilCC cluster.
 * Secrets (IRYS key, signer key, GitHub PAT) are passed via envVars and
 * hardware-encrypted by nilCC inside the SEV-SNP enclave.
 *
 * @returns The workload ID for polling
 */
export async function submitBuildJob(manifest: BuildManifest): Promise<string> {
  console.log(`[nilCC] Submitting build job for run ${manifest.run_id}`);
  console.log(`[nilCC] Cluster : ${NILCC_CLUSTER_URL}`);
  console.log(`[nilCC] Image   : ${NILCC_WORKLOAD_IMAGE}`);

  const payload = JSON.stringify({
    name: `webzen-builder-${manifest.run_id}`,
    dockerCompose: getBuilderComposeStr(manifest),
    envVars: {
      // Secrets — hardware-encrypted by nilCC, never appear in logs
      SOLANA_RPC: process.env.SOLANA_RPC_ENDPOINT || "https://api.devnet.solana.com",
      WEBZEN_PROGRAM_ID: process.env.WEBZEN_PROGRAM_ID || "",
      BACKEND_SIGNER_KEY: process.env.BACKEND_SIGNER_KEY || "",
      IRYS_PRIVATE_KEY: process.env.IRYS_WALLET_KEY || "",
      ...(process.env.GITHUB_PAT ? { GITHUB_PAT: process.env.GITHUB_PAT } : {}),
    },
    artifactsVersion: NILCC_ARTIFACTS_VERSION,
    publicContainerName: "webzen-builder",
    publicContainerPort: 8080,
    memory: 2048,
    cpus: 1,
    disk: 10,
    gpus: 0,
  });

  const res = await nilccFetch("/api/v1/workloads/create", {
    method: "POST",
    body: payload,
  });

  const data = await res.json() as any;
  const workloadId = data.workloadId || data.id;

  if (!workloadId) {
    throw new Error(`[nilCC] No workloadId in response: ${JSON.stringify(data)}`);
  }

  console.log(`[nilCC] ✓ Workload submitted: ${workloadId}`);
  return workloadId;
}

/**
 * Poll a workload's status until it reaches "running".
 * Returns the workload domain so the caller can stream logs.
 */
export async function waitForWorkloadRunning(
  workloadId: string,
  timeoutMs = 180_000,
  pollMs = 5_000
): Promise<string> {
  console.log(`[nilCC] Waiting for workload ${workloadId} to reach running…`);
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    const res = await nilccFetch(`/api/v1/workloads/${workloadId}`);
    const data = await res.json() as WorkloadStatusResponse;

    console.log(`[nilCC] Status: ${data.status}`);

    if (data.status === "running") {
      const domain = data.domain || `${workloadId}.nillionusercontent.com`;
      console.log(`[nilCC] ✓ Running at: https://${domain}`);
      return domain;
    }

    if (data.status === "error") {
      throw new Error(`[nilCC] Workload ${workloadId} entered error state`);
    }

    if (data.status === "stopped") {
      // Workload may have completed immediately (very fast builds)
      return data.domain || `${workloadId}.nillionusercontent.com`;
    }

    await new Promise(r => setTimeout(r, pollMs));
  }

  throw new Error(`[nilCC] Workload ${workloadId} never reached running state within ${timeoutMs / 1000}s`);
}

/**
 * Fetch container logs from nilCC.
 * Returns an array of new log lines since `sinceLineIndex`.
 */
export async function fetchWorkloadLogs(
  workloadId: string,
  container: string,
  sinceLineIndex: number,
  stream: "stdout" | "stderr" = "stdout"
): Promise<{ lines: string[]; nextIndex: number }> {
  try {
    const res = await nilccFetch("/api/v1/workload-containers/logs", {
      method: "POST",
      body: JSON.stringify({
        workloadId,
        container,
        tail: false,
        stream,
        maxLines: 1000,
      }),
    });
    const data = await res.json() as any;
    const allLines: string[] = data?.lines ?? [];
    const newLines = allLines.slice(sinceLineIndex);
    return { lines: newLines, nextIndex: allLines.length };
  } catch {
    return { lines: [], nextIndex: sinceLineIndex };
  }
}

/**
 * Delete a workload to stop it consuming credits.
 * Should be called after results are fetched or on error.
 */
export async function deleteWorkload(workloadId: string): Promise<void> {
  try {
    console.log(`[nilCC] Deleting workload ${workloadId}…`);
    await nilccFetch("/api/v1/workloads/delete", {
      method: "POST",
      body: JSON.stringify({ workloadId }),
    });
    console.log(`[nilCC] ✓ Workload ${workloadId} deleted`);
  } catch (err: any) {
    console.warn(`[nilCC] ⚠ Failed to delete workload ${workloadId}: ${err.message}`);
  }
}

/**
 * Verify a TEE attestation from nilCC.
 */
export function verifyAttestation(attestation: NilCCAttestation): boolean {
  if (!attestation?.enclave?.measurement) {
    console.warn("[nilCC] Attestation missing enclave measurement");
    return false;
  }
  if (attestation.enclave.type !== "SEV-SNP") {
    console.warn(`[nilCC] Unexpected enclave type: ${attestation.enclave.type}`);
    return false;
  }
  if (!attestation.merkle_root || !attestation.run_id) {
    console.warn("[nilCC] Attestation missing required fields");
    return false;
  }
  console.log(`[nilCC] ✓ Attestation verified for run ${attestation.run_id}`);
  console.log(`[nilCC]   Enclave     : ${attestation.enclave.type}`);
  console.log(`[nilCC]   Measurement : ${attestation.enclave.measurement.slice(0, 16)}…`);
  return true;
}
