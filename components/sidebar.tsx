"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import dynamic from "next/dynamic";
import {
  Home,
  Rocket,
  LayoutGrid,
  BookOpen,
  Settings,
  FlaskConical,
  Activity,
} from "lucide-react";

const WalletMultiButton = dynamic(
  () => import("@solana/wallet-adapter-react-ui").then((m) => m.WalletMultiButton),
  { ssr: false }
);

type NavItem = {
  name: string;
  href: string;
  icon: typeof Home;
  external?: boolean;
};

const NAV: NavItem[] = [
  { name: "Overview",       href: "/",            icon: Home },
  { name: "Deploy",         href: "/deploy",      icon: Rocket },
  { name: "Projects",       href: "/dashboard",   icon: LayoutGrid },
  { name: "nilCC Lab",      href: "/test-nilcc",  icon: FlaskConical },
];

const META: NavItem[] = [
  { name: "Documentation",  href: "#", icon: BookOpen },
  { name: "Settings",       href: "#", icon: Settings },
];

function shorten(addr: string) {
  return `${addr.slice(0, 4)}…${addr.slice(-4)}`;
}

export function Sidebar() {
  const pathname = usePathname();
  const { publicKey, connected } = useWallet();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  return (
    <aside className="fixed left-0 top-0 z-30 hidden h-screen w-64 flex-col border-r border-wz-border bg-wz-surface md:flex">
      {/* Brand */}
      <div className="flex h-14 items-center gap-2.5 border-b border-wz-border px-5">
        <Link href="/" className="flex items-center gap-2.5">
          <div className="relative flex h-7 w-7 items-center justify-center rounded-md bg-wz-accent/12 ring-1 ring-wz-accent/30">
            <span className="text-[13px] font-bold text-wz-accent">W</span>
          </div>
          <div className="flex items-baseline gap-1.5">
            <span className="text-[15px] font-semibold tracking-tight text-wz-fg">
              Web<span className="text-wz-accent">Zen</span>
            </span>
            <span className="rounded bg-wz-surface3 px-1.5 py-0.5 text-[9px] font-medium uppercase tracking-wider text-wz-dim">
              Beta
            </span>
          </div>
        </Link>
      </div>

      {/* Network status */}
      <div className="px-3 pt-4">
        <div className="rounded-lg border border-wz-border bg-wz-surface2 px-3 py-2.5">
          <div className="mb-1 flex items-center justify-between">
            <span className="text-[10px] font-medium uppercase tracking-wider text-wz-dim">
              Network
            </span>
            <span className="flex items-center gap-1.5 text-[10px] text-wz-accent">
              <span className="h-1.5 w-1.5 rounded-full bg-wz-accent shadow-[0_0_6px_var(--wz-accent)]" />
              Online
            </span>
          </div>
          <div className="text-[13px] font-medium text-wz-fg">Solana Devnet</div>
          <div className="mt-0.5 flex items-center gap-1 text-[11px] text-wz-dim">
            <Activity className="h-3 w-3" />
            <span className="wz-mono">5 USDC / deploy</span>
          </div>
        </div>
      </div>

      {/* Primary nav */}
      <nav className="mt-5 flex-1 px-2">
        <div className="mb-2 px-3 text-[10px] font-medium uppercase tracking-wider text-wz-faint">
          Workspace
        </div>
        <div className="space-y-0.5">
          {NAV.map((item) => {
            const active = pathname === item.href;
            const Icon = item.icon;
            return (
              <Link
                key={item.name}
                href={item.href}
                className={`group flex items-center gap-3 rounded-md px-3 py-2 text-[13px] font-medium transition-colors ${
                  active
                    ? "bg-wz-surface3 text-wz-fg"
                    : "text-wz-muted hover:bg-wz-surface2 hover:text-wz-fg"
                }`}
              >
                <Icon
                  className={`h-4 w-4 transition-colors ${
                    active ? "text-wz-accent" : "text-wz-dim group-hover:text-wz-muted"
                  }`}
                />
                <span>{item.name}</span>
                {active && (
                  <span className="ml-auto h-1 w-1 rounded-full bg-wz-accent" />
                )}
              </Link>
            );
          })}
        </div>

        <div className="mb-2 mt-6 px-3 text-[10px] font-medium uppercase tracking-wider text-wz-faint">
          Resources
        </div>
        <div className="space-y-0.5">
          {META.map((item) => {
            const Icon = item.icon;
            return (
              <Link
                key={item.name}
                href={item.href}
                className="group flex items-center gap-3 rounded-md px-3 py-2 text-[13px] font-medium text-wz-muted transition-colors hover:bg-wz-surface2 hover:text-wz-fg"
              >
                <Icon className="h-4 w-4 text-wz-dim group-hover:text-wz-muted" />
                <span>{item.name}</span>
              </Link>
            );
          })}
        </div>
      </nav>

      {/* Wallet */}
      <div className="border-t border-wz-border p-3">
        {mounted && connected && publicKey ? (
          <div className="flex items-center gap-2.5 rounded-md border border-wz-border bg-wz-surface2 px-3 py-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-full bg-wz-accent/15 ring-1 ring-wz-accent/30">
              <span className="h-1.5 w-1.5 rounded-full bg-wz-accent" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="wz-mono truncate text-[12px] font-medium text-wz-fg">
                {shorten(publicKey.toBase58())}
              </div>
              <div className="text-[10px] text-wz-dim">Connected</div>
            </div>
          </div>
        ) : (
          mounted && <WalletMultiButton style={{ width: "100%", justifyContent: "center" }} />
        )}
      </div>

      <div className="flex items-center justify-between border-t border-wz-border px-4 py-2.5 text-[10px] text-wz-faint">
        <span>v1.0.0</span>
        <span className="wz-mono">webzen.app</span>
      </div>
    </aside>
  );
}
