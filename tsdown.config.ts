import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { defineConfig } from "tsdown";

// The contract package's version, read at build time: its exports map leaves out package.json.
const api = JSON.parse(
  readFileSync(
    createRequire(import.meta.url)
      .resolve("@deck-shelves/api")
      .replace(/dist\/.*$/, "package.json"),
    "utf8",
  ),
);
const define = { __CONTRACT_PACKAGE_VERSION__: JSON.stringify(api.version) };

export default defineConfig({
  entry: {
    index: "src/index.ts",
    integrations: "src/integrations.ts",
    presentation: "src/presentation/index.ts",
    reference: "src/reference.ts",
  },
  format: ["esm", "cjs"],
  platform: "neutral",
  target: "es2020",
  // Declarations through the TypeScript 6 API (the `typescript` alias); TS 7 only typechecks.
  dts: { generator: "tsc" },
  define,
  clean: true,
  // `.js` / `.cjs` and `.d.ts` / `.d.cts`, as the exports map expects.
  fixedExtension: false,
});
