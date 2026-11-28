import { describe, expect, it } from "vitest";
import type { TxRecord } from "@qorewatch/core";
import { makeChain, makeTools, riskFlags, TOOLS } from "../src/tools.js";

describe("QoreWatch MCP tools", () => {
  it("exposes exactly the three read-only tools, each with an object input schema", () => {
    expect(TOOLS.map((t) => t.name)).toEqual(["check_address", "recent_activity", "explain_tx"]);
    for (const t of TOOLS) {
      expect(t.inputSchema.type).toBe("object");
      expect(Array.isArray(t.inputSchema.required)).toBe(true);
      expect((t.description ?? "").length).toBeGreaterThan(20);
    }
  });

  it("flags risky events in a transaction, de-duplicated", () => {
    const tx = {
      events: [{ kind: "authz_grant" }, { kind: "authz_grant" }, { kind: "pq_key_rotated" }, { kind: "classical_only" }],
    } as unknown as TxRecord;
    const flags = riskFlags(tx);
    expect(flags.filter((f) => /permission/i.test(f))).toHaveLength(1); // the duplicate grant collapses to one
    expect(flags.some((f) => /post-quantum key/i.test(f))).toBe(true);
    expect(flags.some((f) => /classical signature/i.test(f))).toBe(true);
  });

  it("rejects input that is not an address or @handle before any network call", async () => {
    const tools = makeTools(makeChain({ QORE_NETWORK: "testnet" } as NodeJS.ProcessEnv));
    await expect(tools.checkAddress("definitely not an address")).rejects.toThrow(/address|handle/i);
  });
});
