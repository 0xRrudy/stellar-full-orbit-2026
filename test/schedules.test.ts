import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Credits, CreditPolicy } from "../engine/credits.js";
import { compareCredits, totalPaid } from "../engine/credit-diff.js";
import { reviewSchedules, schedulesCsv } from "../engine/schedules.js";

const load = (name: string) =>
  JSON.parse(readFileSync("fixtures/schedules/" + name + ".json", "utf8"));
const policy: CreditPolicy = load("policy");
const traces: Credits[] = load("traces");
const report = reviewSchedules(policy, traces);

test("70 four-of-eight sets and the move-on control reconcile to the same final 450", () => {
  const { samples, fix, groups, sharing } = report;
  assert.equal(new Set(samples.map((s) => s.onTime.join())).size, 70);
  assert.deepEqual([groups.size, groups.get("220"), sharing], [17, 8, 66]);
  assert.equal(fix.total, "440");
  assert.equal(fix.trace.held, "100000000");
  assert.deepEqual(fix.late, []);
  const lines = schedulesCsv(report).trim().split("\r\n");
  assert.equal(lines.length, 72);
  assert.ok(lines.slice(1).every((r) => r.endsWith(",450,0")));
});

test("each of 2,415 comparisons matches a separate set difference on observed transfers", () => {
  let pairs = 0,
    matched = 0;
  for (const [i, left] of traces.slice(0, -1).entries()) {
    for (const right of traces.slice(i + 1, -1)) {
      const paid = (run: Credits) =>
        run.window.filter((s) => s.credit !== "0").map((s) => s.row);
      const a = paid(left),
        b = paid(right);
      const change = compareCredits(policy, left, right);
      assert.deepEqual(
        change.newlyLate,
        a.filter((row) => !b.includes(row)),
      );
      assert.deepEqual(
        change.noLongerLate,
        b.filter((row) => !a.includes(row)),
      );
      assert.equal(
        change.firstChange,
        6 + a.findIndex((row, i) => row !== b[i]),
      );
      if (totalPaid(change.before.paid) === totalPaid(change.after.paid))
        matched++;
      pairs++;
    }
  }
  assert.deepEqual([pairs, matched, report.pairs], [2415, 160, 160]);
});

test("the two disjoint 220 sets have no on-time recipient in common and the repair clears both", () => {
  const { base, change, fix } = report;
  const d = compareCredits(policy, base.trace, change.trace);
  assert.deepEqual(
    [base.total, change.total, d.firstChange],
    ["220", "220", 6],
  );
  assert.equal(d.newShortfall, "2200000000");
  assert.deepEqual(d.newlyLate, [2, 5, 6, 9]);
  assert.deepEqual(d.noLongerLate, [3, 4, 7, 8]);
  for (const r of [base, change])
    assert.equal(
      compareCredits(policy, r.trace, fix.trace).after.decision,
      "pass",
    );
});

test("schedule replay rejects missing, duplicated, mislabelled or inconsistent observations", () => {
  assert.throws(() => reviewSchedules(policy, traces.slice(0, -1)));
  assert.throws(() => reviewSchedules({ ...policy, blocked: [2] }, traces));
  for (const alter of [
    (r: Credits[]) => {
      r[11] = r[10];
    },
    (r: Credits[]) => {
      r[3].window[6].credit = "0";
    },
    (r: Credits[]) => {
      r[0].held = "0";
    },
    (r: Credits[]) => {
      r[5].recovery[0] = "0";
    },
    (r: Credits[]) => {
      r[60].finalReserve = "1";
    },
    (r: Credits[]) => {
      r[70].retry = "1";
    },
  ]) {
    const cloned = structuredClone(traces);
    alter(cloned);
    assert.throws(() => reviewSchedules(policy, cloned));
  }
});
