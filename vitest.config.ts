import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { defineConfig } from "vitest/config";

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
  define,
  // The linked UI library would otherwise load its own copy of React.
  resolve: { dedupe: ["react", "react-dom"] },
  test: {
    environment: "node",
    include: ["test/**/*.test.ts", "test/**/*.test.tsx", "scripts/**/*.test.mjs"],
  },
});
