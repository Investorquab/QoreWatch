# QoreWatch MCP server

A small [Model Context Protocol](https://modelcontextprotocol.io) server that gives an AI
assistant QoreWatch's own read-only QoreChain tools. It reads the chain through the same
`@qorewatch/core` readers the Telegram bot uses, **holds no keys and never writes**, and
talks over stdio, so it runs under any MCP client (Claude Desktop, Claude Code, …).

Landing page: **https://qorewatch.185-7-81-139.sslip.io/** · Bot: **https://t.me/qorewatchbot**

## Tools

| Tool | Input | What it returns |
| --- | --- | --- |
| `check_address` | `address` (qor1…/0x… or a QoreX `@handle`) | A post-quantum health check: a 0–100 score, ML-DSA-87 key status, open EVM spending windows, permissions and balances. |
| `recent_activity` | `address`, optional `limit` (1–20, default 5) | The most recent transactions, each explained in plain words — the on-chain activity QoreWatch's alerts are derived from. |
| `explain_tx` | `hash` (a Cosmos hash or an EVM `0x…` hash) | One transaction explained, with risk flags (permission grants, key changes, classical-only signatures, anomalies). |

Everything is read-only. The server never asks for or holds a private key or mnemonic.

## Run

```sh
pnpm --filter @qorewatch/mcp build
node apps/mcp/dist/main.js        # speaks MCP over stdio
```

Network defaults to QoreChain **testnet**. Override with `QORE_NETWORK=mainnet` or the
`QORE_RPC_URL` / `QORE_REST_URL` / `QORE_EVM_RPC_URL` environment variables.

### Use it from an MCP client

Point the client at the built file. For example, in a client's MCP config:

```json
{
  "mcpServers": {
    "qorewatch": { "command": "node", "args": ["/abs/path/to/qorewatch/apps/mcp/dist/main.js"] }
  }
}
```

Then ask, e.g., *"check qor1… with qorewatch"*, *"what were the last transactions of @alice"*,
or *"explain tx 0x…"*.

## Develop

```sh
pnpm --filter @qorewatch/mcp dev     # tsx, no build step
pnpm --filter @qorewatch/mcp test    # vitest (offline unit tests)
```

The tool logic lives in `src/tools.ts` (unit-tested without a running server); `src/main.ts`
is only the stdio bootstrap.
