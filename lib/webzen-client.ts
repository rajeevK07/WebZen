/**
 * Webzen Anchor Client
 *
 * Type-safe TypeScript client for the Webzen Anchor program.
 * Used by both the Next.js frontend AND the backend watcher.
 *
 * Usage (frontend):
 *   const client = new WebzenClient(connection, wallet.adapter);
 *   await client.initializeProject({ domainName: "myapp.sol", ... });
 *   await client.payForDeployment({ projectPda, commitHash: "abc123" });
 *
 * Usage (backend):
 *   const client = new WebzenClient(connection, backendKeypair);
 *   await client.updateDeploymentHash({ projectPda, irysId, commitHash, duration });
 */

import {
  Connection,
  Keypair,
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
} from "@solana/web3.js";
import {
  Program,
  AnchorProvider,
  Wallet,
  BN,
  web3,
} from "@coral-xyz/anchor";
import {
  TOKEN_PROGRAM_ID,
  getAssociatedTokenAddress,
  createAssociatedTokenAccountInstruction,
  getAccount,
} from "@solana/spl-token";
import * as idl from "./webzen_idl.json";

// ─────────────────────────────────────────────────────────────────────────────
// CONSTANTS
// ─────────────────────────────────────────────────────────────────────────────

export const WEBZEN_PROGRAM_ID = new PublicKey(
  process.env.NEXT_PUBLIC_WEBZEN_PROGRAM_ID ??
  "EKMYKZmrb64Lw98k8DP4Z8GbyTvxQdo3xq13qB5VDvL6"
);

// Devnet USDC mint (Circle's official devnet USDC)
export const USDC_MINT = new PublicKey(
  process.env.NEXT_PUBLIC_USDC_MINT ??
  "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU"
);

export const SNS_PROGRAM_ID = new PublicKey(
  "namesLPneVptA9Z5rqUDD9tMTWEJwofgaYwp8cawRkX"
);

// ─────────────────────────────────────────────────────────────────────────────
// PDA DERIVATION
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Derives the Project PDA for a given owner + domain name.
 * Must match the seeds in the Anchor program:
 *   seeds = [b"project", owner.key(), sha256(domain_name)]
 */
export async function deriveProjectPda(
  owner: PublicKey,
  domainName: string,
  programId: PublicKey = WEBZEN_PROGRAM_ID
): Promise<[PublicKey, number]> {
  const domainHash = await hashDomain(domainName);
  return PublicKey.findProgramAddressSync(
    [Buffer.from("project"), owner.toBuffer(), domainHash],
    programId
  );
}

/** Derives the global PlatformConfig PDA */
export function derivePlatformConfigPda(
  programId: PublicKey = WEBZEN_PROGRAM_ID
): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("platform_config")],
    programId
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// TYPES
// ─────────────────────────────────────────────────────────────────────────────

export interface ProjectState {
  owner: PublicKey;
  domainName: string;
  githubRepoUrl: string;
  projectName: string;
  branch: string;
  latestIrysHash: string;
  latestCommit: string;
  deploymentCount: BN;
  status: { idle: {} } | { building: {} } | { live: {} } | { failed: {} };
  createdAt: BN;
  updatedAt: BN;
  bump: number;
}

export interface PlatformConfig {
  authority: PublicKey;
  backendSigner: PublicKey;
  treasury: PublicKey;
  deploymentFee: BN;
  totalDeployments: BN;
  totalRevenue: BN;
  bump: number;
}

export interface InitializeProjectArgs {
  domainName: string;
  githubRepoUrl: string;
  projectName: string;
  branch?: string;
}

export interface PayForDeploymentArgs {
  projectPda: PublicKey;
  commitHash: string;
  userUsdcAta?: PublicKey;  // auto-derived if not provided
}

export interface UpdateDeploymentHashArgs {
  projectPda: PublicKey;
  irysTransactionId: string;
  commitHash: string;
  buildDurationSecs: number;
  snsNameRecord: PublicKey;
}

// ─────────────────────────────────────────────────────────────────────────────
// CLIENT CLASS
// ─────────────────────────────────────────────────────────────────────────────

export class WebzenClient {
  public connection: Connection;
  public program: Program;
  public provider: AnchorProvider;

  constructor(connection: Connection, wallet: any) {
    this.connection = connection;
    this.provider = new AnchorProvider(connection, wallet, {
      commitment: "confirmed",
      preflightCommitment: "confirmed",
    });
    const safeIdl = JSON.parse(JSON.stringify(idl));
    delete safeIdl.events; // Bypass Anchor 0.30 BorshEventCoder layout bugs
    this.program = new Program(safeIdl as any, this.provider);
  }

  // ── Read Methods ────────────────────────────────────────────────────────────

  /** Fetch the project state for a given PDA */
  async fetchProject(projectPda: PublicKey): Promise<ProjectState | null> {
    try {
      const account = await (this.program.account as any).projectState.fetch(projectPda);
      return account as ProjectState;
    } catch {
      return null;
    }
  }

  /** Fetch all projects owned by a wallet */
  async fetchUserProjects(owner: PublicKey): Promise<Array<{ publicKey: PublicKey; account: ProjectState }>> {
    const accounts = await (this.program.account as any).projectState.all([
      {
        memcmp: {
          offset: 8, // after discriminator
          bytes: owner.toBase58(),
        },
      },
    ]);
    return accounts as any;
  }

  /** Fetch the global platform config */
  async fetchPlatformConfig(): Promise<PlatformConfig | null> {
    const [pda] = derivePlatformConfigPda();
    try {
      return await (this.program.account as any).platformConfig.fetch(pda) as PlatformConfig;
    } catch {
      return null;
    }
  }

  // ── Write Methods ───────────────────────────────────────────────────────────

  /** Register a new project (called once per domain) */
  async initializeProject(args: InitializeProjectArgs): Promise<string> {
    const owner = this.provider.wallet.publicKey;
    const [platformConfigPda] = derivePlatformConfigPda();

    const [projectPda] = await deriveProjectPda(owner, args.domainName);

    const ix = await this.program.methods
      .initializeProject(
        args.domainName,
        args.githubRepoUrl,
        args.projectName,
        args.branch ?? "main"
      )
      .accounts({
        project: projectPda,
        platformConfig: platformConfigPda,
        owner,
        systemProgram: SystemProgram.programId,
      } as any)
      .instruction();

    // Simulate first to surface real error before wallet prompt
    const { blockhash, lastValidBlockHeight } = await this.connection.getLatestBlockhash();
    const { Transaction: Web3Tx } = await import("@solana/web3.js");
    const simTx = new Web3Tx({ feePayer: owner, blockhash, lastValidBlockHeight }).add(ix);
    const sim = await this.connection.simulateTransaction(simTx);
    if (sim.value.err) {
      const logs = sim.value.logs?.join("\n") ?? "No logs";
      throw new Error(`Transaction simulation failed:\n${logs}`);
    }

    const tx = await this.program.methods
      .initializeProject(
        args.domainName,
        args.githubRepoUrl,
        args.projectName,
        args.branch ?? "main"
      )
      .accounts({
        project: projectPda,
        platformConfig: platformConfigPda,
        owner,
        systemProgram: SystemProgram.programId,
      } as any)
      .rpc();

    return tx;
  }

  /**
   * Pay for a deployment — transfers USDC to treasury and triggers
   * the off-chain nilCC builder by emitting a DeploymentTriggered event.
   */
  async payForDeployment(args: PayForDeploymentArgs): Promise<string> {
    const payer = this.provider.wallet.publicKey;
    const [platformConfigPda] = derivePlatformConfigPda();

    // Fetch platform config to get treasury address
    const config = await this.fetchPlatformConfig();
    if (!config) throw new Error("Platform config not found");

    const treasury = config.treasury;

    // Derive ATAs
    const userUsdcAta = args.userUsdcAta ?? await getAssociatedTokenAddress(USDC_MINT, payer);
    const treasuryUsdcAta = await getAssociatedTokenAddress(USDC_MINT, treasury);

    // Fetch project to get owner
    const project = await this.fetchProject(args.projectPda);
    if (!project) throw new Error("Project not found");

    // ── Build transaction with auto-ATA creation if needed ────────────────────
    const { Transaction: Web3Tx, sendAndConfirmTransaction } = await import("@solana/web3.js");
    const preTxInstructions: TransactionInstruction[] = [];

    // Auto-create user ATA on devnet if it doesn't exist yet
    try {
      await getAccount(this.connection, userUsdcAta);
    } catch {
      preTxInstructions.push(
        createAssociatedTokenAccountInstruction(
          payer,
          userUsdcAta,
          payer,
          USDC_MINT
        )
      );
    }

    // Auto-create treasury ATA if it doesn't exist yet
    try {
      await getAccount(this.connection, treasuryUsdcAta);
    } catch {
      preTxInstructions.push(
        createAssociatedTokenAccountInstruction(
          payer,
          treasuryUsdcAta,
          treasury,
          USDC_MINT
        )
      );
    }

    const tx = await this.program.methods
      .payForDeployment(args.commitHash)
      .accounts({
        project: args.projectPda,
        platformConfig: platformConfigPda,
        userUsdcAta,
        treasuryUsdcAta,
        usdcMint: USDC_MINT,
        payer,
        owner: project.owner,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      } as any)
      .preInstructions(preTxInstructions)
      .rpc();

    return tx;
  }

  /**
   * [BACKEND ONLY] Submit the Irys hash after a successful nilCC build.
   * Requires the backend signer keypair.
   */
  async updateDeploymentHash(args: UpdateDeploymentHashArgs): Promise<string> {
    const [platformConfigPda] = derivePlatformConfigPda();
    const backendSigner = this.provider.wallet.publicKey;

    const tx = await this.program.methods
      .updateDeploymentHash(
        args.irysTransactionId,
        args.commitHash,
        new BN(args.buildDurationSecs)
      )
      .accounts({
        project: args.projectPda,
        platformConfig: platformConfigPda,
        backendSigner,
        snsNameRecord: args.snsNameRecord,
        snsProgram: SNS_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      } as any)
      .rpc();

    return tx;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// UTILITIES
// ─────────────────────────────────────────────────────────────────────────────

async function hashDomain(domain: string): Promise<Buffer> {
  if (typeof window !== "undefined" && window.crypto) {
    // Browser: use WebCrypto API
    const encoded = new TextEncoder().encode(domain);
    const hashBuffer = await window.crypto.subtle.digest("SHA-256", encoded as any);
    return Buffer.from(hashBuffer);
  } else {
    // Node.js: use crypto module
    const { createHash } = await import("crypto");
    return Buffer.from(createHash("sha256").update(domain).digest());
  }
}

/** Get the deployment status as a readable string */
export function getStatusLabel(
  status: ProjectState["status"]
): "Idle" | "Building" | "Live" | "Failed" {
  if ("idle" in status) return "Idle";
  if ("building" in status) return "Building";
  if ("live" in status) return "Live";
  if ("failed" in status) return "Failed";
  return "Idle";
}

/** Format a deployment URL from an Irys manifest ID */
export function getDeploymentUrl(irysManifestId: string): string {
  if (!irysManifestId) return "";
  return `https://gateway.irys.xyz/${irysManifestId}`;
}
