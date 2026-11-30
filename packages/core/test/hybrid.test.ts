import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { verifyHybridSignature } from "../src/hybrid.js";

/**
 * A real hybrid-signed testnet transaction and the signer's registered ML-DSA-87 key, captured
 * from qorechain-diana (see the fixture's note). The verification is deterministic, so this is a
 * stable offline regression for closing audit lead L-1.
 */
const fx = JSON.parse(readFileSync(new URL("./fixtures/hybrid-link.json", import.meta.url), "utf8")) as {
  chainId: string;
  signer: string;
  registeredPubKey: string;
  rawTx: string;
};

/** A different, valid-length ML-DSA-87 public key (all zeros, base64) that is not the signer's. */
const WRONG_KEY = Buffer.alloc(2592).toString("base64");

/** A real classical-only transaction (no hybrid extension) for the no_ext path. */
const classicalOnlyTx = (() => {
  const f = JSON.parse(readFileSync(new URL("./fixtures/tx/ev_classical_only.json", import.meta.url), "utf8"));
  const entries = Array.isArray(f) ? f : [f];
  return entries.find((e: { tx?: string }) => e.tx)?.tx as string;
})();

describe("verifyHybridSignature", () => {
  it("accepts a real hybrid signature against the signer's registered key", () => {
    const r = verifyHybridSignature(fx.rawTx, fx.registeredPubKey, fx.chainId);
    expect(r).toEqual({ verified: true, algorithmId: 1, version: "v2" });
  });

  it("accepts the registered key passed as raw bytes too", () => {
    const bytes = new Uint8Array(Buffer.from(fx.registeredPubKey, "base64"));
    expect(verifyHybridSignature(fx.rawTx, bytes, fx.chainId).verified).toBe(true);
  });

  it("rejects the signature against a different account's key", () => {
    expect(verifyHybridSignature(fx.rawTx, WRONG_KEY, fx.chainId)).toEqual({ verified: false, reason: "bad_signature" });
  });

  it("rejects when the chain id does not match what was signed", () => {
    expect(verifyHybridSignature(fx.rawTx, fx.registeredPubKey, "qorechain-wrong").verified).toBe(false);
  });

  it("rejects a tampered transaction body", () => {
    const bytes = Buffer.from(fx.rawTx, "base64");
    bytes[15] ^= 0x01; // flip a bit inside the signed body (the first message) — not the classical signature at the tail
    expect(verifyHybridSignature(bytes.toString("base64"), fx.registeredPubKey, fx.chainId).verified).toBe(false);
  });

  it("reports no_ext for a classical-only transaction", () => {
    expect(verifyHybridSignature(classicalOnlyTx, fx.registeredPubKey, fx.chainId)).toEqual({ verified: false, reason: "no_ext" });
  });

  it("reports no_signature when the key is the wrong length", () => {
    expect(verifyHybridSignature(fx.rawTx, "AAAA", fx.chainId)).toEqual({ verified: false, reason: "no_signature" });
  });

  it("does not throw on garbage input", () => {
    expect(verifyHybridSignature("not-base64-at-all!!", fx.registeredPubKey, fx.chainId).verified).toBe(false);
  });
});
