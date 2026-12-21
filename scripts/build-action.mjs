import { build } from "vite";
import { format } from "prettier";
import { writeFileSync } from "node:fs";
// Bundle only the policy checks and Node built-ins. No runtime install.
const bundle = await build({
  configFile: false,
  publicDir: false,
  logLevel: "warn",
  build: {
    ssr: "engine/action.ts",
    write: false,
    minify: false,
    target: "node24",
    rolldownOptions: { output: { format: "es" } },
  },
});
const files = [bundle].flat().flatMap((b) => b.output);
if (
  files.length !== 1 ||
  files[0].type !== "chunk" ||
  files[0].imports.some((i) => !i.startsWith("node:"))
)
  throw Error("Expected one self-contained Node entry");
const code = files[0].code.replace(/^\/\/#(?:end)?region.*$/gm, "");
writeFileSync(
  "action/index.mjs",
  "// Generated from engine/action.ts by npm run action:build.\n" +
    (await format(code, { parser: "babel" })),
);
