import { createHash } from "node:crypto";
import { MESSAGE_PQ_DOMAIN, messagePqSignBytes, pqKeyFromSeed, pqSign, pqVerify } from "@qorechain/qoresign";

/**
 * The bot's own QoreSign key, used to sign the `/check` reports it serves so anyone can prove a
 * score card really came from QoreWatch. The signature is a FIPS-204 ML-DSA-87 signature over
 * QoreSign's domain-separated message bytes; the bot never signs with, or sees, a user's key.
 */
export interface ReportSigner {
  /** Base64 ML-DSA-87 public key that verifies this bot's report signatures. */
  readonly publicKeyB64: string;
  /** Short hex fingerprint of the public key, for display and logs (not a secret). */
  readonly fingerprint: string;
  readonly chainId: string;
  /** The QoreSign message domain the signature is bound to. */
  readonly domain: string;
  /** Base64 ML-DSA-87 signature over the canonical report. */
  sign(canonical: string): string;
}

/** A short, stable fingerprint of a public key: first 8 bytes of sha256, hex. */
export function keyFingerprint(publicKey: Uint8Array): string {
  return createHash("sha256").update(publicKey).digest("hex").slice(0, 16);
}

/**
 * Build the bot's report signer from a 32-byte seed (base64), e.g. `QORESIGN_SEED`. Returns
 * undefined when no seed is set, so report signing is simply off. The secret key is derived in
 * memory and never logged or printed.
 */
export function createReportSigner(seedB64: string | undefined, chainId: string): ReportSigner | undefined {
  if (!seedB64) return undefined;
  const seed = new Uint8Array(Buffer.from(seedB64, "base64"));
  const key = pqKeyFromSeed(seed);
  return {
    publicKeyB64: Buffer.from(key.publicKey).toString("base64"),
    fingerprint: keyFingerprint(key.publicKey),
    chainId,
    domain: MESSAGE_PQ_DOMAIN,
    sign(canonical: string): string {
      return Buffer.from(pqSign(key.secretKey, messagePqSignBytes(chainId, canonical))).toString("base64");
    },
  };
}

/**
 * Verify a report signature against the bot's published public key. Pure, never throws: returns
 * false for any malformed input or a signature that does not match.
 */
export function verifyReportSignature(canonical: string, signatureB64: string, publicKeyB64: string, chainId: string): boolean {
  try {
    const pub = new Uint8Array(Buffer.from(publicKeyB64, "base64"));
    const sig = new Uint8Array(Buffer.from(signatureB64, "base64"));
    return pqVerify(pub, messagePqSignBytes(chainId, canonical), sig);
  } catch {
    return false;
  }
}
