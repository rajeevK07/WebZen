// @ts-nocheck
import * as anchor from "@coral-xyz/anchor";
import { PublicKey, Keypair } from "@solana/web3.js";
import fs from "fs";

async function main() {
  const provider = anchor.AnchorProvider.env();
  anchor.setProvider(provider);
  const idlString = fs.readFileSync('lib/webzen_idl.json', 'utf8');
  const idl = JSON.parse(idlString);
  delete idl.events; // Bypass Anchor 0.30 BorshEventCoder parsing bugs
  const programId = new PublicKey("EKMYKZmrb64Lw98k8DP4Z8GbyTvxQdo3xq13qB5VDvL6");
  const program = new anchor.Program(idl, provider);
  
  const [platformConfigPda] = PublicKey.findProgramAddressSync(
    [Buffer.from("platform_config")],
    programId
  );
  console.log("Platform Config PDA:", platformConfigPda.toBase58());

  try {
    const acc = await program.account.platformConfig.fetch(platformConfigPda);
    console.log("Already initialized!");
    return;
  } catch (e) {
    console.log("Not initialized, initializing now...");
  }

  // Using arbitrary wallet as backend signer for devnet mock
  const backendSigner = Keypair.generate().publicKey;
  const BN = anchor.BN || anchor.default.BN;
  const deploymentFee = new BN(5000000); // 5 USDC

  const tx = await program.methods
    .initializePlatform(deploymentFee, backendSigner)
    .accounts({
      platformConfig: platformConfigPda,
      authority: provider.wallet.publicKey,
      treasury: provider.wallet.publicKey, // For testing, treasury is just deployer
      systemProgram: anchor.web3.SystemProgram.programId,
    })
    .rpc();

  console.log("Initialized platform successfully!");
  console.log("Tx signature:", tx);
}

main().catch(console.error);
