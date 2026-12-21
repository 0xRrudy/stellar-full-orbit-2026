import { readFileSync, writeFileSync, mkdirSync, mkdtempSync } from "node:fs";
import { createHash } from "node:crypto";
import { setTimeout as pause } from "node:timers/promises";
import assert from "node:assert/strict";
import { join } from "node:path";
import { loadArchive, replay } from "./evidence.js";
import { captureHorizon, verifySaved } from "./saved-horizon.js";
import { readHorizon } from "./horizon.js";
import { parseInput } from "./input.js";
const checksum = (bytes: Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex") + "  horizon.json\n";
async function main() {
  const args = process.argv.slice(2);
  const capture = args[0] === "--capture";
  assert(args.length === (capture ? 1 : 0), "Unexpected arguments");
  let folder = "";
  if (capture) {
    mkdirSync(".local", { recursive: true });
    folder = mkdtempSync(".local/horizon-");
    console.log("Saving to", folder);
  }
  const hashes = new Set<string>();
  for (const dir of ["evidence", "evidence/repeat"]) {
    const { report, transactions } = replay(loadArchive(dir));
    for (const tx of transactions) {
      assert(!hashes.has(tx.hash), "Overlapping archive transactions");
      hashes.add(tx.hash);
    }
    const base = join(folder, dir);
    const file = join(base, "horizon.json");
    const sums = join(base, "HORIZON.sha256");
    if (capture) {
      const data = await captureHorizon(report, transactions, async (url) => {
        for (let attempt = 0; ; attempt++) {
          await pause(350 + 1000 * attempt);
          try {
            return await readHorizon(url);
          } catch (e) {
            if (attempt >= 2) throw e;
          }
        }
      });
      mkdirSync(base, { recursive: true });
      const bytes = Buffer.from(JSON.stringify(data, null, 2) + "\n");
      writeFileSync(file, bytes);
      writeFileSync(sums, checksum(bytes));
    }
    const bytes = readFileSync(file);
    assert.equal(
      checksum(bytes),
      readFileSync(sums, "utf8"),
      "Horizon checksum mismatch",
    );
    const snapshot = parseInput(bytes.toString());
    const result = await verifySaved(report, transactions, snapshot);
    assert.deepEqual(result, { checked: 52, calls: 29, credits: 20 });
    console.log(
      dir,
      "·",
      snapshot.checkedAt,
      "·",
      result.checked,
      "transactions ·",
      result.calls,
      "calls ·",
      result.credits,
      "credits",
    );
  }
  console.log(
    capture
      ? "Live Horizon checks saved in " + folder
      : "OFFLINE · Both signed XDR archives and saved Horizon responses agree. No live lookup.",
  );
}
main().catch((e) => {
  console.error("RECHECK ·", e.message);
  process.exitCode = 2;
});
