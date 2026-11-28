/**
 * QoreWatch MCP server (read-only) — stdio bootstrap.
 *
 * Exposes three QoreChain tools over the Model Context Protocol so an AI assistant can use
 * the user's own QoreWatch logic to look things up on chain:
 *   - check_address    post-quantum health check of an address or @handle
 *   - recent_activity  the last transactions of an address, explained
 *   - explain_tx       one transaction in plain words, with risk flags
 *
 * It reads QoreChain through the same `@qorewatch/core` readers the bot uses, holds no keys
 * and never writes. Talks stdio, so it runs under any MCP client (Claude Desktop, Claude
 * Code, …). Network defaults to testnet; override with QORE_NETWORK / QORE_*_URL.
 */
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { makeChain, makeTools, TOOLS } from "./tools.js";

const tools = makeTools(makeChain());
const server = new Server({ name: "qorewatch-mcp", version: "0.1.0" }, { capabilities: { tools: {} } });

server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOLS }));
server.setRequestHandler(CallToolRequestSchema, async (req) => {
  const name = req.params.name;
  const args = (req.params.arguments ?? {}) as Record<string, unknown>;
  try {
    let text: string;
    if (name === "check_address") text = await tools.checkAddress(String(args.address ?? ""));
    else if (name === "recent_activity") text = await tools.recentActivity(String(args.address ?? ""), Number(args.limit ?? 5));
    else if (name === "explain_tx") text = await tools.explainTx(String(args.hash ?? ""));
    else throw new Error(`Unknown tool: ${name}`);
    return { content: [{ type: "text" as const, text }] };
  } catch (e) {
    return { content: [{ type: "text" as const, text: `Error: ${(e as Error).message}` }], isError: true };
  }
});

await server.connect(new StdioServerTransport());
