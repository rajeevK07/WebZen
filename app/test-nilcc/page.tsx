"use client";

import { useState, useRef, useEffect } from "react";
import Link from "next/link";
import { motion, AnimatePresence } from "framer-motion";
import {
  Github,
  Loader2,
  Terminal,
  Play,
  GitBranch,
  CheckCircle2,
  XCircle,
  ExternalLink,
  Trash2,
  FlaskConical,
  AlertTriangle,
} from "lucide-react";

// ─────────────────────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────────────────────

type Phase = "idle" | "running" | "done" | "failed";

interface LogLine {
  id: number;
  text: string;
  type: "info" | "success" | "error" | "warn";
}

function lineType(text: string): LogLine["type"] {
  if (text.includes("❌") || text.toLowerCase().includes("error") || text.includes("failed")) return "error";
  if (text.includes("✅") || text.includes("complete") || text.includes("🏁")) return "success";
  if (text.includes("⚠️") || text.includes("WARNING")) return "warn";
  return "info";
}

// ─────────────────────────────────────────────────────────────────────────────
// Component
// ─────────────────────────────────────────────────────────────────────────────

export default function TestNilccPage() {
  const [repoUrl, setRepoUrl] = useState("");
  const [branch, setBranch] = useState("main");
  const [phase, setPhase] = useState<Phase>("idle");
  const [logs, setLogs] = useState<LogLine[]>([]);
  const [workloadId, setWorkloadId] = useState<string | null>(null);
  const [resultDomain, setResultDomain] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const logCounter = useRef(0);
  const logsEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    logsEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [logs]);

  const addLog = (text: string) => {
    logCounter.current += 1;
    setLogs((prev) => [...prev, { id: logCounter.current, text, type: lineType(text) }]);
  };

  const handleRun = async () => {
    if (!repoUrl.trim()) return;
    setPhase("running");
    setLogs([]);
    setWorkloadId(null);
    setResultDomain(null);
    setError(null);

    try {
      const res = await fetch("/api/test-nilcc", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ githubRepoUrl: repoUrl.trim(), branch: branch.trim() || "main" }),
      });

      if (!res.ok || !res.body) {
        const err = await res.json().catch(() => ({ error: "Unknown error" }));
        throw new Error(err.error || "Failed to start nilCC test");
      }

      const reader = res.body.getReader();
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

          if (event === "log") addLog(data);
          else if (event === "workloadId") setWorkloadId(data);
          else if (event === "complete") {
            setResultDomain(data);
            setPhase("done");
          } else if (event === "error") {
            throw new Error(data);
          }
        }
      }

      if (phase !== "done") setPhase("done");
    } catch (err: any) {
      setError(err.message);
      setPhase("failed");
      addLog(`❌ ${err.message}`);
    }
  };

  const handleReset = () => {
    setPhase("idle");
    setLogs([]);
    setWorkloadId(null);
    setResultDomain(null);
    setError(null);
  };

  const isRunning = phase === "running";

  return (
    <div className="min-h-screen bg-wz-bg">
      {/* Header */}
      <div className="border-b border-wz-border bg-wz-surface/40">
        <div className="mx-auto max-w-5xl px-6 pt-10 pb-8">
          <p className="mb-1 text-[12px] font-medium uppercase tracking-wider text-wz-faint">
            Workspace · Lab
          </p>
          <div className="flex flex-col items-start justify-between gap-3 md:flex-row md:items-end">
            <div className="flex items-start gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-amber-500/30 bg-amber-500/10 text-amber-400">
                <FlaskConical className="h-4 w-4" />
              </div>
              <div>
                <h1 className="text-3xl font-semibold tracking-tight md:text-4xl">
                  <span className="text-amber-400">nilCC</span>{" "}
                  <span className="text-wz-fg">Test Lab</span>
                </h1>
                <p className="mt-1.5 max-w-xl text-[14px] leading-relaxed text-wz-muted">
                  Submit a GitHub repo directly to the Nillion TEE cluster — no
                  wallet or payment required. For diagnostics only.
                </p>
              </div>
            </div>
          </div>

          <div className="mt-5 flex items-start gap-2.5 rounded-lg border border-amber-500/25 bg-amber-500/8 px-4 py-3 text-[13px] text-amber-300/90">
            <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0 text-amber-400" />
            <span>
              Test-only interface. Workloads consume nilCC credits and are
              automatically deleted after completion. Do not use in production.
            </span>
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-5xl space-y-6 px-6 py-10">
        {/* Form */}
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4 }}
          className="overflow-hidden rounded-xl border border-wz-border bg-wz-surface"
        >
          <div className="border-b border-wz-border px-7 py-5">
            <h2 className="text-[15px] font-semibold">Workload</h2>
            <p className="mt-0.5 text-[12px] text-wz-dim">
              Repository submitted to{" "}
              <span className="wz-mono text-wz-muted">api.nilcc.nillion.network</span>
            </p>
          </div>

          <div className="space-y-5 p-7">
            {/* Repo URL */}
            <div>
              <label className="mb-1.5 flex items-center gap-1.5 text-[12px] font-medium text-wz-muted">
                <Github className="h-3.5 w-3.5" /> GitHub repository URL
              </label>
              <div className="wz-input flex items-center overflow-hidden">
                <div className="wz-mono flex h-11 flex-shrink-0 items-center border-r border-wz-border bg-wz-surface3 px-3 text-[12px] text-wz-dim">
                  https://
                </div>
                <input
                  type="text"
                  value={repoUrl.replace(/^https?:\/\//, "")}
                  onChange={(e) => setRepoUrl("https://" + e.target.value)}
                  placeholder="github.com/user/repo"
                  disabled={isRunning}
                  className="wz-mono h-11 w-full bg-transparent px-3 text-[13px] outline-none disabled:opacity-50"
                />
              </div>
            </div>

            {/* Branch */}
            <div>
              <label className="mb-1.5 flex items-center gap-1.5 text-[12px] font-medium text-wz-muted">
                <GitBranch className="h-3.5 w-3.5" /> Branch
              </label>
              <input
                type="text"
                value={branch}
                onChange={(e) => setBranch(e.target.value)}
                placeholder="main"
                disabled={isRunning}
                className="wz-input wz-mono h-10 w-full px-3 text-[13px] disabled:opacity-50 md:w-56"
              />
            </div>

            {/* Actions */}
            <div className="flex items-center gap-2 pt-1">
              <button
                onClick={isRunning ? undefined : handleRun}
                disabled={isRunning || !repoUrl.trim()}
                className={`flex h-10 items-center gap-2 rounded-lg px-4 text-[13px] font-medium transition-colors ${
                  isRunning || !repoUrl.trim()
                    ? "cursor-not-allowed border border-wz-border bg-wz-surface2 text-wz-dim"
                    : "bg-amber-400 text-[#1a0f00] hover:bg-amber-300"
                }`}
              >
                {isRunning ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Running in TEE…
                  </>
                ) : (
                  <>
                    <Play className="h-4 w-4" />
                    Run in nilCC TEE
                  </>
                )}
              </button>

              {phase !== "idle" && !isRunning && (
                <button
                  onClick={handleReset}
                  className="flex h-10 items-center gap-1.5 rounded-lg border border-wz-border bg-wz-surface2 px-3 text-[13px] text-wz-muted transition-colors hover:border-wz-borderHover hover:text-wz-fg"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Clear
                </button>
              )}

              {workloadId && (
                <div className="wz-mono ml-auto text-[11px] text-wz-faint">
                  ID:{" "}
                  <span className="text-wz-muted">{workloadId.slice(0, 20)}…</span>
                </div>
              )}
            </div>
          </div>
        </motion.div>

        {/* Terminal */}
        <AnimatePresence>
          {logs.length > 0 && (
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.3 }}
              className="space-y-4"
            >
              <div className="overflow-hidden rounded-xl border border-wz-border bg-wz-surface">
                <div className="flex items-center gap-3 border-b border-wz-border bg-wz-surface2 px-4 py-2.5">
                  <div className="flex gap-1.5">
                    <div className="h-2.5 w-2.5 rounded-full bg-wz-faint/40" />
                    <div className="h-2.5 w-2.5 rounded-full bg-wz-faint/40" />
                    <div className="h-2.5 w-2.5 rounded-full bg-wz-faint/40" />
                  </div>
                  <Terminal className="h-3.5 w-3.5 text-wz-dim" />
                  <span className="wz-mono text-[11px] text-wz-dim">
                    nilcc-output.log
                  </span>
                  <div className="ml-auto flex items-center gap-3">
                    {isRunning && (
                      <span className="flex items-center gap-1.5 text-[11px] text-amber-400">
                        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-amber-400" />
                        Running
                      </span>
                    )}
                    {phase === "done" && (
                      <span className="flex items-center gap-1.5 text-[11px] text-wz-accent">
                        <CheckCircle2 className="h-3 w-3" /> Done
                      </span>
                    )}
                    {phase === "failed" && (
                      <span className="flex items-center gap-1.5 text-[11px] text-red-400">
                        <XCircle className="h-3 w-3" /> Failed
                      </span>
                    )}
                    <span className="wz-mono text-[10px] text-wz-faint">
                      {logs.length} lines
                    </span>
                  </div>
                </div>
                <div className="wz-scroll wz-mono h-[420px] overflow-y-auto bg-wz-bg p-4 text-[12px] leading-relaxed">
                  {logs.map((line) => (
                    <div
                      key={`log-${line.id}`}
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
                  {isRunning && (
                    <span className="inline-block animate-pulse text-amber-400">▌</span>
                  )}
                  <div ref={logsEndRef} />
                </div>
              </div>

              {/* Result / error */}
              <AnimatePresence>
                {phase === "done" && resultDomain && (
                  <motion.div
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="flex items-center justify-between gap-4 rounded-xl border border-wz-accent/35 bg-wz-accent/8 p-5"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-[14px] font-semibold text-wz-accent">
                        <CheckCircle2 className="h-4 w-4" /> Workload completed
                      </div>
                      <div className="wz-mono mt-1 break-all text-[12px] text-wz-muted">
                        https://{resultDomain}/result
                      </div>
                    </div>
                    <a
                      href={`https://${resultDomain}/result`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex h-9 flex-shrink-0 items-center gap-1.5 rounded-md border border-wz-accent/40 bg-wz-accent/12 px-3 text-[12px] font-medium text-wz-accent transition-colors hover:bg-wz-accent/20"
                    >
                      View result
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  </motion.div>
                )}

                {phase === "failed" && error && (
                  <motion.div
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="rounded-xl border border-red-500/35 bg-red-500/8 p-5"
                  >
                    <div className="flex items-center gap-2 text-[14px] font-semibold text-red-400">
                      <XCircle className="h-4 w-4" /> Build failed
                    </div>
                    <div className="wz-mono mt-2 break-all text-[12px] text-wz-muted">
                      {error}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Config summary */}
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {[
            {
              label: "Cluster",
              value: (process.env.NEXT_PUBLIC_NILCC_CLUSTER_URL || "api.nilcc.nillion.network").replace("https://", ""),
            },
            { label: "Image", value: "rythmerrn/webzen-nilcc:latest" },
            { label: "Tier", value: "2 GB · 1 vCPU · 10 GB" },
            { label: "Timeout", value: "10 minutes" },
          ].map((item) => (
            <div
              key={`config-${item.label}`}
              className="rounded-lg border border-wz-border bg-wz-surface2 px-4 py-3"
            >
              <p className="mb-1 text-[10px] font-medium uppercase tracking-wider text-wz-faint">
                {item.label}
              </p>
              <p className="wz-mono truncate text-[12px] text-wz-muted">
                {item.value}
              </p>
            </div>
          ))}
        </div>

        {/* Breadcrumb back */}
        <div className="flex items-center gap-2 pt-2 text-[12px] text-wz-faint">
          <Link href="/" className="hover:text-wz-fg transition-colors">Home</Link>
          <span>/</span>
          <Link href="/deploy" className="hover:text-wz-fg transition-colors">Deploy</Link>
          <span>/</span>
          <span className="text-amber-400">nilCC Lab</span>
        </div>
      </div>
    </div>
  );
}
