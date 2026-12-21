import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadArchive, replay } from "../engine/evidence.js";
import {
  archivedTransactions,
  verifySaved,
  captureHorizon,
  type Snapshot,
} from "../engine/saved-horizon.js";
const load = (dir: string): Snapshot =>
  JSON.parse(readFileSync(dir + "/horizon.json", "utf8"));
test("offline Horizon projection replays 104 Testnet receipts and 40 credits including both recoveries", async () => {
  for (const dir of ["evidence", "evidence/repeat"]) {
    const archive = loadArchive(dir),
      { report, transactions } = replay(archive);
    assert.deepEqual(archivedTransactions(archive), transactions);
    const saved = load(dir);
    assert.equal(Object.keys(saved.responses).length, 82);
    assert.deepEqual(await verifySaved(report, transactions, saved), {
      checked: 52,
      calls: 29,
      credits: 20,
    });
    const recaptured = await captureHorizon(
      report,
      transactions,
      async (url) => saved.responses[url],
    );
    assert.deepEqual(
      JSON.parse(JSON.stringify(recaptured.responses)),
      saved.responses,
    );
  }
});
test("offline check rejects lost history, duplicate/extra observations, substituted payouts and stale archives", async () => {
  const { report, transactions } = replay(loadArchive("evidence"));
  const saved = load("evidence");
  const tx = Object.keys(saved.responses).find(
    (s) => s.includes("/transactions/") && !s.includes("/effects"),
  )!;
  const effects = Object.keys(saved.responses).find(
    (s) =>
      s.includes("/effects") &&
      (saved.responses[s] as any)._embedded.records.length,
  )!;
  for (const change of [
    (s: Snapshot) => delete s.responses[tx],
    (s: Snapshot) => (s.responses.extra = {}),
    (s: Snapshot) => (s.checkedAt = "2000-01-01T00:00:00.000Z"),
    (s: Snapshot) => ((s.responses[tx] as any).result_xdr = ""),
    (s: Snapshot) =>
      ((s.responses[effects] as any)._embedded.records[0].amount = "0.0000001"),
    (s: Snapshot) =>
      (s.responses[effects] as any)._embedded.records.push(
        (s.responses[effects] as any)._embedded.records[0],
      ),
  ]) {
    const s = structuredClone(saved);
    change(s);
    await assert.rejects(verifySaved(report, transactions, s));
  }
  await assert.rejects(
    verifySaved(report, transactions, load("evidence/repeat")),
  );
  await assert.rejects(verifySaved(report, transactions.slice(1), saved));
});
