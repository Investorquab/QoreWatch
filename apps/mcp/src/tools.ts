/**
 * The QoreWatch MCP tools and the chain readers behind them, kept apart from the stdio
 * server bootstrap (main.ts) so they can be unit-tested without starting a server.
 * Everything here is read-only; no keys, no writes.
 */
import {
  assess,
  buildTx,
  chainConfig,
  classify,
  explainTx,
  Handles,
  Http,
  plain,
  readHealthInput,
  Rest,
  Rpc,
  shortAddress,
  STATUS_LABEL,
  Tokens,
  type ChainConfig,
  type Coin,
  type TxRecord,
} from "@qorewatch/core";
import type { Tool } from "@modelcontextprotocol/sdk/types.js";

export interface Chain {
  cfg: ChainConfig;
  rpc: Rpc;
  rest: Rest;
  tokens: Tokens;
  handles: Handles;
}

/** Build the read-only chain readers from the environment (defaults to testnet). */
export function makeChain(env: NodeJS.ProcessEnv = process.env): Chain {
  const network: "testnet" | "mainnet" = env.QORE_NETWORK === "mainnet" ? "mainnet" : "testnet";
  const cfg = chainConfig(network, {
    ...(env.QORE_RPC_URL ? { rpc: env.QORE_RPC_URL } : {}),
    ...(env.QORE_REST_URL ? { rest: env.QORE_REST_URL } : {}),
    ...(env.QORE_EVM_RPC_URL ? { evmRpc: env.QORE_EVM_RPC_URL } : {}),
  });
  const http = new Http({ concurrency: 4 });
  return {
    cfg,
    rpc: new Rpc(cfg.rpc, http),
    rest: new Rest(cfg.rest, http),
    tokens: Tokens.fromRpc(cfg.evmRpc),
    handles: new Handles(new Http({ concurrency: 2 })),
  };
}

/** Actions in a transaction that deserve a second look. Pure; de-duplicated. */
export function riskFlags(tx: TxRecord): string[] {
  const f: string[] = [];
  for (const ev of tx.events) {
    if (ev.kind === "authz_grant") f.push("Gives another account permission to act for the signer.");
    if (ev.kind === "feegrant_set") f.push("Lets another account spend the signer's QOR on fees.");
    if (ev.kind === "window_opened" && ev.allowedTargets.length === 0) f.push("Opens a spending window to any recipient.");
    if (ev.kind === "pq_key_rotated" || ev.kind === "pq_key_migrated") f.push("Changes the account's post-quantum key.");
    if (ev.kind === "classical_only") f.push("Carried only a classical signature.");
    if (ev.kind === "anomaly" && ev.flagged) f.push("QoreChain's own anomaly check flagged it.");
  }
  return [...new Set(f)];
}

export const TOOLS: Tool[] = [
  {
    name: "check_address",
    description: "Post-quantum health check of a QoreChain address or QoreX @handle: a 0–100 score, its ML-DSA-87 key status, open EVM spending windows, permissions and balances.",
    inputSchema: { type: "object", properties: { address: { type: "string", description: "A qor1… or 0x… address, or a QoreX @handle" } }, required: ["address"] },
  },
  {
    name: "recent_activity",
    description: "The most recent transactions of a QoreChain address or @handle, each explained in plain words. This is the on-chain activity QoreWatch's alerts are derived from.",
    inputSchema: { type: "object", properties: { address: { type: "string", description: "A qor1…/0x… address or a QoreX @handle" }, limit: { type: "number", description: "How many transactions (1–20, default 5)" } }, required: ["address"] },
  },
  {
    name: "explain_tx",
    description: "Explain a single QoreChain transaction (a Cosmos hash or an EVM 0x… hash) in plain words, flagging risky actions (permission grants, key changes, classical-only signatures, anomalies).",
    inputSchema: { type: "object", properties: { hash: { type: "string", description: "A transaction hash" } }, required: ["hash"] },
  },
];

/** The three tool implementations, bound to one set of chain readers. */
export function makeTools(chain: Chain) {
  async function resolveToQor(input: string): Promise<string> {
    const l = classify(input.trim());
    if (l.kind === "address") return l.qor;
    if (l.kind === "handle") {
      const rec = await chain.handles.resolve(l.handle);
      if (!rec) throw new Error(`No QoreX account has claimed @${l.handle}.`);
      return rec.qorAddress;
    }
    throw new Error("That is not a QoreChain address (qor1…/0x…) or a QoreX @handle.");
  }

  async function balancesText(coins: Coin[]): Promise<string> {
    const nz = coins.filter((c) => c.amount > 0n).slice(0, 8);
    if (!nz.length) return "";
    return (await Promise.all(nz.map((c) => chain.tokens.format(c.amount, c.denom)))).join(", ");
  }

  async function fetchTx(hash: string): Promise<TxRecord | undefined> {
    const h = hash.trim();
    if (/^0x[0-9a-fA-F]{64}$/.test(h)) {
      const found = await chain.rpc.search(`ethereum_tx.ethereumTxHash='${h.toLowerCase()}'`, 1);
      const raw = found.txs[0];
      return raw ? buildTx(raw) : undefined;
    }
    const raw = await chain.rpc.tx(h.toUpperCase());
    return raw ? buildTx(raw) : undefined;
  }

  return {
    async checkAddress(input: string): Promise<string> {
      const address = await resolveToQor(input);
      const report = assess({ ...(await readHealthInput(chain.rest, address)), blockSeconds: chain.cfg.blockSeconds });
      const handle = await chain.handles.reverse(address).catch(() => undefined);
      const bal = await balancesText(report.balances);
      return [
        `Account ${address}${handle ? ` (@${handle})` : ""}`,
        `Status: ${STATUS_LABEL[report.status]} — score ${report.score}/100`,
        `Balance: ${bal || "none"}`,
        "",
        "Findings:",
        ...(report.findings.length ? report.findings.map((f) => `- [${f.severity}] ${plain(f.title)}: ${plain(f.detail)}`) : ["- none"]),
      ].join("\n");
    },

    async explainTx(hash: string): Promise<string> {
      const tx = await fetchTx(hash);
      if (!tx) return "I could not find that transaction on QoreChain. Check the hash, or wait a few seconds if it was just sent.";
      const status = await chain.rpc.status().catch(() => undefined);
      const e = await explainTx(tx, { tokens: chain.tokens, blockSeconds: chain.cfg.blockSeconds, ...(status ? { height: status.height } : {}) });
      const flags = riskFlags(tx);
      return [
        e.title,
        `Block ${tx.height} · ${tx.time.slice(0, 16).replace("T", " ")} UTC · ${tx.hash}`,
        "",
        ...e.lines.map((l) => `• ${plain(l)}`),
        ...(flags.length ? ["", "Flags:", ...flags.map((x) => `! ${x}`)] : []),
      ].join("\n");
    },

    async recentActivity(input: string, limit: number): Promise<string> {
      const address = await resolveToQor(input);
      const n = Number.isFinite(limit) ? Math.min(Math.max(Math.trunc(limit), 1), 20) : 5;
      const raws = await chain.rpc.recentForAddress(address, n);
      if (!raws.length) return `No recent transactions for ${shortAddress(address, 10, 6)}.`;
      const out: string[] = [`Last ${raws.length} transaction${raws.length === 1 ? "" : "s"} for ${address}:`, ""];
      for (const raw of raws) {
        const tx = await buildTx(raw);
        const e = await explainTx(tx, { tokens: chain.tokens, blockSeconds: chain.cfg.blockSeconds, viewer: address });
        out.push(`• ${plain(e.title)} — ${tx.time.slice(0, 16).replace("T", " ")} UTC`, `  ${tx.hash}`, ...(e.lines[0] ? [`  ${plain(e.lines[0])}`] : []));
      }
      return out.join("\n");
    },
  };
}
