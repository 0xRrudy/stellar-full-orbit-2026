import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { defineConfig } from "vite";

// Pin the recordings in the application bundle, independently of the JSON
// served later. npm run report creates these after the CLI replay.
const records = Object.fromEntries(
  [
    "report.json",
    "lab.json",
    "archive.json",
    "horizon.json",
    "exports.json",
    "schedules.json",
  ].map((name) => {
    const bytes = readFileSync("public/" + name);
    return [
      name,
      {
        size: bytes.length,
        sha256: createHash("sha256").update(bytes).digest("hex"),
      },
    ];
  }),
);
export default defineConfig({
  base: "./",
  define: { __PAYOUT_RECORDS__: JSON.stringify(records) },
  build: {
    assetsInlineLimit: 65536,
    rolldownOptions: {
      onLog(level, log, output) {
        // Client-only app. React server component directives are immaterial here.
        if (
          log.code === "MODULE_LEVEL_DIRECTIVE" &&
          log.message.includes("lucide-react")
        )
          return;
        output(level, log);
      },
    },
  },
});
