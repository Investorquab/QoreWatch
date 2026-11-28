import { defineConfig } from "tsup";

/** One self-contained server file: dist/main.js. The MCP SDK stays external (installed alongside). */
export default defineConfig({
  entry: { main: "src/main.ts" },
  format: ["esm"],
  platform: "node",
  target: "node22",
  outDir: "dist",
  clean: true,
  sourcemap: true,
  splitting: false,
  removeNodeProtocol: false,
  noExternal: ["@qorewatch/core"],
  external: ["@modelcontextprotocol/sdk"],
  // Shebang for the bin, plus a require shim so bundled CJS deps (cosmjs → ws) work under ESM.
  banner: { js: "#!/usr/bin/env node\nimport { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
});
