import { describe, expect, it } from "vitest";
import { createReportSigner, verifyReportSignature } from "../src/reportsign.js";
import { canonicalReport } from "../src/attest.js";

const CHAIN = "qorechain-diana";
// A fixed 32-byte seed so the derived key (and these assertions) are deterministic.
const SEED = Buffer.alloc(32, 7).toString("base64");

const report = canonicalReport({
  address: "qor1n9pxp5mw369kn4f3ylwjr7r99d36qun4du45r8",
  status: "quantum-ready",
  score: 100,
  findings: [{ id: "pq_key" }, { id: "no_exposure" }] as never,
  checkedAt: "2026-12-01T10:00:00.000Z",
});

describe("report signing (QoreSign)", () => {
  it("is off without a seed", () => {
    expect(createReportSigner(undefined, CHAIN)).toBeUndefined();
  });

  it("derives a stable key from a seed and signs a report that verifies", () => {
    const signer = createReportSigner(SEED, CHAIN)!;
    expect(signer).toBeDefined();
    expect(signer.fingerprint).toMatch(/^[0-9a-f]{16}$/);
    expect(createReportSigner(SEED, CHAIN)!.publicKeyB64).toBe(signer.publicKeyB64); // deterministic
    const sig = signer.sign(report);
    expect(verifyReportSignature(report, sig, signer.publicKeyB64, CHAIN)).toBe(true);
  });

  it("rejects a tampered report, a wrong key and a wrong chain id", () => {
    const signer = createReportSigner(SEED, CHAIN)!;
    const sig = signer.sign(report);
    expect(verifyReportSignature(report.replace("100", "50"), sig, signer.publicKeyB64, CHAIN)).toBe(false);
    const otherPub = createReportSigner(Buffer.alloc(32, 9).toString("base64"), CHAIN)!.publicKeyB64;
    expect(verifyReportSignature(report, sig, otherPub, CHAIN)).toBe(false);
    expect(verifyReportSignature(report, sig, signer.publicKeyB64, "qorechain-other")).toBe(false);
  });

  it("verifyReportSignature never throws on garbage input", () => {
    expect(verifyReportSignature(report, "!!notbase64", "x", CHAIN)).toBe(false);
  });
});
