import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { uniqueOptions } from "./input.js";
import { parseArgs } from "node:util";
import { join } from "node:path";
import { loadArchive, replay } from "./evidence.js";
import { historical, lookup, source } from "./trustlines.js";
import { preflightReview } from "./preflight.js";
import { server, testnet } from "./network.js";
import { valid } from "./scenarios.js";

function readCsv(path: string) {
  try {
    const file = statSync(path);
    valid(file.isFile() && file.size <= 65536, "CSV too large");
    return readFileSync(path, "utf8");
  } catch {
    throw Error("Use a readable local CSV file up to 64 KiB");
  }
}
async function main() {
  const { values, tokens } = parseArgs({
    tokens: true,
    options: {
      "live-testnet": { type: "boolean" },
      csv: { type: "string" },
      asset: { type: "string" },
    },
  });
  uniqueOptions(tokens);
  const live = values["live-testnet"];
  const custom = values.csv !== undefined || values.asset !== undefined;
  valid(
    !custom || (live && values.csv && values.asset),
    "Use --live-testnet with both --csv PATH and --asset CODE:ISSUER",
  );
  const sample = custom
    ? undefined
    : (() => {
        const archive = loadArchive("evidence");
        replay(archive);
        return historical(archive);
      })();
  let snapshot;
  if (live) {
    const batch = sample
      ? source(sample.csv, sample.token)
      : source(readCsv(values.csv!), values.asset!);
    console.log(
      "Read only · Testnet RPC receives public trustline keys for " +
        batch.rows.length +
        " rows.",
    );
    await testnet();
    snapshot = await lookup(batch, (...keys) =>
      server.getLedgerEntries(...keys),
    );
  } else {
    console.log(
      "Offline example · archived Testnet enrollment before processing",
    );
    snapshot = sample!.snapshot;
  }
  const review = preflightReview(snapshot);
  const label = live ? "Testnet RPC snapshot" : "Archived Testnet example";
  console.log(review.text);
  mkdirSync(".local", { recursive: true });
  const dir = mkdtempSync(".local/preflight-");
  writeFileSync(join(dir, "review.md"), label + "\n\n" + review.text);
  const save = (name: string, v: unknown) =>
    writeFileSync(join(dir, name + ".json"), JSON.stringify(v, null, 2) + "\n");
  save("preflight", snapshot);
  if (review.recommendation) save("plan", review.recommendation);
  console.log("Open " + dir + "/preflight.json in Preflight.");
  if (live) {
    process.exitCode =
      review.status === "pass" ? 0 : review.status === "hold" ? 1 : 2;
  } else {
    valid(
      review.status === "hold" && review.recommendation?.retries === 0,
      "Unexpected enrollment",
    );
    console.log("Example passed. The original batch remains on hold.");
  }
}
main().catch((err) => {
  console.error(
    "RECHECK ·",
    err instanceof Error && !("code" in err)
      ? err.message
      : "Check the arguments, input and Testnet connection.",
  );
  process.exitCode = 2;
});
