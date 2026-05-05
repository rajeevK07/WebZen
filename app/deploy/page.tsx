"use client";

import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { motion, AnimatePresence } from "framer-motion";
import {
  Github,
  Loader2,
  ChevronDown,
  Check,
  Server,
  Code,
  Terminal,
  Globe,
  GitBranch,
  CheckCircle2,
  XCircle,
  ExternalLink,
  Cpu,
  Shield,
  FlaskConical,
  Zap,
  Database,
  Rocket,
} from "lucide-react";
import { toast } from "react-hot-toast";
import { useWallet, useConnection } from "@solana/wallet-adapter-react";
import dynamic from "next/dynamic";
import { WebzenClient, deriveProjectPda } from "@/lib/webzen-client";

const WalletMultiButton = dynamic(
  () => import("@solana/wallet-adapter-react-ui").then((m) => m.WalletMultiButton),
  { ssr: false }
);

// ─────────────────────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────────────────────

type BuildPhase = "idle" | "paying" | "building" | "done" | "failed";

interface LogLine {
  id: number;
  text: string;
  type: "info" | "success" | "error" | "warn";
}

const BUILD_STEPS = [
  { id: "confirm",  label: "Settle on Solana", icon: Zap },
  { id: "tee",      label: "Provision nilCC TEE", icon: Cpu },
  { id: "build",    label: "Build", icon: Code },
  { id: "upload",   label: "Pin via Irys", icon: Database },
  { id: "finalize", label: "Finalize", icon: Check },
];

function stepIndexFromLog(log: string): number {
  if (log.includes("On-chain payment confirmed")) return 1;
  if (log.includes("nilCC TEE") || log.includes("workload created") || log.includes("attestation"))
    return 2;
  if (log.includes("npm") || log.includes("Build") || log.includes("cloning") || log.includes("Cloning"))
    return 3;
  if (log.includes("Uploading") || log.includes("Irys") || log.includes("Arweave") || log.includes("manifest"))
    return 4;
  if (log.includes("Deployment complete") || log.includes("live at")) return 5;
  return -1;
}

function logType(text: string): LogLine["type"] {
  if (text.includes("❌") || text.includes("ERROR") || /\berror\b/i.test(text)) return "error";
  if (text.includes("✅") || text.includes("complete") || text.includes("live at")) return "success";
  if (text.includes("⚠️") || text.includes("WARNING")) return "warn";
  return "info";
}

// ─────────────────────────────────────────────────────────────────────────────
// Component
// ─────────────────────────────────────────────────────────────────────────────

export default function DeployPage() {
  const router = useRouter();
  const { publicKey } = useWallet();
  const walletAdapter = useWallet();
  const { connection } = useConnection();

  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  // Form state
  const [domainName, setDomainName] = useState("");
  const [repoUrl, setRepoUrl] = useState("");
  const [branch, setBranch] = useState("main");
  const [commitHash, setCommitHash] = useState("");
  const [selectedConfig, setSelectedConfig] = useState("production");
  const [showAdvanced, setShowAdvanced] = useState(false);

  // Build state
  const [buildPhase, setBuildPhase] = useState<BuildPhase>("idle");
  const [buildLogs, setBuildLogs] = useState<LogLine[]>([]);
  const [currentStep, setCurrentStep] = useState(0);
  const [deployedIrysId, setDeployedIrysId] = useState("");
  const [deployError, setDeployError] = useState<string | null>(null);

  const logsEndRef = useRef<HTMLDivElement>(null);
  const logCounter = useRef(0);

  useEffect(() => {
    logsEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [buildLogs]);

  const addLog = (text: string) => {
    logCounter.current += 1;
    const type = logType(text);
    setBuildLogs((prev) => [...prev, { id: logCounter.current, text, type }]);
    const step = stepIndexFromLog(text);
    if (step > 0) setCurrentStep(step);
  };

  // ─────────────────────────────────────────────────────────────────────
  // Deploy handler
  // ─────────────────────────────────────────────────────────────────────

  const handleDeploy = async () => {
    if (!publicKey) return toast.error("Connect your wallet first");
    if (!domainName.trim()) return toast.error("Domain name is required");
    if (!domainName.endsWith(".sol")) return toast.error("Domain must end in .sol");
    if (!repoUrl.trim()) return toast.error("GitHub repository URL is required");

    setBuildPhase("paying");
    setDeployError(null);
    setBuildLogs([]);
    setCurrentStep(0);

    try {
      addLog(`[${new Date().toISOString()}] 🚀 Initializing WebZen deployment…`);

      const client = new WebzenClient(connection, walletAdapter as any);
      const [projectPda] = await deriveProjectPda(publicKey, domainName);

      addLog(`[${new Date().toISOString()}] 🔍 Checking project registry on-chain…`);
      const projectState = await client.fetchProject(projectPda);

      if (!projectState) {
        addLog(`[${new Date().toISOString()}] 📝 Registering new project: ${domainName}…`);
        try {
          await client.initializeProject({
            domainName,
            githubRepoUrl: repoUrl,
            projectName: domainName.replace(".sol", ""),
            branch,
          });
          addLog(`[${new Date().toISOString()}] ✅ Project registered on-chain`);
          toast.success("Project registered on-chain");
        } catch (initErr: any) {
          if (
            !initErr?.message?.includes("already in use") &&
            !initErr?.message?.includes("custom program error: 0x0")
          ) {
            throw initErr;
          }
          addLog(`[${new Date().toISOString()}] ✅ Project already registered, continuing…`);
        }
      } else {
        addLog(`[${new Date().toISOString()}] ✅ Existing project found on-chain`);
      }

      addLog(`[${new Date().toISOString()}] 💳 Requesting wallet signature for 5 USDC…`);
      const finalCommit = commitHash.trim() || "HEAD";

      const txSig = await client.payForDeployment({ projectPda, commitHash: finalCommit });
      addLog(`[${new Date().toISOString()}] ✅ Payment confirmed → tx: ${txSig.slice(0, 20)}…`);
      setCurrentStep(1);
      toast.success("Payment confirmed — build starting");

      setBuildPhase("building");
      addLog(`[${new Date().toISOString()}] 🔐 Connecting to Nillion nilCC TEE…`);

      const response = await fetch("/api/deploy", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          txSignature: txSig,
          projectPda: projectPda.toBase58(),
          ownerPubkey: publicKey.toBase58(),
          domainName,
          githubRepoUrl: repoUrl,
          branch,
          commitHash: finalCommit,
        }),
      });

      if (!response.ok || !response.body) {
        throw new Error("Failed to connect to build service");
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const messages = buffer.split("\n\n");
        buffer = messages.pop() ?? "";

        for (const msg of messages) {
          if (!msg.trim()) continue;
          const eventMatch = msg.match(/^event: (.+)$/m);
          const dataMatch = msg.match(/^data: (.+)$/m);
          if (!eventMatch || !dataMatch) continue;

          const event = eventMatch[1].trim();
          let data: string;
          try {
            data = JSON.parse(dataMatch[1]);
          } catch {
            data = dataMatch[1];
          }

          if (event === "log") {
            addLog(data);
          } else if (event === "complete") {
            setDeployedIrysId(data);
            setBuildPhase("done");
            setCurrentStep(5);
            addLog(`[${new Date().toISOString()}] 🎉 Deployment complete`);
            toast.success("Site is live on Arweave — redirecting…");
            setTimeout(() => router.push("/dashboard"), 3000);
            return;
          } else if (event === "error") {
            throw new Error(data);
          }
        }
      }
    } catch (err: any) {
      console.error(err);
      const msg = err.message || "Deployment failed";
      setDeployError(msg);
      setBuildPhase("failed");
      addLog(`[${new Date().toISOString()}] ❌ ${msg}`);
      toast.error("Deployment failed — see logs");
    }
  };

  const isBuilding = buildPhase === "paying" || buildPhase === "building";

  // ─────────────────────────────────────────────────────────────────────
  // Render
  // ─────────────────────────────────────────────────────────────────────

  return (
    <div className="min-h-screen bg-wz-bg">
      {/* Page header */}
      <div className="border-b border-wz-border bg-wz-surface/40">
        <div className="mx-auto max-w-5xl px-6 pt-10 pb-8">
          <div className="flex flex-col items-start justify-between gap-5 md:flex-row md:items-center">
            <div>
              <p className="mb-1 text-[12px] font-medium uppercase tracking-wider text-wz-faint">
                Workspace
              </p>
              <h1 className="text-3xl font-semibold tracking-tight md:text-4xl">
                New deployment
              </h1>
              <p className="mt-2 max-w-xl text-[14px] leading-relaxed text-wz-muted">
                Build inside a Nillion nilCC TEE, pin to Arweave through Irys,
                and record the result on Solana — all in a single transaction.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Link
                href="/test-nilcc"
                className="flex h-10 items-center gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/8 px-3 text-[13px] font-medium text-amber-400 transition-colors hover:border-amber-500/50 hover:bg-amber-500/12"
              >
                <FlaskConical className="h-3.5 w-3.5" />
                nilCC Lab
              </Link>
              {mounted && <WalletMultiButton />}
            </div>
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-5xl px-6 py-10 space-y-6">
        {/* Form card */}
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4 }}
          className="overflow-hidden rounded-xl border border-wz-border bg-wz-surface"
        >
          <div className="border-b border-wz-border px-7 py-5">
            <h2 className="text-[15px] font-semibold">Project</h2>
            <p className="mt-0.5 text-[12px] text-wz-dim">
              Bind a .sol domain to a public GitHub repository.
            </p>
          </div>

          <div className="space-y-6 p-7">
            {/* Domain + Repo */}
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-[12px] font-medium text-wz-muted">
                  Solana domain
                </label>
                <div className="wz-input flex items-center overflow-hidden">
                  <div className="flex h-11 w-11 flex-shrink-0 items-center justify-center border-r border-wz-border bg-wz-surface3 text-wz-dim">
                    <Globe className="h-4 w-4" />
                  </div>
                  <input
                    type="text"
                    value={domainName}
                    onChange={(e) => setDomainName(e.target.value)}
                    placeholder="myapp.sol"
                    disabled={isBuilding}
                    className="h-11 w-full bg-transparent px-3 text-[14px] outline-none disabled:opacity-50"
                  />
                </div>
                <p className="mt-1.5 text-[11px] text-wz-faint">
                  Bonfida SNS · must end in <span className="wz-mono">.sol</span>
                </p>
              </div>

              <div>
                <label className="mb-1.5 block text-[12px] font-medium text-wz-muted">
                  GitHub repository
                </label>
                <div className="wz-input flex items-center overflow-hidden">
                  <div className="flex h-11 w-11 flex-shrink-0 items-center justify-center border-r border-wz-border bg-wz-surface3 text-wz-dim">
                    <Github className="h-4 w-4" />
                  </div>
                  <input
                    type="text"
                    value={repoUrl}
                    onChange={(e) => setRepoUrl(e.target.value)}
                    placeholder="https://github.com/user/repo"
                    disabled={isBuilding}
                    className="h-11 w-full bg-transparent px-3 text-[14px] outline-none disabled:opacity-50"
                  />
                </div>
                <p className="mt-1.5 text-[11px] text-wz-faint">
                  Public repos only during beta
                </p>
              </div>
            </div>

            {/* Environment */}
            <div className="border-t border-wz-border pt-6">
              <div className="mb-3 flex items-center justify-between">
                <div>
                  <h3 className="text-[14px] font-semibold">Environment</h3>
                  <p className="mt-0.5 text-[12px] text-wz-dim">
                    Selected build profile
                  </p>
                </div>
                <button
                  onClick={() => setShowAdvanced(!showAdvanced)}
                  className="flex items-center gap-1.5 text-[12px] text-wz-muted transition-colors hover:text-wz-fg"
                >
                  Advanced
                  <ChevronDown
                    className={`h-3.5 w-3.5 transition-transform ${
                      showAdvanced ? "rotate-180" : ""
                    }`}
                  />
                </button>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                {[
                  { id: "production",  label: "Production",  icon: Server,   hint: "main branch" },
                  { id: "preview",     label: "Preview",     icon: Code,     hint: "pre-release" },
                  { id: "development", label: "Development", icon: Terminal, hint: "feature branch" },
                ].map((cfg) => {
                  const Icon = cfg.icon;
                  const active = selectedConfig === cfg.id;
                  return (
                    <button
                      key={cfg.id}
                      onClick={() => !isBuilding && setSelectedConfig(cfg.id)}
                      disabled={isBuilding}
                      className={`flex items-start gap-3 rounded-lg border p-3 text-left transition-colors ${
                        active
                          ? "border-wz-accent/40 bg-wz-accent/8"
                          : "border-wz-border bg-wz-surface2 hover:border-wz-borderHover"
                      } ${isBuilding ? "opacity-50" : ""}`}
                    >
                      <div
                        className={`flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-md border ${
                          active
                            ? "border-wz-accent/40 text-wz-accent"
                            : "border-wz-border text-wz-dim"
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5" />
                      </div>
                      <div className="min-w-0">
                        <div
                          className={`text-[13px] font-medium ${
                            active ? "text-wz-fg" : "text-wz-muted"
                          }`}
                        >
                          {cfg.label}
                        </div>
                        <div className="mt-0.5 text-[11px] text-wz-faint">
                          {cfg.hint}
                        </div>
                      </div>
                      {active && (
                        <Check className="ml-auto h-3.5 w-3.5 flex-shrink-0 text-wz-accent" />
                      )}
                    </button>
                  );
                })}
              </div>

              <AnimatePresence>
                {showAdvanced && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: "auto" }}
                    exit={{ opacity: 0, height: 0 }}
                    transition={{ duration: 0.25 }}
                    className="overflow-hidden"
                  >
                    <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2">
                      <div>
                        <label className="mb-1.5 flex items-center gap-1.5 text-[12px] font-medium text-wz-muted">
                          <GitBranch className="h-3.5 w-3.5" /> Git branch
                        </label>
                        <input
                          type="text"
                          value={branch}
                          onChange={(e) => setBranch(e.target.value)}
                          placeholder="main"
                          disabled={isBuilding}
                          className="wz-input h-10 w-full px-3 text-[13px] disabled:opacity-50"
                        />
                      </div>
                      <div>
                        <label className="mb-1.5 flex items-center gap-1.5 text-[12px] font-medium text-wz-muted">
                          <Code className="h-3.5 w-3.5" /> Commit hash
                        </label>
                        <input
                          type="text"
                          value={commitHash}
                          onChange={(e) => setCommitHash(e.target.value)}
                          placeholder="HEAD"
                          disabled={isBuilding}
                          className="wz-input h-10 w-full px-3 text-[13px] wz-mono disabled:opacity-50"
                        />
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Cost summary + CTA */}
            <div className="border-t border-wz-border pt-6">
              <div className="mb-4 flex items-center justify-between rounded-lg border border-wz-border bg-wz-surface2 px-4 py-3">
                <div>
                  <div className="text-[12px] text-wz-dim">Deployment cost</div>
                  <div className="mt-0.5 text-[15px] font-semibold">
                    5 USDC <span className="text-wz-dim">on Solana</span>
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-[11px] text-wz-faint">Includes</div>
                  <div className="mt-0.5 text-[12px] text-wz-muted">
                    nilCC compute · Irys pin · on-chain record
                  </div>
                </div>
              </div>

              {!publicKey ? (
                <button
                  disabled
                  className="flex h-12 w-full cursor-not-allowed items-center justify-center gap-2 rounded-lg border border-wz-border bg-wz-surface2 text-[14px] font-medium text-wz-dim"
                >
                  Connect wallet to deploy
                </button>
              ) : (
                <button
                  onClick={handleDeploy}
                  disabled={isBuilding || !domainName || !repoUrl}
                  className={`flex h-12 w-full items-center justify-center gap-2 rounded-lg text-[14px] font-medium transition-colors ${
                    isBuilding || !domainName || !repoUrl
                      ? "cursor-not-allowed border border-wz-border bg-wz-surface2 text-wz-dim"
                      : buildPhase === "done"
                      ? "bg-wz-accent text-[#04130D] hover:bg-wz-accentHover"
                      : "bg-wz-fg text-wz-bg hover:bg-white"
                  }`}
                >
                  {isBuilding ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>
                        {buildPhase === "paying"
                          ? "Awaiting wallet signature…"
                          : "Building in nilCC TEE…"}
                      </span>
                    </>
                  ) : buildPhase === "done" ? (
                    <>
                      <CheckCircle2 className="h-4 w-4" />
                      <span>Deployed</span>
                    </>
                  ) : buildPhase === "failed" ? (
                    <>
                      <XCircle className="h-4 w-4" />
                      <span>Retry deployment</span>
                    </>
                  ) : (
                    <>
                      <Rocket className="h-4 w-4" />
                      <span>Deploy &amp; pay 5 USDC</span>
                    </>
                  )}
                </button>
              )}
              <p className="mt-3 flex items-center justify-center gap-1.5 text-center text-[11px] text-wz-faint">
                <Shield className="h-3 w-3" />
                Built inside Nillion nilCC · pinned to Arweave via Irys
              </p>
            </div>
          </div>
        </motion.div>

        {/* ── Build progress + terminal ───────────────────────────── */}
        <AnimatePresence>
          {buildPhase !== "idle" && (
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.4 }}
              className="space-y-4"
            >
              {/* Step progress */}
              <div className="rounded-xl border border-wz-border bg-wz-surface p-5">
                <div className="mb-4 flex items-center justify-between">
                  <span className="text-[13px] font-medium">Build progress</span>
                  <span className="wz-mono text-[11px] text-wz-dim">
                    {currentStep}/{BUILD_STEPS.length}
                  </span>
                </div>
                <div className="grid grid-cols-5 gap-2">
                  {BUILD_STEPS.map((step, i) => {
                    const Icon = step.icon;
                    const done = i < currentStep;
                    const active = i === currentStep && isBuilding;
                    return (
                      <div key={step.id} className="space-y-2">
                        <div
                          className={`h-1 rounded-full transition-all ${
                            done
                              ? "bg-wz-accent"
                              : active
                              ? "bg-wz-accent/60"
                              : "bg-wz-border"
                          }`}
                        />
                        <div
                          className={`flex items-center gap-1.5 text-[11px] ${
                            done
                              ? "text-wz-accent"
                              : active
                              ? "text-wz-fg"
                              : "text-wz-faint"
                          }`}
                        >
                          <Icon className="h-3 w-3" />
                          <span className="hidden truncate sm:inline">
                            {step.label}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Terminal */}
              <div className="overflow-hidden rounded-xl border border-wz-border bg-wz-surface">
                <div className="flex items-center gap-3 border-b border-wz-border bg-wz-surface2 px-4 py-2.5">
                  <div className="flex gap-1.5">
                    <div className="h-2.5 w-2.5 rounded-full bg-wz-faint/40" />
                    <div className="h-2.5 w-2.5 rounded-full bg-wz-faint/40" />
                    <div className="h-2.5 w-2.5 rounded-full bg-wz-faint/40" />
                  </div>
                  <span className="wz-mono text-[11px] text-wz-dim">
                    nilcc-build.log
                  </span>
                  <div className="ml-auto">
                    {isBuilding && (
                      <span className="flex items-center gap-1.5 text-[11px] text-amber-400">
                        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-amber-400" />
                        Building
                      </span>
                    )}
                    {buildPhase === "done" && (
                      <span className="flex items-center gap-1.5 text-[11px] text-wz-accent">
                        <CheckCircle2 className="h-3 w-3" /> Complete
                      </span>
                    )}
                    {buildPhase === "failed" && (
                      <span className="flex items-center gap-1.5 text-[11px] text-red-400">
                        <XCircle className="h-3 w-3" /> Failed
                      </span>
                    )}
                  </div>
                </div>
                <div className="wz-scroll wz-mono h-80 overflow-y-auto bg-wz-bg p-4 text-[12px] leading-relaxed">
                  {buildLogs.length === 0 && (
                    <span className="text-wz-faint">Waiting for build logs…</span>
                  )}
                  {buildLogs.map((line) => (
                    <div
                      key={line.id}
                      className={`mb-0.5 ${
                        line.type === "success"
                          ? "text-wz-accent"
                          : line.type === "error"
                          ? "text-red-400"
                          : line.type === "warn"
                          ? "text-amber-400"
                          : "text-wz-muted"
                      }`}
                    >
                      {line.text}
                    </div>
                  ))}
                  {isBuilding && (
                    <span className="animate-pulse text-wz-accent">▌</span>
                  )}
                  <div ref={logsEndRef} />
                </div>
              </div>

              {/* Success */}
              {buildPhase === "done" && deployedIrysId && (
                <motion.div
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="flex items-center justify-between rounded-xl border border-wz-accent/35 bg-wz-accent/8 p-5"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-[14px] font-semibold text-wz-accent">
                      <CheckCircle2 className="h-4 w-4" /> Deployment live
                    </div>
                    <div className="wz-mono mt-1 truncate text-[12px] text-wz-muted">
                      {deployedIrysId}
                    </div>
                  </div>
                  <a
                    href={`https://gateway.irys.xyz/${deployedIrysId}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex h-9 items-center gap-1.5 rounded-md border border-wz-accent/40 bg-wz-accent/12 px-3 text-[12px] font-medium text-wz-accent transition-colors hover:bg-wz-accent/20"
                  >
                    Visit site
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </motion.div>
              )}

              {/* Error */}
              {buildPhase === "failed" && deployError && (
                <motion.div
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="rounded-xl border border-red-500/35 bg-red-500/8 p-5"
                >
                  <div className="flex items-center gap-2 text-[14px] font-semibold text-red-400">
                    <XCircle className="h-4 w-4" /> Build failed
                  </div>
                  <div className="wz-mono mt-2 break-all text-[12px] text-wz-muted">
                    {deployError}
                  </div>
                  <button
                    onClick={() => {
                      setBuildPhase("idle");
                      setDeployError(null);
                      setBuildLogs([]);
                    }}
                    className="mt-4 flex h-8 items-center rounded-md border border-wz-border bg-wz-surface2 px-3 text-[12px] text-wz-muted transition-colors hover:border-wz-borderHover hover:text-wz-fg"
                  >
                    Dismiss &amp; retry
                  </button>
                </motion.div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
