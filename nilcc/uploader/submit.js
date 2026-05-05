#!/usr/bin/env node
// submit.js — Calls updateDeploymentHash on the Webzen Solana program
// Signed by the BACKEND_SIGNER_KEY (sealed env var inside the nilCC TEE).
//
// Usage:
//   node submit.js \
//     --program <PROGRAM_ID> \
//     --project <PROJECT_PDA> \
//     --irys-id <MANIFEST_ID> \
//     --commit <COMMIT_HASH> \
//     --duration <BUILD_SECONDS> \
//     --domain <DOMAIN_NAME> \
//     --rpc <RPC_URL>

import { Connection, Keypair, PublicKey, SystemProgram } from "@solana/web3.js";
import * as anchor from "@coral-xyz/anchor";
import bs58 from "bs58";
import minimist from "minimist";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const argv = minimist(process.argv.slice(2), { string: ["_"] });

const PROGRAM_ID = argv["program"] || process.env.WEBZEN_PROGRAM_ID;
const PROJECT_PDA = argv["project"];
const IRYS_ID = argv["irys-id"];
const COMMIT_HASH = argv["commit"] || "HEAD";
const BUILD_DURATION = BigInt(argv["duration"] || "0");
const DOMAIN_NAME = argv["domain"];
const RPC_URL = argv["rpc"] || process.env.SOLANA_RPC || "https://api.devnet.solana.com";
const BACKEND_SIGNER_KEY = process.env.BACKEND_SIGNER_KEY;

// Validate inputs
const missing = [];
if (!PROGRAM_ID) missing.push("--program / WEBZEN_PROGRAM_ID");
if (!PROJECT_PDA) missing.push("--project");
if (!IRYS_ID) missing.push("--irys-id");
if (!DOMAIN_NAME) missing.push("--domain");
if (!BACKEND_SIGNER_KEY) missing.push("BACKEND_SIGNER_KEY env var");

if (missing.length > 0) {
  console.error("ERROR: Missing required arguments:", missing.join(", "));
  process.exit(1);
}

// SNS program (used for domain record CPI)
const SNS_PROGRAM_ID = new PublicKey("namesLPaSamrNAqMqZk89cqSFCBiq9rhMmCRhUij2Hb");

// Derive the SNS name record PDA for the domain
// SNS stores: sha256("\x00" + name_without_tld) as seeds
import { createHash } from "crypto";

function deriveSnsNameRecord(domainName) {
  // Strip .sol suffix
  const name = domainName.replace(/\.sol$/, "").toLowerCase();
  // Hash: sha256( "\x00" + name )
  const hash = createHash("sha256")
    .update(Buffer.concat([Buffer.from([0x00]), Buffer.from(name)]))
    .digest();
  const [pda] = PublicKey.findProgramAddressSync([hash], SNS_PROGRAM_ID);
  return pda;
}

// Decode backend signer keypair (base58 or JSON array)
function loadKeypair(raw) {
  try {
    // Try base58
    const decoded = bs58.decode(raw);
    return Keypair.fromSecretKey(decoded);
  } catch {
    // Try JSON uint8 array
    const arr = JSON.parse(raw);
    return Keypair.fromSecretKey(Uint8Array.from(arr));
  }
}

async function main() {
  const connection = new Connection(RPC_URL, "confirmed");
  const signerKeypair = loadKeypair(BACKEND_SIGNER_KEY);

  console.log(`[Submit] Program    : ${PROGRAM_ID}`);
  console.log(`[Submit] Project PDA: ${PROJECT_PDA}`);
  console.log(`[Submit] Irys ID    : ${IRYS_ID}`);
  console.log(`[Submit] Commit     : ${COMMIT_HASH}`);
  console.log(`[Submit] Duration   : ${BUILD_DURATION}s`);
  console.log(`[Submit] Domain     : ${DOMAIN_NAME}`);
  console.log(`[Submit] Signer     : ${signerKeypair.publicKey.toBase58()}`);

  // Load IDL
  const idlPath = path.join(__dirname, "webzen_idl.json");
  if (!fs.existsSync(idlPath)) {
    console.error("[Submit] ERROR: webzen_idl.json not found at", idlPath);
    process.exit(1);
  }
  const idl = JSON.parse(fs.readFileSync(idlPath, "utf8"));

  // Build anchor provider (no wallet needed — signer signs directly)
  const wallet = new anchor.Wallet(signerKeypair);
  const provider = new anchor.AnchorProvider(connection, wallet, {
    commitment: "confirmed",
    preflightCommitment: "confirmed",
  });
  const program = new anchor.Program(idl, provider);

  const projectPda = new PublicKey(PROJECT_PDA);
  const programId = new PublicKey(PROGRAM_ID);

  // Derive platformConfig PDA
  const [platformConfigPda] = PublicKey.findProgramAddressSync(
    [Buffer.from("platform_config")],
    programId
  );

  // Derive SNS name record
  const snsNameRecord = deriveSnsNameRecord(DOMAIN_NAME);

  console.log(`[Submit] PlatformConfig: ${platformConfigPda.toBase58()}`);
  console.log(`[Submit] SNS record   : ${snsNameRecord.toBase58()}`);
  console.log(`[Submit] Calling updateDeploymentHash...`);

  const tx = await program.methods
    .updateDeploymentHash(
      IRYS_ID,
      COMMIT_HASH,
      new anchor.BN(BUILD_DURATION.toString())
    )
    .accounts({
      project: projectPda,
      platformConfig: platformConfigPda,
      backendSigner: signerKeypair.publicKey,
      snsNameRecord: snsNameRecord,
      snsProgram: SNS_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    })
    .signers([signerKeypair])
    .rpc();

  console.log(`[Submit] ✅ updateDeploymentHash confirmed!`);
  console.log(`[Submit]    Tx: ${tx}`);
  console.log(`[Submit]    Explorer: https://explorer.solana.com/tx/${tx}?cluster=devnet`);
}

main().catch((err) => {
  console.error("[Submit] FATAL:", err.message || err);
  process.exit(1);
});
