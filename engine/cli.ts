import { readHorizon, verifyHorizon } from "./horizon.js";
import { verifySaved } from "./saved-horizon.js";
import { loadSavedFile } from "./saved-file.js";
import { historical } from "./trustlines.js";
import { preflightReview, challenge } from "./preflight.js";
import { diagnose } from "./diagnosis.js";
import { totals } from "./cost.js";
import { referenceExamples } from "./reference.js";
import assert from "node:assert/strict";
import { reverseQueue } from "./matrix.js";
import { sample, checkHost } from "./experiment.js";
import { readFileSync, mkdirSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { isDeepStrictEqual } from "node:util";
import {
  replay,
  comparable,
  loadArchive,
  loadArchiveFile,
  type Report,
} from "./evidence.js";
import { compare, units, type Review } from "./review.js";
import { server, capture, testnet, type RecordXDR } from "./network.js";
import { validateDemo } from "./report.js";
import { roles, amounts } from "./plan.js";

function select(report: Report, id: string) {
  const run = report.runs.find((r) => r.id === id);
  if (!run) throw Error("Unknown scenario " + id);
  return run;
}
function describe(r: Review) {
  console.log(
    r.id.padEnd(9),
    r.verdict.toUpperCase().padEnd(8),
    r.curve.slice(0, 4).map(units).join(" → ").padEnd(24),
    "held",
    units(r.held),
    "· final",
    units(r.curve.at(-2)!),
    "· retry +" + units(r.retryAmount),
    [...r.issues, ...r.gaps].join(", "),
  );
}
function summary(a: Review, b: Review) {
  const result = compare(a, b);
  const finding = diagnose(a, b);
  return [
    "## PayoutDiff · " +
      result.decision.toUpperCase() +
      " · " +
      a.id +
      " → " +
      b.id,
    "",
    "Recorded Testnet review · " +
      (result.newlyLate === null
        ? "Amount unconfirmed"
        : units(result.newlyLate) + " DEMO newly late") +
      " · four-call deadline",
    "",
    "| Claim | Due | Base | Candidate | Change |",
    "|---|---:|---|---|---|",
    ...roles.map((role, i) => {
      const status = (r: Review) => {
        const { received, due } = r.claims[i];
        if (received === due) return "Paid";
        if (received === "0") return "Held";
        return (
          units(received) +
          (BigInt(received) < BigInt(due)
            ? " received (partial)"
            : " received (overpaid)")
        );
      };
      return (
        "| " +
        [role, units(amounts[i]), status(a), status(b), result.delta[i]].join(
          " | ",
        ) +
        " |"
      );
    }),
    "",
    "**" + finding.title + "** · " + finding.detail + " " + finding.action,
    "",
    "Processing fees through the deadline · " +
      totals(a).charged +
      " → " +
      totals(b).charged +
      " stroops",
    "",
    "Instruction limits in the envelopes · " +
      totals(a).instructionLimit +
      " → " +
      totals(b).instructionLimit +
      " (budgets)",
    "",
    "Compared cases only · " +
      a.digest.slice(0, 12) +
      " → " +
      b.digest.slice(0, 12),
    "",
    "Candidate after repair or final call · " +
      units(b.curve.at(-2)!) +
      " DEMO paid · retry +" +
      units(b.retryAmount),
    "",
    ...b.issues.map((s) => "- " + s),
    ...[...a.gaps, ...b.gaps].map((s) => "- Evidence gap · " + s),
    "",
    "[Candidate deadline transaction](https://stellar.expert/explorer/testnet/tx/" +
      b.steps[3].hash +
      ")",
    "",
  ].join("\n");
}
async function verify(records: RecordXDR[]) {
  await testnet();
  const { oldestLedger, latestLedger } = await server.getHealth();
  const outside = records.filter(
    (tx) => tx.ledger < oldestLedger || tx.ledger > latestLedger,
  );
  console.log(
    "RPC history ·",
    oldestLedger,
    "to",
    latestLedger,
    "·",
    new Date().toISOString(),
  );
  if (outside.length)
    throw Error(
      outside.length +
        " of " +
        records.length +
        " receipts outside this RPC window. Run npm run verify:horizon for a separate transfer check, or npm run demo for offline replay.",
    );
  let confirmed = 0,
    exact = 0;
  const queue = records.slice();
  async function worker() {
    while (queue.length) {
      const record = queue.shift()!;
      let reason = "Unavailable";
      for (let n = 0; n < 3; n++) {
        try {
          const entry = await server.getTransaction(record.hash);
          if (entry.status !== "SUCCESS") {
            reason = entry.status;
            break;
          }
          if (entry.ledger === record.ledger && entry.txHash === record.hash)
            confirmed++;
          if (
            isDeepStrictEqual(comparable(capture(entry)), comparable(record))
          ) {
            exact++;
            reason = "";
          } else reason = "Receipt mismatch";
          break;
        } catch (e) {
          reason = String(e);
          await pause(750 * (n + 1));
        }
      }
      if (reason) console.error(record.hash, reason.slice(0, 160));
    }
  }
  await Promise.all([worker(), worker(), worker()]);
  console.log(
    "Live Testnet ·",
    confirmed + "/" + records.length,
    "included ·",
    exact + "/" + records.length,
    "matching envelopes, results and ledger metadata (excludes node diagnostics)",
  );
  if (exact !== records.length)
    throw Error(
      "Live verification incomplete. RPC history is finite. Use npm run demo for archived evidence.",
    );
}
async function main() {
  const [
    cmd,
    dir = process.env.PAYOUTDIFF_DIR ?? "evidence",
    base = "baseline",
    candidate = "fifo",
    other = dir,
  ] = process.argv.slice(2);
  if (process.argv.length > (cmd === "compare" ? 7 : 4))
    throw Error(
      cmd === "compare"
        ? "Expected compare [archive] [base] [candidate] [other archive]"
        : "Expected only one archive directory",
    );
  const { archive, bytes, checksum } = loadArchiveFile(dir);
  const { report, transactions } = replay(archive);
  console.log(
    "Archived Testnet ·",
    report.count,
    "transactions ·",
    report.generated,
  );
  const transfers = report.runs.flatMap((r) =>
    r.steps.flatMap((s) => s.transfers),
  );
  console.log(
    transfers.length,
    "confirmed payout events · checksums, source signatures and ledger changes checked",
  );
  if (cmd === "verify") return verify(transactions);
  if (cmd === "horizon") {
    const { checked, calls, credits } = await verifyHorizon(
      report,
      transactions,
      async (url) => {
        await pause(350);
        return readHorizon(url);
      },
    );
    console.log(
      "Horizon MATCH ·",
      new Date().toISOString(),
      "·",
      checked,
      "transactions ·",
      calls,
      "calls ·",
      credits,
      "credits",
    );
    console.log(
      "Matched envelopes, results and payout effects. Soroban storage requires the separate RPC check.",
    );
    return;
  }
  if (cmd === "compare") {
    const a = select(report, base),
      b = select(
        other === dir ? report : replay(loadArchive(other)).report,
        candidate,
      );
    const decision = compare(a, b).decision;
    console.log(summary(a, b));
    process.exitCode = decision === "pass" ? 0 : decision === "hold" ? 1 : 2;
    return;
  }
  const checks = {
    fifo: historical(archive).snapshot,
    healthy: historical(archive, "healthy").snapshot,
  };
  const gate = preflightReview(checks.fifo);
  assert.equal(gate.status, "hold");
  assert.equal(gate.recommendation?.retries, 0);
  assert.equal(preflightReview(checks.healthy).status, "pass");
  const demo = validateDemo({ ...report, checks });
  if (cmd === "report") {
    const { eligibility, merkle, grants } = referenceExamples();
    const saved = existsSync(join(dir, "horizon.json"))
      ? loadSavedFile(dir)
      : null;
    if (saved) await verifySaved(report, transactions, saved.snapshot);
    mkdirSync("public", { recursive: true });
    writeFileSync(
      "public/lab.json",
      JSON.stringify([eligibility.raw, merkle.raw, grants.raw]),
    );
    writeFileSync("public/archive.json", bytes);
    writeFileSync("public/SHA256SUMS", checksum);
    writeFileSync("public/horizon.json", saved?.bytes ?? "null");
    const exportFiles = [
      "instructions",
      "base",
      "change",
      "repair",
      "reordered",
      "filtered",
      "sample-instructions",
      "sample-base",
      "sample-change",
      "canceled",
    ];
    writeFileSync(
      "public/exports.json",
      JSON.stringify(
        Object.fromEntries(
          exportFiles.map((name) => [
            name,
            readFileSync("fixtures/sdp-exports/" + name + ".csv", "utf8"),
          ]),
        ),
      ),
    );
    writeFileSync(
      "public/schedules.json",
      readFileSync("fixtures/schedules/traces.json"),
    );
    writeFileSync("public/report.json", JSON.stringify(demo, null, 2));
    writeFileSync(
      "public/summary.md",
      summary(select(report, "baseline"), select(report, "fifo")),
    );
    return;
  }
  assert.equal(cmd, "demo");
  report.runs.forEach(describe);
  console.log(summary(select(report, "baseline"), select(report, "fifo")));
  const { queue, grants, eligibility, amounts, merkle } = referenceExamples();
  console.log("\nLocal Soroban recordings · replay only");
  console.log(
    "Queue policies ·",
    queue.holds,
    "holds in",
    queue.cases.length,
    "paired tests",
  );
  console.log(
    "Eligibility ·",
    eligibility.regressions,
    "of",
    eligibility.cases.length,
    "combinations delayed additional claims",
  );
  console.log(
    "Blocked A / B / C / D individually ·",
    amounts.join(" / "),
    "DEMO newly late",
  );
  console.log("Grant adapter ·", grants.cases.length, "paired tests passed");
  console.log(
    "Stellar Merkle example · same WASM, two dispatchers ·",
    merkle.regressions,
    "of",
    merkle.cases.length,
    "with new delays",
  );
  const restored = reverseQueue(queue);
  assert.equal(restored.decision, "pass");
  console.log(
    "Return to the recorded skip build ·",
    restored.cases.length,
    "of",
    restored.cases.length,
    "passed",
  );
  for (const n of [10, 100, 1000]) {
    const record = JSON.parse(
      readFileSync("fixtures/bench/run-" + n + ".json", "utf8"),
    );
    assert.deepEqual(record.spec, sample(n));
    assert.equal(record.sha256, merkle.raw.builds[0].sha256);
    const result = checkHost(record);
    assert.equal(result.before.late.length, n - 1);
    assert.equal(result.after.late.length, 0);
    console.log(
      n,
      "recipients · first blocked · on time 0 →",
      result.eligible,
      "· duplicate rejected",
    );
  }
  console.log(
    "Preflight · actual enrollment XDR · blocked row",
    gate.spec.blocked.join(", "),
    "· maximum immediate retries",
    gate.recommendation?.retries,
  );
  const chosen = challenge(checks.healthy);
  const proof = JSON.parse(readFileSync("fixtures/bench/proof.json", "utf8"));
  assert.deepEqual(proof.spec, chosen.plan);
  assert.equal(proof.sha256, merkle.raw.builds[0].sha256);
  const checked = checkHost(proof);
  assert.equal(checked.before.lateAmount, chosen.late);
  assert.equal(checked.after.decision, "pass");
  console.log(
    "All ready ·",
    chosen.affected,
    "of",
    chosen.count,
    "single refusals delay other claims · worst row",
    chosen.trial,
    "·",
    units(chosen.late),
    "→ 0 DEMO late on the same local WASM",
  );
  console.log("Report · npm run dev → Preflight");
  console.log("Demo checks passed. The FIFO candidate remains on hold.");
}
main().catch((err) => {
  console.error("RECHECK ·", String(err.message ?? err).slice(0, 500));
  process.exitCode = 2;
});
