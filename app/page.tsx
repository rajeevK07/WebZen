"use client";

import Link from "next/link";
import { useRef } from "react";
import { motion, useInView } from "framer-motion";
import {
  ArrowRight,
  ArrowUpRight,
  ShieldCheck,
  Database,
  Zap,
  GitBranch,
  Globe,
  Lock,
  Cpu,
  Github,
  Check,
} from "lucide-react";

// ─────────────────────────────────────────────────────────────────────────────
// Section: Hero
// ─────────────────────────────────────────────────────────────────────────────

function Hero() {
  return (
    <section className="relative isolate overflow-hidden border-b border-wz-border">
      {/* Soft accent glow */}
      <div className="pointer-events-none absolute inset-0 -z-10 wz-grid" />
      <div className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[420px] bg-[radial-gradient(ellipse_60%_50%_at_50%_0%,rgba(16,185,129,0.10),transparent_70%)]" />

      <div className="mx-auto max-w-6xl px-6 pt-24 pb-28 lg:pt-32 lg:pb-36">
        {/* Eyebrow */}
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5 }}
          className="mb-6 flex justify-center"
        >
          <span className="inline-flex items-center gap-2 rounded-full border border-wz-border bg-wz-surface2 px-3 py-1 text-[12px] text-wz-muted">
            <span className="h-1.5 w-1.5 rounded-full bg-wz-accent shadow-[0_0_8px_var(--wz-accent)]" />
            Verifiable builds inside Nillion nilCC TEEs
          </span>
        </motion.div>

        {/* Headline */}
        <motion.h1
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, delay: 0.05 }}
          className="text-balance text-center text-5xl font-semibold tracking-tightest text-wz-fg md:text-6xl lg:text-7xl"
        >
          Permanent web hosting,
          <br />
          settled on{" "}
          <span className="relative inline-block">
            <span className="text-wz-accent">Solana</span>
            <span className="absolute -bottom-1 left-0 right-0 h-px bg-gradient-to-r from-transparent via-wz-accent/60 to-transparent" />
          </span>
          .
        </motion.h1>

        {/* Subhead */}
        <motion.p
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, delay: 0.1 }}
          className="text-pretty mx-auto mt-6 max-w-2xl text-center text-[17px] leading-relaxed text-wz-muted"
        >
          WebZen builds your site inside a confidential nilCC enclave, pins the
          output to Arweave through Irys, and records the deployment on-chain.
          One transaction. No servers. No takedowns.
        </motion.p>

        {/* CTAs */}
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, delay: 0.15 }}
          className="mt-10 flex flex-col items-center justify-center gap-3 sm:flex-row"
        >
          <Link
            href="/deploy"
            className="group inline-flex h-11 items-center gap-2 rounded-lg bg-wz-fg px-5 text-[14px] font-medium text-wz-bg transition-colors hover:bg-white"
          >
            Start deploying
            <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
          </Link>
          <Link
            href="/dashboard"
            className="inline-flex h-11 items-center gap-2 rounded-lg border border-wz-border bg-wz-surface2 px-5 text-[14px] font-medium text-wz-fg transition-colors hover:border-wz-borderHover hover:bg-wz-surface3"
          >
            View dashboard
          </Link>
        </motion.div>

        {/* Tech badge row */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.8, delay: 0.4 }}
          className="mt-16 flex flex-wrap items-center justify-center gap-x-8 gap-y-3 text-[12px] uppercase tracking-wider text-wz-faint"
        >
          <span className="flex items-center gap-1.5">
            <Lock className="h-3.5 w-3.5" /> Nillion nilCC
          </span>
          <span className="h-3 w-px bg-wz-border" />
          <span className="flex items-center gap-1.5">
            <Database className="h-3.5 w-3.5" /> Irys · Arweave
          </span>
          <span className="h-3 w-px bg-wz-border" />
          <span className="flex items-center gap-1.5">
            <Zap className="h-3.5 w-3.5" /> Solana
          </span>
          <span className="h-3 w-px bg-wz-border" />
          <span className="flex items-center gap-1.5">
            <Globe className="h-3.5 w-3.5" /> SNS .sol domains
          </span>
        </motion.div>
      </div>
    </section>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Section: How it works
// ─────────────────────────────────────────────────────────────────────────────

function HowItWorks() {
  const ref = useRef(null);
  const inView = useInView(ref, { once: true, amount: 0.2 });

  const steps = [
    {
      n: "01",
      title: "Pay on Solana",
      body: "Sign one transaction. The program escrows the deployment fee against your project PDA — no off-chain billing, no API keys.",
      icon: Zap,
    },
    {
      n: "02",
      title: "Build in nilCC",
      body: "A Nillion confidential VM clones your repo, runs the build, and produces an attestation that the artifact came from your exact commit.",
      icon: Cpu,
    },
    {
      n: "03",
      title: "Pin via Irys",
      body: "The static output is uploaded to Arweave through Irys, returning a manifest ID that's written back to your project on-chain.",
      icon: Database,
    },
  ];

  return (
    <section ref={ref} className="border-b border-wz-border">
      <div className="mx-auto max-w-6xl px-6 py-24">
        <div className="mb-14 flex flex-col items-start justify-between gap-6 md:flex-row md:items-end">
          <div>
            <p className="mb-2 text-[12px] font-medium uppercase tracking-wider text-wz-accent">
              How it works
            </p>
            <h2 className="text-balance text-3xl font-semibold tracking-tight md:text-4xl">
              Three components.
              <br />
              <span className="text-wz-muted">One deployment pipeline.</span>
            </h2>
          </div>
          <p className="max-w-md text-[15px] leading-relaxed text-wz-muted">
            Every deployment is reproducible from the on-chain record. Anyone
            can verify the build came from the commit you signed for.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-px overflow-hidden rounded-xl border border-wz-border bg-wz-border md:grid-cols-3">
          {steps.map((step, i) => {
            const Icon = step.icon;
            return (
              <motion.div
                key={step.n}
                initial={{ opacity: 0, y: 16 }}
                animate={inView ? { opacity: 1, y: 0 } : {}}
                transition={{ duration: 0.5, delay: i * 0.1 }}
                className="group relative bg-wz-surface p-8 transition-colors hover:bg-wz-surface2"
              >
                <div className="mb-6 flex items-center justify-between">
                  <span className="wz-mono text-[12px] text-wz-faint">{step.n}</span>
                  <div className="flex h-8 w-8 items-center justify-center rounded-md border border-wz-border bg-wz-surface2 text-wz-muted transition-colors group-hover:border-wz-accent/40 group-hover:text-wz-accent">
                    <Icon className="h-4 w-4" />
                  </div>
                </div>
                <h3 className="mb-2 text-[17px] font-semibold text-wz-fg">
                  {step.title}
                </h3>
                <p className="text-[14px] leading-relaxed text-wz-muted">
                  {step.body}
                </p>
              </motion.div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Section: Features
// ─────────────────────────────────────────────────────────────────────────────

function Features() {
  const features = [
    {
      icon: ShieldCheck,
      title: "Tamper-evident builds",
      body: "Every build runs in a Nillion nilCC TEE that returns a remote attestation. The hash of your output is provable, not just trusted.",
    },
    {
      icon: Database,
      title: "Permanent storage",
      body: "Static output is uploaded to Arweave through Irys. Your site stays online for as long as the network exists — no monthly bills.",
    },
    {
      icon: GitBranch,
      title: "Git-native flow",
      body: "Point WebZen at any public GitHub repo. Specify branch and commit, or pin to HEAD. Re-deploy with a single click.",
    },
    {
      icon: Globe,
      title: ".sol domains, native",
      body: "Project keys are derived from your SNS domain. The on-chain record links the domain, the commit, and the manifest ID.",
    },
    {
      icon: Lock,
      title: "No private keys leave you",
      body: "All payments are signed by your wallet. WebZen never custodies funds and cannot deploy on your behalf.",
    },
    {
      icon: Zap,
      title: "Fast settlement",
      body: "5 USDC, paid once, on Solana. The fee is bound to a project PDA, so a refund path is enforceable on-chain.",
    },
  ];

  return (
    <section className="border-b border-wz-border">
      <div className="mx-auto max-w-6xl px-6 py-24">
        <div className="mb-14 max-w-2xl">
          <p className="mb-2 text-[12px] font-medium uppercase tracking-wider text-wz-accent">
            Why WebZen
          </p>
          <h2 className="text-balance text-3xl font-semibold tracking-tight md:text-4xl">
            Hosting you can <span className="text-wz-muted">audit, not just trust.</span>
          </h2>
        </div>

        <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
          {features.map((f) => {
            const Icon = f.icon;
            return (
              <div
                key={f.title}
                className="group rounded-xl border border-wz-border bg-wz-surface p-6 transition-colors hover:border-wz-borderHover hover:bg-wz-surface2"
              >
                <div className="mb-4 flex h-9 w-9 items-center justify-center rounded-md border border-wz-border bg-wz-surface2 text-wz-muted transition-colors group-hover:border-wz-accent/40 group-hover:text-wz-accent">
                  <Icon className="h-4 w-4" />
                </div>
                <h3 className="mb-2 text-[15px] font-semibold text-wz-fg">
                  {f.title}
                </h3>
                <p className="text-[14px] leading-relaxed text-wz-muted">
                  {f.body}
                </p>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Section: Pricing / fee
// ─────────────────────────────────────────────────────────────────────────────

function Pricing() {
  const includes = [
    "Verifiable build attestation from nilCC",
    "Permanent Arweave storage via Irys",
    "On-chain deployment record on Solana",
    "Custom .sol domain binding",
    "Unlimited re-deploys (each pays the fee)",
    "Public, anyone-can-verify manifest",
  ];

  return (
    <section className="border-b border-wz-border">
      <div className="mx-auto max-w-6xl px-6 py-24">
        <div className="grid grid-cols-1 gap-px overflow-hidden rounded-xl border border-wz-border bg-wz-border lg:grid-cols-2">
          {/* Left — copy */}
          <div className="bg-wz-surface p-10 lg:p-14">
            <p className="mb-2 text-[12px] font-medium uppercase tracking-wider text-wz-accent">
              Pricing
            </p>
            <h2 className="text-balance text-3xl font-semibold tracking-tight md:text-4xl">
              One flat fee. <br />
              <span className="text-wz-muted">No tiers, no seats.</span>
            </h2>
            <p className="mt-4 max-w-md text-[15px] leading-relaxed text-wz-muted">
              Deployments cost a fixed amount in USDC, paid on Solana. The fee
              covers the TEE compute time, the Irys bundle, and the on-chain
              record.
            </p>
            <Link
              href="/deploy"
              className="mt-8 inline-flex h-11 items-center gap-2 rounded-lg bg-wz-fg px-5 text-[14px] font-medium text-wz-bg transition-colors hover:bg-white"
            >
              Deploy a project
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>

          {/* Right — fee card */}
          <div className="bg-wz-surface2 p-10 lg:p-14">
            <div className="flex items-baseline gap-2">
              <span className="text-6xl font-semibold tracking-tight text-wz-fg">
                5
              </span>
              <span className="text-2xl font-semibold text-wz-muted">USDC</span>
              <span className="ml-2 text-[13px] text-wz-dim">/ deployment</span>
            </div>
            <div className="mt-2 text-[12px] text-wz-faint">
              Settled on Solana · Devnet during beta
            </div>

            <div className="my-6 wz-divider" />

            <ul className="space-y-3">
              {includes.map((item) => (
                <li key={item} className="flex items-start gap-2.5 text-[14px] text-wz-muted">
                  <Check className="mt-0.5 h-4 w-4 flex-shrink-0 text-wz-accent" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Section: CTA
// ─────────────────────────────────────────────────────────────────────────────

function CTA() {
  return (
    <section className="relative overflow-hidden border-b border-wz-border">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_50%_50%_at_50%_50%,rgba(16,185,129,0.08),transparent_70%)]" />
      <div className="mx-auto max-w-3xl px-6 py-24 text-center">
        <h2 className="text-balance text-4xl font-semibold tracking-tight md:text-5xl">
          Ship your first verifiable deployment.
        </h2>
        <p className="mx-auto mt-4 max-w-xl text-[15px] leading-relaxed text-wz-muted">
          Connect a wallet, point at a repo, sign one transaction. WebZen does
          the rest in under a minute.
        </p>
        <div className="mt-8 flex justify-center gap-3">
          <Link
            href="/deploy"
            className="group inline-flex h-11 items-center gap-2 rounded-lg bg-wz-fg px-5 text-[14px] font-medium text-wz-bg transition-colors hover:bg-white"
          >
            Deploy now
            <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
          </Link>
          <a
            href="https://github.com"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-11 items-center gap-2 rounded-lg border border-wz-border bg-wz-surface2 px-5 text-[14px] font-medium text-wz-fg transition-colors hover:border-wz-borderHover hover:bg-wz-surface3"
          >
            <Github className="h-4 w-4" />
            Source
            <ArrowUpRight className="h-3.5 w-3.5 text-wz-dim" />
          </a>
        </div>
      </div>
    </section>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Section: Footer
// ─────────────────────────────────────────────────────────────────────────────

function Footer() {
  const links = [
    {
      heading: "Product",
      items: ["Deploy", "Dashboard", "nilCC Lab", "Pricing"],
    },
    {
      heading: "Stack",
      items: ["Nillion nilCC", "Irys", "Arweave", "Solana"],
    },
    {
      heading: "Resources",
      items: ["Documentation", "Status", "Changelog", "Brand"],
    },
  ];

  return (
    <footer className="bg-wz-surface">
      <div className="mx-auto max-w-6xl px-6 py-16">
        <div className="grid grid-cols-2 gap-10 md:grid-cols-4">
          <div className="col-span-2">
            <div className="flex items-center gap-2">
              <div className="flex h-7 w-7 items-center justify-center rounded-md bg-wz-accent/12 ring-1 ring-wz-accent/30">
                <span className="text-[13px] font-bold text-wz-accent">W</span>
              </div>
              <span className="text-[15px] font-semibold tracking-tight">
                Web<span className="text-wz-accent">Zen</span>
              </span>
            </div>
            <p className="mt-4 max-w-xs text-[13px] leading-relaxed text-wz-muted">
              Permanent, verifiable web hosting. Built in nilCC, stored on
              Arweave via Irys, settled on Solana.
            </p>
          </div>

          {links.map((group) => (
            <div key={group.heading}>
              <h4 className="mb-4 text-[11px] font-medium uppercase tracking-wider text-wz-faint">
                {group.heading}
              </h4>
              <ul className="space-y-2.5">
                {group.items.map((item) => (
                  <li key={item}>
                    <a
                      href="#"
                      className="text-[13px] text-wz-muted transition-colors hover:text-wz-fg"
                    >
                      {item}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="mt-12 flex flex-col items-start justify-between gap-3 border-t border-wz-border pt-6 text-[12px] text-wz-faint sm:flex-row sm:items-center">
          <span suppressHydrationWarning>
            © {new Date().getFullYear()} WebZen. All rights reserved.
          </span>
          <span className="wz-mono">Devnet · v1.0.0</span>
        </div>
      </div>
    </footer>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Page
// ─────────────────────────────────────────────────────────────────────────────

export default function LandingPage() {
  return (
    <div className="min-h-screen bg-wz-bg">
      <Hero />
      <HowItWorks />
      <Features />
      <Pricing />
      <CTA />
      <Footer />
    </div>
  );
}
