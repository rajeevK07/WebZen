"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import {
  Plus,
  RefreshCw,
  ExternalLink,
  Github,
  Globe,
  Clock,
  Activity,
  CheckCircle2,
  XCircle,
  Loader2,
  Search,
  Cpu,
  Shield,
  ArrowUpRight,
} from "lucide-react";
import { useWallet, useConnection } from "@solana/wallet-adapter-react";
import dynamic from "next/dynamic";
import {
  WebzenClient,
  ProjectState,
  getStatusLabel,
  getDeploymentUrl,
} from "@/lib/webzen-client";
import { PublicKey } from "@solana/web3.js";

const WalletMultiButton = dynamic(
  () => import("@solana/wallet-adapter-react-ui").then((m) => m.WalletMultiButton),
  { ssr: false }
);

// ─────────────────────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────────────────────

interface ProjectRow {
  publicKey: PublicKey;
  account: ProjectState;
}

// ─────────────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────────────

function statusPill(status: ProjectState["status"]) {
  const label = getStatusLabel(status);
  if (label === "Live") {
    return (
      <span className="wz-pill border-wz-accent/35 bg-wz-accent/10 text-wz-accent">
        <span className="h-1.5 w-1.5 rounded-full bg-wz-accent shadow-[0_0_6px_var(--wz-accent)]" />
        Live
      </span>
    );
  }
  if (label === "Building") {
    return (
      <span className="wz-pill border-amber-500/35 bg-amber-500/10 text-amber-400">
        <Loader2 className="h-3 w-3 animate-spin" />
        Building
      </span>
    );
  }
  if (label === "Failed") {
    return (
      <span className="wz-pill border-red-500/35 bg-red-500/10 text-red-400">
        <XCircle className="h-3 w-3" />
        Failed
      </span>
    );
  }
  return (
    <span className="wz-pill border-wz-border bg-wz-surface2 text-wz-dim">
      <Clock className="h-3 w-3" />
      Idle
    </span>
  );
}

function formatTs(ts: any): string {
  try {
    const ms =
      typeof ts.toNumber === "function" ? ts.toNumber() * 1000 : Number(ts) * 1000;
    if (!ms || ms < 0) return "—";
    const d = new Date(ms);
    return d.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "—";
  }
}

function relTime(ts: any): string {
  try {
    const ms =
      typeof ts.toNumber === "function" ? ts.toNumber() * 1000 : Number(ts) * 1000;
    if (!ms) return "—";
    const diff = Date.now() - ms;
    const m = Math.floor(diff / 60000);
    if (m < 1) return "just now";
    if (m < 60) return `${m}m ago`;
    const h = Math.floor(m / 60);
    if (h < 24) return `${h}h ago`;
    const d = Math.floor(h / 24);
    return `${d}d ago`;
  } catch {
    return "—";
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Sub-components
// ─────────────────────────────────────────────────────────────────────────────

function StatCard({
  label,
  value,
  icon: Icon,
  hint,
  loading,
  accent,
}: {
  label: string;
  value: number | string;
  icon: any;
  hint?: string;
  loading?: boolean;
  accent?: boolean;
}) {
  return (
    <div className="rounded-xl border border-wz-border bg-wz-surface p-5 transition-colors hover:border-wz-borderHover">
      <div className="flex items-start justify-between">
        <span className="text-[12px] font-medium uppercase tracking-wider text-wz-dim">
          {label}
        </span>
        <Icon
          className={`h-4 w-4 ${accent ? "text-wz-accent" : "text-wz-faint"}`}
        />
      </div>
      <div className="mt-3 flex items-baseline gap-2">
        {loading ? (
          <Loader2 className="h-6 w-6 animate-spin text-wz-faint" />
        ) : (
          <span
            className={`text-3xl font-semibold tracking-tight ${
              accent ? "text-wz-accent" : "text-wz-fg"
            }`}
          >
            {value}
          </span>
        )}
      </div>
      {hint && <div className="mt-1 text-[11px] text-wz-faint">{hint}</div>}
    </div>
  );
}

function ProjectCard({ row }: { row: ProjectRow }) {
  const acct = row.account;
  const label = getStatusLabel(acct.status);
  const irysId = acct.latestIrysHash;
  const siteUrl = getDeploymentUrl(irysId);
  const deplCount =
    typeof acct.deploymentCount?.toNumber === "function"
      ? acct.deploymentCount.toNumber()
      : 0;

  return (
    <div className="group relative flex flex-col rounded-xl border border-wz-border bg-wz-surface p-6 transition-colors hover:border-wz-borderHover hover:bg-wz-surface2">
      {/* Header */}
      <div className="mb-4 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h3 className="truncate text-[15px] font-semibold text-wz-fg">
              {acct.domainName}
            </h3>
          </div>
          <p className="mt-0.5 truncate text-[12px] text-wz-dim">
            {acct.projectName}
          </p>
        </div>
        {statusPill(acct.status)}
      </div>

      {/* Meta rows */}
      <div className="space-y-2.5 text-[13px]">
        <div className="flex items-center gap-2 text-wz-muted">
          <Github className="h-3.5 w-3.5 flex-shrink-0 text-wz-dim" />
          <span className="truncate">
            {acct.githubRepoUrl?.replace("https://github.com/", "")}
          </span>
        </div>
        <div className="flex items-center gap-2 text-wz-muted">
          <Activity className="h-3.5 w-3.5 flex-shrink-0 text-wz-dim" />
          <span>
            {deplCount} deployment{deplCount !== 1 ? "s" : ""}
          </span>
          <span className="text-wz-faint">·</span>
          <span className="text-wz-dim">{relTime(acct.updatedAt)}</span>
        </div>
        {acct.latestCommit && (
          <div className="flex items-center gap-2 text-wz-muted">
            <span className="wz-mono truncate rounded border border-wz-border bg-wz-surface2 px-1.5 py-0.5 text-[11px] text-wz-dim">
              {acct.latestCommit.slice(0, 12)}
            </span>
          </div>
        )}
      </div>

      {/* Footer actions */}
      <div className="mt-auto flex items-center gap-2 pt-5">
        {siteUrl ? (
          <a
            href={siteUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex flex-1 items-center justify-center gap-1.5 rounded-md border border-wz-accent/35 bg-wz-accent/10 py-2 text-[12px] font-medium text-wz-accent transition-colors hover:bg-wz-accent/15"
          >
            Visit site
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        ) : (
          <div className="flex flex-1 cursor-not-allowed items-center justify-center gap-1.5 rounded-md border border-wz-border bg-wz-surface2 py-2 text-[12px] text-wz-dim">
            <Globe className="h-3.5 w-3.5" />
            {label === "Building" ? "Building…" : "Not deployed"}
          </div>
        )}
        <a
          href={`https://explorer.solana.com/address/${row.publicKey.toBase58()}?cluster=devnet`}
          target="_blank"
          rel="noopener noreferrer"
          title="View on Solana Explorer"
          className="flex h-9 w-9 items-center justify-center rounded-md border border-wz-border bg-wz-surface2 text-wz-dim transition-colors hover:border-wz-borderHover hover:text-wz-fg"
        >
          <Shield className="h-3.5 w-3.5" />
        </a>
        <a
          href={`https://explorer.solana.com/address/${row.publicKey.toBase58()}?cluster=devnet`}
          target="_blank"
          rel="noopener noreferrer"
          title="Open on chain"
          className="flex h-9 w-9 items-center justify-center rounded-md border border-wz-border bg-wz-surface2 text-wz-dim transition-colors hover:border-wz-borderHover hover:text-wz-fg"
        >
          <ArrowUpRight className="h-3.5 w-3.5" />
        </a>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Page
// ─────────────────────────────────────────────────────────────────────────────

export default function DashboardPage() {
  const { publicKey } = useWallet();
  const walletAdapter = useWallet();
  const { connection } = useConnection();

  const [mounted, setMounted] = useState(false);
  const [projects, setProjects] = useState<ProjectRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [lastRefresh, setLastRefresh] = useState<Date | null>(null);
  const [search, setSearch] = useState("");

  useEffect(() => setMounted(true), []);

  const fetchProjects = useCallback(async () => {
    if (!publicKey) return;
    setLoading(true);
    try {
      const client = new WebzenClient(connection, walletAdapter as any);
      const results = await client.fetchUserProjects(publicKey);
      results.sort((a: any, b: any) => {
        const aTs =
          typeof a.account.updatedAt?.toNumber === "function"
            ? a.account.updatedAt.toNumber()
            : 0;
        const bTs =
          typeof b.account.updatedAt?.toNumber === "function"
            ? b.account.updatedAt.toNumber()
            : 0;
        return bTs - aTs;
      });
      setProjects(results as unknown as ProjectRow[]);
      setLastRefresh(new Date());
    } catch (err) {
      console.error("Failed to fetch projects:", err);
    } finally {
      setLoading(false);
    }
  }, [publicKey, connection, walletAdapter]);

  useEffect(() => {
    if (!publicKey) {
      setProjects([]);
      return;
    }
    fetchProjects();
  }, [publicKey, fetchProjects]);

  useEffect(() => {
    const hasBuilding = projects.some(
      (p) => getStatusLabel(p.account.status) === "Building"
    );
    if (!hasBuilding) return;
    const interval = setInterval(fetchProjects, 5000);
    return () => clearInterval(interval);
  }, [projects, fetchProjects]);

  const totalDeployments = projects.reduce((s, p) => {
    try {
      return (
        s +
        (typeof p.account.deploymentCount?.toNumber === "function"
          ? p.account.deploymentCount.toNumber()
          : 0)
      );
    } catch {
      return s;
    }
  }, 0);
  const liveCount = projects.filter(
    (p) => getStatusLabel(p.account.status) === "Live"
  ).length;
  const buildingCount = projects.filter(
    (p) => getStatusLabel(p.account.status) === "Building"
  ).length;

  const filtered = projects.filter(
    (p) =>
      p.account.domainName?.toLowerCase().includes(search.toLowerCase()) ||
      p.account.projectName?.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="min-h-screen bg-wz-bg">
      {/* Page header */}
      <div className="border-b border-wz-border bg-wz-surface/40">
        <div className="mx-auto max-w-7xl px-6 pt-10 pb-8">
          <div className="flex flex-col items-start justify-between gap-5 md:flex-row md:items-center">
            <div>
              <p className="mb-1 text-[12px] font-medium uppercase tracking-wider text-wz-faint">
                Workspace
              </p>
              <h1 className="text-3xl font-semibold tracking-tight text-wz-fg md:text-4xl">
                Projects
              </h1>
              <div className="mt-2 flex items-center gap-3 text-[12px] text-wz-dim">
                <span>{projects.length} project{projects.length !== 1 ? "s" : ""}</span>
                {lastRefresh && (
                  <>
                    <span className="text-wz-faint">·</span>
                    <span>Synced {lastRefresh.toLocaleTimeString()}</span>
                  </>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2">
              {mounted && <WalletMultiButton />}
              <button
                onClick={fetchProjects}
                disabled={loading || !publicKey}
                className="flex h-10 w-10 items-center justify-center rounded-lg border border-wz-border bg-wz-surface2 text-wz-muted transition-colors hover:border-wz-borderHover hover:text-wz-fg disabled:opacity-40"
                title="Refresh"
              >
                <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
              </button>
              <Link
                href="/deploy"
                className="flex h-10 items-center gap-2 rounded-lg bg-wz-fg px-4 text-[13px] font-medium text-wz-bg transition-colors hover:bg-white"
              >
                <Plus className="h-4 w-4" />
                New deployment
              </Link>
            </div>
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-7xl px-6 py-10">
        {/* Stats */}
        {publicKey && (
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4 }}
            className="mb-8 grid grid-cols-2 gap-4 md:grid-cols-4"
          >
            <StatCard
              label="Projects"
              value={projects.length}
              icon={Globe}
              loading={loading && projects.length === 0}
            />
            <StatCard
              label="Live"
              value={liveCount}
              icon={CheckCircle2}
              loading={loading && projects.length === 0}
              accent
            />
            <StatCard
              label="Total deploys"
              value={totalDeployments}
              icon={Activity}
              loading={loading && projects.length === 0}
            />
            <StatCard
              label="Building"
              value={buildingCount}
              icon={Cpu}
              loading={loading && projects.length === 0}
              hint={buildingCount ? "TEE running" : undefined}
            />
          </motion.div>
        )}

        {/* Toolbar */}
        {publicKey && projects.length > 0 && (
          <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative w-full sm:max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-wz-faint" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search projects…"
                className="wz-input h-10 w-full pl-9 pr-3 text-[13px]"
              />
            </div>
            <div className="hidden items-center gap-1.5 text-[12px] text-wz-faint sm:flex">
              <span className="h-1.5 w-1.5 rounded-full bg-wz-accent shadow-[0_0_6px_var(--wz-accent)]" />
              Auto-refresh while building
            </div>
          </div>
        )}

        {/* Not connected */}
        {!publicKey && (
          <div className="rounded-xl border border-wz-border bg-wz-surface p-16 text-center">
            <div className="mx-auto mb-5 flex h-12 w-12 items-center justify-center rounded-lg border border-wz-border bg-wz-surface2">
              <Shield className="h-5 w-5 text-wz-dim" />
            </div>
            <h2 className="text-xl font-semibold text-wz-fg">
              Connect your wallet
            </h2>
            <p className="mx-auto mt-2 max-w-sm text-[14px] text-wz-muted">
              Sign in with a Solana wallet to view your on-chain projects and
              deployment history.
            </p>
            <div className="mt-6 inline-flex">
              {mounted && <WalletMultiButton />}
            </div>
          </div>
        )}

        {/* Loading */}
        {publicKey && loading && projects.length === 0 && (
          <div className="flex items-center justify-center gap-3 py-20 text-wz-dim">
            <Loader2 className="h-5 w-5 animate-spin" />
            <span className="text-[14px]">Fetching on-chain data…</span>
          </div>
        )}

        {/* Empty */}
        {publicKey && !loading && projects.length === 0 && (
          <div className="rounded-xl border border-wz-border bg-wz-surface p-16 text-center">
            <div className="mx-auto mb-5 flex h-12 w-12 items-center justify-center rounded-lg border border-wz-border bg-wz-surface2">
              <Globe className="h-5 w-5 text-wz-dim" />
            </div>
            <h2 className="text-xl font-semibold text-wz-fg">No projects yet</h2>
            <p className="mx-auto mt-2 max-w-sm text-[14px] text-wz-muted">
              Deploy your first project to see it here. The on-chain record
              will be linked to your wallet.
            </p>
            <Link
              href="/deploy"
              className="mt-6 inline-flex h-10 items-center gap-2 rounded-lg bg-wz-fg px-4 text-[13px] font-medium text-wz-bg transition-colors hover:bg-white"
            >
              <Plus className="h-4 w-4" />
              Deploy first project
            </Link>
          </div>
        )}

        {/* Grid */}
        {filtered.length > 0 && (
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4 }}
            className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3"
          >
            {filtered.map((row) => (
              <ProjectCard key={row.publicKey.toBase58()} row={row} />
            ))}
          </motion.div>
        )}
      </div>
    </div>
  );
}
