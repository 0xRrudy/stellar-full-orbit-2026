import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { recordPair } from "../examples/record-credits.mjs";
const snapshot = (a, b, reserve) => ({
  asset: "synthetic/test-issuer",
  reserve: String(reserve),
  balances: [
    { key: "private-row1", balance: String(a) },
    { key: "private-row2", balance: String(b) },
  ],
});
const complete = {
  initial: snapshot(5, 8, 110),
  window: [
    { row: 1, snapshot: snapshot(5, 8, 110) },
    { row: 2, snapshot: snapshot(5, 18, 100) },
  ],
  afterRepair: snapshot(105, 18, 0),
  afterRetry: snapshot(105, 18, 0),
};
test("records deltas from non-zero balances and strips test identities", () => {
  const { baseline, candidate } = recordPair(complete, complete);
  assert.deepEqual(baseline, candidate);
  assert.deepEqual(candidate, {
    format: "payoutdiff.credits.v1",
    window: [
      { row: 1, credit: "0" },
      { row: 2, credit: "10" },
    ],
    held: "100",
    recovery: ["100", "0"],
    finalReserve: "0",
    retry: "0",
  });
  assert.doesNotMatch(JSON.stringify(candidate), /private|issuer/);
});
test("never fills missing receipts, accepts swapped IDs, or attributes a different destination's credit", () => {
  for (const mutate of [
    (t) => t.initial.balances.reverse(),
    (t) => (t.initial.asset = "other"),
    (t) => (t.initial.balances[0].key = "private-row2"),
    (t) => (t.window[1].row = 1),
    (t) => delete t.afterRetry,
    (t) => (t.window[0].snapshot.reserve = "99"),
    (t) => (t.afterRepair.balances[0].balance = 105),
    (t) => (t.afterRepair.balances[0].balance = "4"),
    (t) => delete t.window[0],
    (t) => t.window[0].snapshot.balances.pop(),
  ]) {
    const run = structuredClone(complete);
    mutate(run);
    assert.throws(() => recordPair(complete, run));
  }
});
test("a duplicate transfer is visible in the recorded retry", () => {
  const run = {
    ...complete,
    afterRepair: snapshot(104, 18, 1),
    afterRetry: snapshot(105, 18, 0),
  };
  const trace = recordPair(complete, run).candidate;
  assert.equal(trace.retry, "1");
  assert.equal(trace.finalReserve, "1");
});
test("standalone balance example matches the three actual host traces and refuses to overwrite", () => {
  const work = mkdtempSync(join(tmpdir(), "snapshot-test-"));
  try {
    const generate = () =>
      spawnSync(
        process.execPath,
        [resolve("examples/record-example.mjs"), "traces"],
        { cwd: work },
      );
    assert.equal(generate().status, 0);
    for (const name of ["base", "change", "fix"]) {
      const load = (p) => JSON.parse(readFileSync(p, "utf8"));
      assert.deepEqual(
        load(join(work, "traces", name + ".json")),
        load("fixtures/equal/" + name + ".json"),
      );
    }
    assert.notEqual(generate().status, 0);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});
