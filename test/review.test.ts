import { test } from "node:test";
import assert from "node:assert/strict";
import { xdr } from "@stellar/stellar-sdk";
import { loadArchive, replay, comparable } from "../engine/evidence.js";
import { assess, compare, units } from "../engine/review.js";
import { type Case } from "../engine/plan.js";

const archive = loadArchive("evidence");
const { report, transactions } = replay(archive);
const run = (id: Case) =>
  structuredClone(report.runs.find((r) => r.id === id)!);
const baseline = run("baseline");
const candidate = run("fifo");

test("all recorded transactions have distinct hashes and logical IDs", () => {
  assert.equal(new Set(transactions.map((t) => t.hash)).size, 52);
  assert.equal(
    report.runs.flatMap((r) => r.steps.flatMap((s) => s.transfers)).length,
    20,
  );
  assert.deepEqual(
    baseline.claims.map((c) => c.call),
    [5, 1, 1, 1],
  );
});
test("four successful calls can still leave 90 newly late", () => {
  assert.deepEqual(compare(baseline, candidate), {
    decision: "hold",
    newlyLate: "900000000",
    delta: ["excluded", "new", "new", "new"],
  });
  assert.equal(candidate.held, "1000000000");
  assert(candidate.claims.every((c) => c.settled));
  assert.equal(candidate.retryAmount, "0");
});
test("smaller batches complete on the inclusive deadline", () => {
  const r = run("split");
  assert.deepEqual(r.curve.map(units), ["0", "20", "50", "90", "100", "100"]);
  assert.equal(compare(baseline, r).decision, "pass");
});
test("intentional waits are valid under a separate atomic policy", () => {
  assert.equal(run("atomic").verdict, "pass");
  assert.throws(() => compare(candidate, run("atomic")), /Policies/);
  assert.throws(() => compare(baseline, run("healthy")), /eligibility/);
});
test("healthy path settles in one call", () => {
  assert(run("healthy").claims.every((c) => c.call === 1));
});
test("changes distinguish persistent and improved misses", () => {
  assert.deepEqual(compare(candidate, candidate).delta, [
    "excluded",
    "existing",
    "existing",
    "existing",
  ]);
  assert.deepEqual(compare(candidate, baseline).delta, [
    "excluded",
    "improved",
    "improved",
    "improved",
  ]);
  const a = run("fifo"),
    b = run("fifo");
  a.claims[1].late = false;
  b.claims[3].late = false;
  assert.equal(compare(a, b).newlyLate, "200000000");
});
test("a missing event with full balances is inconclusive", () => {
  const t = run("split");
  t.steps[2].transfers = [];
  const r = assess(t);
  assert.equal(r.verdict, "recheck");
  assert.equal(compare(baseline, r).newlyLate, null);
  assert.equal(compare(r, candidate).decision, "hold");
});
test("a missing event cannot establish a partial atomic payment", () => {
  const t = run("atomic");
  t.steps[4].transfers.pop();
  const r = assess(t);
  assert.equal(r.verdict, "recheck");
  assert.deepEqual(r.issues, []);
  assert(r.gaps.includes("D ledger and events disagree"));
});
test("actual partial atomic settlement is a violation, even if completed later", () => {
  const t = run("atomic");
  const partial = structuredClone(t.steps[4]);
  partial.hash = "simulated-partial";
  partial.balances[3] = "0";
  partial.reserve = "400000000";
  partial.paid = 7;
  partial.transfers.pop();
  t.steps[4].transfers = t.steps[4].transfers.slice(3);
  t.steps.splice(4, 0, partial);
  const r = assess(t);
  assert.equal(r.verdict, "hold");
  assert.deepEqual(r.issues, ["Partial atomic group"]);
  assert.deepEqual(r.gaps, []);
});
test("overpayment cannot offset or inflate another claim's shortfall", () => {
  const t = run("baseline");
  // A is ineligible. C receives 31 instead of 30 and D receives 39 instead of 40.
  for (const s of t.steps) {
    s.balances[2] = "310000000";
    s.balances[3] = "390000000";
    s.paid &= ~8;
    for (const movement of s.transfers)
      movement.amount = s.balances[movement.index];
  }
  const last = t.steps[4];
  for (let i = 1; i < 4; i++)
    t.steps.splice(-1, 0, {
      ...last,
      hash: "simulated-wait-" + i,
      transfers: [],
    });
  const r = assess(t);
  assert.equal(r.verdict, "hold");
  assert(r.issues.includes("C overpaid"));
  assert(!r.claims[2].late);
  assert(r.claims[3].late);
  assert.deepEqual(r.gaps, []);
  assert.equal(compare(baseline, r).newlyLate, "10000000");
});
test("a partial payment is prohibited but only the unpaid amount is delayed", () => {
  const t = run("baseline");
  for (const s of t.steps.slice(0, 4)) {
    s.balances[2] = "250000000";
    s.reserve = "150000000";
    s.paid &= ~4;
  }
  t.steps[0].transfers.find((m) => m.index === 2)!.amount = "250000000";
  t.steps[4].transfers.push({ index: 2, amount: "50000000" });
  const r = assess(t);
  assert.equal(r.verdict, "hold");
  assert.equal(compare(baseline, r).newlyLate, "50000000");
});
test("a second settlement on retry fails even with the original balances", () => {
  const t = run("fifo");
  t.steps[5].transfers.push(t.steps[4].transfers[0]);
  const r = assess(t);
  assert(
    r.issues.includes("Additional transfer on retry") &&
      r.issues.includes("A paid twice"),
  );
  assert.equal(r.verdict, "hold");
  assert(r.gaps.length > 0);
});
test("funds and entitlement are separate checks", () => {
  const t = run("baseline");
  t.steps[0].reserve = "999";
  assert(assess(t).issues.includes("Funds do not balance"));
  t.steps[0].reserve = baseline.steps[0].reserve;
  t.steps[1].paid = 15;
  assert(assess(t).issues.includes("Outstanding claims differ from reserve"));
});
test("amounts retain integer precision", () => {
  assert.equal(units("9007199254740993"), "900719925.4740993");
  assert.equal(units("1"), "0.0000001");
  const t = run("baseline");
  t.steps[0].reserve = "0.1";
  assert.throws(() => assess(t), /amount/);
});
test("unauthorized or unattributed destinations cannot be counted", () => {
  const t = run("baseline");
  t.addresses[0] = t.addresses[1];
  assert.throws(() => assess(t), /Ambiguous/);
  const r = run("split");
  r.steps[1].transfers[0].index = -1;
  assert.throws(() => assess(r), /Unattributed/);
});
test("partial evidence, repeated calls and a missing retry do not pass", () => {
  for (const index of [1, 4, 5]) {
    const t = run("fifo");
    t.steps.splice(index, 1);
    assert.throws(() => assess(t), /sequence/);
  }
  const t = run("fifo");
  t.steps[1] = t.steps[0];
  assert.throws(() => assess(t), /Repeated/);
});
test("corrupt or mislabelled archives stop before a verdict", () => {
  const a = structuredClone(archive);
  a.network = "mainnet";
  assert.throws(() => replay(a), /Unsupported/);
  a.network = "testnet";
  a.runs.pop();
  assert.throws(() => replay(a), /Missing/);
});
test("conflicting hashes and substitution of a signed transaction fail", () => {
  const a = structuredClone(archive),
    r = a.runs[0];
  r.before[1].hash = r.before[0].hash;
  assert.throws(() => replay(a), /Duplicate/);
  r.before[1].hash = "1".repeat(64);
  assert.throws(() => replay(a), /hash mismatch/);
});
test("claim IDs, build digest and call order bind the trace", () => {
  const a = structuredClone(archive);
  a.runs[0].addresses.reverse();
  assert.throws(() => replay(a), /fresh/);
  a.runs[0].addresses.reverse();
  a.runs[0].before.reverse();
  assert.throws(() => replay(a), /order|sequence/);
  a.builds.skip.digest = a.builds.fifo.digest;
  assert.throws(() => replay(a), /digest/);
});
test("RPC timing and key enumeration may change, transfers may not", () => {
  const item = archive.runs[0].before[0];
  const meta = xdr.TransactionMeta.fromXdr(item.meta, "base64");
  assert(meta.type === "v4");
  const updated = () => comparable({ ...item, meta: meta.toXdr("base64") });
  meta.v4.diagnosticEvents.splice(0);
  meta.v4.operations[0].changes.reverse();
  assert.deepEqual(updated(), comparable(item));
  meta.v4.operations[0].events.pop();
  assert.notDeepEqual(updated(), comparable(item));
});

test("replaying with fresh accounts preserves claim outcomes and uses no old transactions", () => {
  const second = replay(loadArchive("evidence/repeat"));
  const previous = new Set(transactions.map((t) => t.hash));
  assert.equal(second.transactions.length, 52);
  assert(second.transactions.every((t) => !previous.has(t.hash)));
  assert.notEqual(report.issuer, second.report.issuer);
  report.runs.forEach((first, i) => {
    const next = second.report.runs[i];
    assert.notEqual(first.vault, next.vault);
    assert.notDeepEqual(first.addresses, next.addresses);
    assert.equal(first.digest, next.digest);
    assert.deepEqual(first.claims, next.claims);
    assert.deepEqual(first.curve, next.curve);
  });
  assert.deepEqual(
    compare(baseline, second.report.runs[1]),
    compare(baseline, candidate),
  );
});
