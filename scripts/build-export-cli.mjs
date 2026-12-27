import { build } from "vite";
import { mkdirSync, writeFileSync } from "node:fs";

// The matching CLI can run in another repository with Node alone.
const bundle = await build({
  configFile: false,
  publicDir: false,
  logLevel: "warn",
  ssr: { noExternal: ["csv-parse"] },
  build: {
    ssr: "engine/check-exports.ts",
    write: false,
    target: "node24",
    minify: false,
    rolldownOptions: { output: { format: "es" } },
  },
});
const files = [bundle].flat().flatMap((b) => b.output);
if (
  files.length !== 1 ||
  files[0].type !== "chunk" ||
  files[0].imports.some((i) => !i.startsWith("node:")) ||
  files[0].dynamicImports.length
)
  throw Error("Expected one self-contained Node entry");
mkdirSync(".local", { recursive: true });
writeFileSync(
  ".local/check.mjs",
  "// Generated from engine/check-exports.ts by npm run portable. See licenses/.\n" +
    files[0].code.replace(/^\/\/#(?:end)?region.*$/gm, ""),
);
