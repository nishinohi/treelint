import { defineConfig } from "tsdown";

// Everything is bundled into one file: hooks start this CLI very often, and
// loading a single file is the cheapest way to start.
export default defineConfig({
  entry: { cli: "src/cli/main.ts" },
  format: ["esm"],
  platform: "node",
  target: "node22",
  deps: { alwaysBundle: [/.*/], onlyBundle: ["ignore", "jsonc-parser"] },
  // The "main" build of jsonc-parser is UMD, which cannot be bundled.
  inputOptions: { resolve: { mainFields: ["module", "main"] } },
  outExtensions: () => ({ js: ".js" }),
  dts: false,
  minify: true,
});
