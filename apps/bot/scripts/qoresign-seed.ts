/**
 * Generate a QoreSign signing seed for the bot's /check report signatures.
 *
 *   pnpm --filter @qorewatch/bot qoresign:seed [chainId]
 *
 * Put the printed QORESIGN_SEED in apps/bot/.env (or /etc/qorewatch/bot.env on the server). It is a
 * secret — never commit or share it. The public key it prints is safe to publish; it is also served
 * at /pubkey and included with every signed /check report so anyone can verify one.
 */
import { randomBytes } from "node:crypto";
import { createReportSigner } from "../src/reportsign.js";

const chainId = process.argv[2] ?? "qorechain-diana";
const seed = randomBytes(32).toString("base64");
const signer = createReportSigner(seed, chainId);

console.log(`QORESIGN_SEED=${seed}`);
console.log("");
console.log(`# ^ secret: put this in apps/bot/.env, never commit it (chainId ${chainId})`);
console.log(`# public key fingerprint: ${signer?.fingerprint}`);
console.log(`# public key (base64, shareable): ${signer?.publicKeyB64}`);
