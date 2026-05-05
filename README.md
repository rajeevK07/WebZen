<div align="center">

# WebZen

**Deploy any GitHub repo to a `.sol` domain — built confidentially inside a TEE, hosted permanently on Arweave.**

[![Solana Devnet](https://img.shields.io/badge/Solana-Devnet-9945FF?logo=solana&logoColor=white)](https://explorer.solana.com/address/EKMYKZmrb64Lw98k8DP4Z8GbyTvxQdo3xq13qB5VDvL6?cluster=devnet)
[![Nillion nilCC](https://img.shields.io/badge/Nillion-nilCC%20TEE-00C2FF)](https://nillion.com)
[![Arweave via Irys](https://img.shields.io/badge/Storage-Irys%20%2F%20Arweave-222)](https://irys.xyz)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](#license)

</div>

---

## What is WebZen?

WebZen turns any GitHub repository into a permanently-hosted website on a Solana Name Service `.sol` domain — **without ever exposing your source code, secrets, or signing keys to a centralised server**.

Connect your wallet, link a `.sol` domain to a repo, and pay **5 USDC**. Behind the scenes:

1. A Nillion **nilCC** Trusted Execution Environment (AMD SEV-SNP attested) clones your repo and builds it
2. The static output is uploaded to **Irys / Arweave** — permanent, immutable, censorship-resistant
3. The Solana program updates your domain's `ARWEAVE_RECORD` so `yourname.sol` resolves to the new build

Trustless. Deterministic. Permanent.

---

## Why WebZen

| The problem with Web2 hosting | How WebZen fixes it |
| --- | --- |
| Vercel / Netlify can deplatform you | Builds run inside attested TEEs; output lives on Arweave forever |
| CI pipelines see your `.env` secrets in plaintext | Secrets are decrypted **only** inside the nilCC enclave |
| Domains are owned by registrars, revocable | `.sol` domains are SPL NFTs — owned by your wallet |
| One bad deploy can break the whole site | Every build is permanently retrievable from Arweave |
| You trust the build server not to backdoor you | TEE attestation proves the exact image that ran |

---

## Architecture

```mermaid
flowchart LR
    User([User Wallet])
    UI[Next.js Frontend]
    Program[Solana Program<br/>webzen]
    Treasury[(Treasury<br/>USDC ATA)]
    Watcher[Backend<br/>Watcher / API]
    nilCC[Nillion nilCC TEE<br/>AMD SEV-SNP]
    Irys[(Irys / Arweave)]
    SNS[Bonfida SNS<br/>.sol Records]
    Visitor([Visitor])

    User -->|1. payForDeployment + 5 USDC| UI
    UI --> Program
    Program --> Treasury
    Program -.->|2. emit DeploymentTriggered| Watcher
    Watcher -->|3. provision attested workload| nilCC
    nilCC -->|4. clone repo, build, upload| Irys
    nilCC -->|5. updateDeploymentHash| Program
    Program -.->|6. CPI update_record| SNS
    Visitor -->|7. resolve yourname.sol| SNS
    SNS -->|points to irys hash| Irys
    Irys -->|serves static site| Visitor
```

### End-to-end deployment flow

```mermaid
sequenceDiagram
    autonumber
    actor U as User
    participant F as Frontend
    participant P as Webzen Program
    participant W as Watcher / API
    participant T as nilCC TEE
    participant I as Irys
    participant S as SNS

    U->>F: Connect wallet, link repo + .sol domain
    F->>P: initializeProject(domain, repo, branch)
    P-->>F: ProjectState PDA created
    U->>F: Click "Deploy"
    F->>P: payForDeployment(commit) [+5 USDC]
    P->>P: status = Building
    P-->>W: emit DeploymentTriggered
    W->>T: create workload (attested image)
    T->>T: clone + inject sealed secrets
    T->>T: pnpm build / next build
    T->>I: upload static output
    I-->>T: manifest tx id
    T->>P: updateDeploymentHash(irys_tx)
    P->>S: CPI update_record(ARWEAVE)
    P->>P: status = Live
    P-->>F: emit DeploymentComplete
    F-->>U: site live at yourname.sol
```

### Trust boundary

```mermaid
flowchart TB
    subgraph Trusted["Trusted by protocol"]
        Chain[On-chain program logic]
        TEEAttest[nilCC TEE attestation<br/>AMD SEV-SNP]
    end
    subgraph Untrusted["NOT trusted"]
        FE[Frontend code]
        Wat[Watcher infrastructure]
        Maint[Protocol maintainers]
        Host[Cloud provider hosting nilCC]
    end
    Trusted -->|may write| Result[ProjectState on-chain]
    Untrusted -.->|cannot forge| Result
```

- The program only accepts `updateDeploymentHash` from the **registered backend signer**, whose key lives **exclusively inside the attested nilCC enclave**.
- Frontend, watcher, maintainers, and cloud providers are untrusted — they can trigger builds but cannot fabricate deployment hashes or steal secrets.
- Once written, an Arweave manifest is permanent — no one can retract or rewrite history.

---

## Tech stack

| Layer | Tech |
| --- | --- |
| Smart contract | Anchor 0.30 / Rust (Solana SBF) |
| Frontend | Next.js 15 · React 19 · Tailwind · Framer Motion |
| Wallet integration | `@solana/wallet-adapter-*` |
| Confidential compute | Nillion **nilCC** (AMD SEV-SNP TEE) |
| Permanent storage | Irys SDK → Arweave |
| Domain layer | Bonfida SPL Name Service (`@bonfida/spl-name-service`) |
| Payment token | Devnet USDC |

---

## Live devnet deployment

| | |
| --- | --- |
| **Program ID** | `EKMYKZmrb64Lw98k8DP4Z8GbyTvxQdo3xq13qB5VDvL6` |
| **Platform PDA** | `6fuG9aEVoAcqTMHpg8nJMUJTj5VBHjdsVxCzhsKS38fC` |
| **Cluster** | Solana Devnet |
| **Deployment fee** | 5 USDC |
| **USDC mint (devnet)** | `4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU` |

[View program on Solana Explorer →](https://explorer.solana.com/address/EKMYKZmrb64Lw98k8DP4Z8GbyTvxQdo3xq13qB5VDvL6?cluster=devnet)

---

## Quickstart

### 1. Clone and install

```bash
git clone https://github.com/rajeevK07/WebZen.git
cd WebZen
pnpm install
```

### 2. Configure your environment

```bash
cp .env.example .env.local
```

Fill in the placeholders. Required:

```env
NEXT_PUBLIC_SOLANA_RPC_URL=https://api.devnet.solana.com
NILCC_API_KEY=<your_nilcc_api_key>
NILCC_API_URL=https://nilcc-api.sandbox.app-cluster.sandbox.nilogy.xyz
BACKEND_SIGNER_KEY=<base58_of_deploy_wallet>
IRYS_WALLET_KEY=<base58_of_irys_funded_wallet>
NEXT_PUBLIC_TREASURY_WALLET=<your_treasury_wallet>
```

> Never commit `.env.local`. The included `.gitignore` already excludes it.

### 3. Run the dev server

```bash
pnpm dev
```

Open <http://localhost:3000> with a wallet that holds devnet SOL + devnet USDC. Get devnet USDC from the [Circle faucet](https://faucet.circle.com/).

### 4. Run the on-chain event watcher (optional, for self-hosted backend)

```bash
pnpm watcher
```

### 5. Build and deploy the Anchor program (optional)

```bash
pnpm anchor:build
pnpm anchor:deploy
```

---

## Repository layout

```
WebZen/
├── app/                       # Next.js App Router pages
│   ├── api/deploy/            # SSE endpoint that drives nilCC builds
│   ├── api/test-nilcc/        # Diagnostics for nilCC connectivity
│   ├── dashboard/             # Project dashboard UI
│   └── deploy/                # Deploy wizard UI
├── components/                # Sidebar, wallet provider, ...
├── lib/
│   ├── arweave.ts             # Arweave / Irys helpers
│   ├── builder.ts             # Build orchestration glue
│   ├── irys.ts                # Irys upload client
│   ├── server/
│   │   └── nilcc-client.ts    # Server-side nilCC API wrapper
│   ├── watcher.ts             # On-chain event listener
│   └── webzen_idl.json        # Anchor IDL
├── nilcc/                     # nilCC builder image
│   ├── Dockerfile             # The TEE-attested build container
│   ├── docker-compose.yml
│   ├── build_and_upload.sh
│   └── uploader/              # Node uploader: clone -> build -> Irys
├── programs/
│   └── webzen/                # Anchor program (current)
│       ├── Cargo.toml
│       └── src/lib.rs
└── scripts/                   # init-platform, fix-idl, discriminator helpers
```

---

## Program reference

### Instructions

| Instruction | Caller | Purpose |
| --- | --- | --- |
| `initializePlatform(fee, signer)` | Protocol authority | Bootstrap global config (one-shot) |
| `initializeProject(domain, repo, name, branch)` | User | Register a project + link `.sol` domain |
| `payForDeployment(commit)` | User | Pay 5 USDC -> emits `DeploymentTriggered` |
| `updateDeploymentHash(irys_tx, commit, duration)` | Backend signer (TEE) | Store Irys hash + CPI to update SNS record |
| `markDeploymentFailed(error)` | Backend signer (TEE) | Reset status to `Idle` on build failure |
| `updateProjectConfig(repo?, branch?, name?)` | User | Edit project metadata |
| `updatePlatformConfig(fee?, signer?)` | Protocol authority | Adjust fee / rotate backend signer |

### State

```rust
pub enum DeploymentStatus { Idle, Building, Live, Failed }

pub struct PlatformConfig {
    authority: Pubkey,
    backend_signer: Pubkey,   // TEE-resident wallet allowed to write Irys hashes
    treasury: Pubkey,
    deployment_fee: u64,
    total_deployments: u64,
    total_revenue: u64,
}

pub struct ProjectState {
    owner: Pubkey,
    domain_name: String,         // e.g. "myapp.sol"
    github_repo_url: String,
    project_name: String,
    branch: String,
    latest_irys_hash: String,
    latest_commit: String,
    deployment_count: u64,
    status: DeploymentStatus,
    created_at: i64,
    updated_at: i64,
}
```

### Events

`ProjectInitialized` · `DeploymentTriggered` · `DeploymentComplete` · `DeploymentFailed`

`DeploymentTriggered` carries everything the off-chain watcher needs (`github_repo_url`, `branch`, `commit_hash`, `deployment_nonce`) — no separate DB lookup required.

### State machine

```mermaid
stateDiagram-v2
    [*] --> Idle: initializeProject
    Idle --> Building: payForDeployment
    Building --> Live: updateDeploymentHash
    Building --> Failed: markDeploymentFailed
    Live --> Building: payForDeployment (redeploy)
    Failed --> Building: payForDeployment (retry)
```

---

## Roadmap

- [x] Devnet program live (`EKMY…VDvL6`)
- [x] nilCC TEE builder pipeline
- [x] Irys upload + on-chain hash storage
- [x] SNS `ARWEAVE_RECORD` CPI scaffold
- [ ] Mainnet deployment
- [ ] Custom build commands (Vite, Astro, plain static)
- [ ] Per-project secret vaults via nilDB
- [ ] Subscription billing + auto-renewing domains
- [ ] Public block explorer for deployments

---

## License

MIT
