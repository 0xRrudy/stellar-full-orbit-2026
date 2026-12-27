import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  compareExports,
  readSnapshot,
  readRoster,
  statusCsv,
  statusSummary,
  reviewSteps,
} from "../engine/exports.js";

const csv = (name: string) =>
  readFileSync("fixtures/sdp-exports/" + name + ".csv", "utf8");
const base = csv("base"),
  change = csv("change"),
  roster = csv("instructions");
const compare = (next: string, first = base, input = roster) =>
  compareExports(readRoster(input), readSnapshot(first), readSnapshot(next));

// Only for the saved synthetic handler outputs, which have no embedded commas.
function alter(text: string, n: number, field: string, value: string) {
  const lines = text.trimEnd().split("\n");
  const index = lines[0].split(",").indexOf(field);
  assert.ok(index >= 0);
  const row = lines[n].split(",");
  assert.equal(row.length, 20);
  row[index] = value;
  lines[n] = row.join(",");
  return lines.join("\n") + "\n";
}

test("unaltered mixed exports keep the receiver-level change despite equal totals and counts", () => {
  const r = compare(change);
  assert.equal(r.match, "Payment ID");
  assert.deepEqual(
    r.scope,
    Array(2).fill({ exported: 102, direct: 1, other: 1 }),
  );
  assert.deepEqual(
    [
      r.successfulBefore,
      r.successfulAfter,
      r.requested,
      r.before,
      r.after,
      r.open,
      r.newlyOpen,
      r.pending,
      r.failed,
    ],
    [98, 98, "5050", "4949", "4949", "101", "101", "50", "51"],
  );
  assert.deepEqual(
    r.rows.filter((v) => v.before !== v.after).map((v) => [v.row, v.after]),
    [
      [1, "SUCCESS"],
      [50, "PENDING"],
      [51, "FAILED"],
      [100, "SUCCESS"],
    ],
  );
  assert.equal(statusCsv(r).trim().split("\r\n").length, 101);
  assert.deepEqual(
    [r.newlySuccessful, r.changes, r.openChanges],
    ["101", 4, 0],
  );
  assert.deepEqual(
    reviewSteps(r).map((v) => v.value),
    ["50", "51"],
  );
  for (const text of [statusCsv(r), statusSummary(r), JSON.stringify(r)])
    assert.doesNotMatch(
      text,
      /example\.invalid|claim-0|row-0|G[A-Z2-7]{55}|\+1202555|Local test|[0-9a-f]{8}-[0-9a-f]{4}-/,
    );
});

test("status changes among open rows remain visible even without new gaps", () => {
  const r = compare(csv("canceled"), change);
  assert.deepEqual(
    [r.decision, r.count, r.newlyOpen, r.openChanges, r.before, r.after],
    ["REVIEW", 2, "0", 1, "4949", "4949"],
  );
  assert.equal(r.rows[49].change, "Status changed");
  assert.deepEqual([r.newlySuccessful, r.changes], ["0", 1]);
  assert.equal(r.rows[50].change, "Still open");
  assert.match(statusCsv(r), /50,50,PENDING,CANCELED,Status changed,DEMO/);
  assert.match(statusSummary(r), /Row 50 · CANCELED.*check settlement/);
  assert.equal(compare(change, csv("canceled")).openChanges, 1);
  assert.equal(compare(csv("reordered")).openChanges, 0);
  assert.deepEqual(reviewSteps(compare(csv("repair"))), []);
});

test("review instructions group open statuses and limit row examples", () => {
  const pending = compare(change.replaceAll(",SUCCESS,", ",PENDING,"));
  const steps = reviewSteps(pending);
  assert.equal(steps.length, 2);
  assert.equal(steps[0].label, "Rows 1, 2, 3, 4, 5 and 94 more");
  assert.equal(steps[1].label, "Row 51");
  assert.equal(steps[0].value, "4999");
  assert.doesNotMatch(JSON.stringify(steps), /claim-|example\.invalid/);
  for (const state of ["PAUSED", "READY", "DRAFT"]) {
    const r = compare(change.replace(",PENDING,", "," + state + ","), change);
    assert.equal(r.openChanges, 1);
    assert.ok(reviewSteps(r).some((step) => step.status === state));
  }
});

test("unchanged order control, recovery and filtered outputs have distinct outcomes", () => {
  const reversed = compare(csv("reordered"));
  assert.equal(reversed.decision, "REVIEW");
  assert.equal(reversed.newlyOpen, "0");
  assert.equal(reversed.count, 2);
  assert.ok(reversed.rows.every((v) => v.before === v.after));
  const fixed = compare(csv("repair"), change);
  assert.deepEqual(
    [fixed.decision, fixed.open, fixed.after],
    ["ALL REPORTED", "0", "5050"],
  );
  assert.throws(
    () => compare(csv("filtered")),
    /Missing disbursement match at instruction 50/,
  );
});

test("a competing ID or an extra row in the selected batch cannot be silently discarded", () => {
  const group = base.split("\n")[3].split(",")[5];
  for (const n of [1, 2]) {
    assert.throws(
      () => compare(alter(base, n, "ExternalPaymentID", "claim-001")),
      /Repeated/,
    );
    assert.equal(compare(alter(base, n, "ExternalPaymentID", "")).count, 2);
  }
  assert.throws(
    () => compare(alter(base, 3, "Disbursement.ID", "another")),
    /span multiple/,
  );
  assert.throws(
    () => compare(alter(base, 2, "Disbursement.ID", group)),
    /Extra payment/,
  );
  assert.throws(
    () =>
      compare(
        alter(
          alter(base, 2, "Disbursement.ID", group),
          2,
          "ExternalPaymentID",
          "",
        ),
      ),
    /Extra payment/,
  );
  assert.throws(
    () => compare(alter(base, 1, "Disbursement.ID", group)),
    /Direct payment/,
  );
  assert.throws(
    () => compare(alter(base, 3, "ExternalPaymentID", "")),
    /Missing/,
  );
  assert.throws(
    () => compare(alter(base, 3, "Receiver.ExternalID", "")),
    /Receiver/,
  );
  assert.throws(
    () => compare(alter(base, 3, "Asset.Issuer", "G" + "B".repeat(55))),
    /mix assets/,
  );
});

test("receiver-only matching is limited to one complete batch with no external payment IDs", () => {
  const a = csv("sample-base"),
    b = csv("sample-change"),
    input = csv("sample-instructions");
  const r = compare(b, a, input);
  assert.deepEqual(
    [r.match, r.before, r.after, r.pending],
    ["Unique receiver ID", "0.1", "0", "0.1"],
  );
  assert.throws(
    () => compare(b, a, input.trim() + "\n4ba1,.2"),
    /Repeated receiver/,
  );
  assert.throws(
    () => compare(b, a, "id,paymentID,amount\n4ba1,,.1"),
    /nonempty/,
  );
  assert.throws(
    () => compare(alter(b, 1, "ExternalPaymentID", "unexpected"), a, input),
    /one complete batch/,
  );
  assert.throws(() => compare(base, a, input), /one complete batch/);
  assert.throws(
    () => compare(alter(b, 1, "Receiver.ExternalID", "other"), a, input),
    /Missing/,
  );
  assert.throws(
    () => compare(alter(b, 1, "Receiver.ExternalID", ""), a, input),
    /nonempty/,
  );
  const more = alter(b, 1, "ID", "second").split("\n")[1];
  assert.throws(() => compare(b + more + "\n", a, input), /Repeated receiver/);
  assert.throws(
    () => compare(b + more.replace(",4ba1,", ",another,") + "\n", a, input),
    /Extra payment/,
  );
  assert.throws(
    () => compare(b + base.split("\n")[1] + "\n", a, input),
    /one complete batch/,
  );
});

test("each pinned template layout can use the simple path, including the requested wallet", () => {
  const templates = JSON.parse(
    readFileSync("fixtures/exports/source.json", "utf8"),
  ).instructions;
  for (const t of templates) {
    const sample = t.path.startsWith("dev/");
    const pair = sample ? "sample" : "integration";
    const a = csv(pair + "-base"),
      b = csv(pair + "-change");
    const values: Record<string, string> = {
      id: sample ? "4ba1" : "1",
      amount: t.amounts[0],
      walletAddress: a.split("\n")[1].split(",")[13],
    };
    const input =
      t.fields.join(",") +
      "\n" +
      t.fields.map((s: string) => values[s] ?? "test").join(",");
    assert.equal(compare(b, a, input).pending, "0.1");
    if (t.fields.includes("walletAddress")) {
      assert.throws(
        () =>
          compare(alter(b, 1, "ReceiverWallet.Address", "different"), a, input),
        /wallet/,
      );
    }
  }
});

test("multiple uniquely identified receivers can be compared in different orders", () => {
  const first = csv("sample-base"),
    second = csv("sample-change");
  const extra = alter(
    alter(first, 1, "ID", "second"),
    1,
    "Receiver.ExternalID",
    "other",
  ).split("\n")[1];
  const last = alter(
    alter(second, 1, "ID", "second"),
    1,
    "Receiver.ExternalID",
    "other",
  ).split("\n")[1];
  const [header, item] = second.split("\n");
  const r = compare(
    [header, last, item].join("\n"),
    first + extra + "\n",
    "id,amount\n4ba1,.1\nother,.1",
  );
  assert.equal(r.newlyOpen, "0.2");
  assert.equal(r.count, 2);
  assert.throws(
    () =>
      compare(
        alter([header, last, item].join("\n"), 1, "Disbursement.ID", "other"),
        first + extra + "\n",
        "id,amount\n4ba1,.1\nother,.1",
      ),
    /one complete batch/,
  );
});
