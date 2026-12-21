import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  reviewMatrix,
  byEligibility,
  matrixMarkdown,
  type Recording,
} from "../engine/matrix.js";
import { parseScenarios } from "../engine/scenarios.js";
import { compare, units } from "../engine/review.js";
import { loadArchive, replay } from "../engine/evidence.js";
const read = (file: string) =>
  JSON.parse(readFileSync("fixtures/" + file + ".json", "utf8"));
const queue = () => read("recordings/queue") as Recording;
const matrix = reviewMatrix(queue());
test("all comparisons use the same predeclared conditions on both builds", () => {
  assert.deepEqual(matrix.raw.scenarios, read("policies"));
  assert.equal(matrix.cases.length, 9);
  assert.equal(matrix.holds, 6);
  assert.equal(matrix.gaps, 0);
  assert.equal(matrix.regressions, 6);
  assert(matrix.cases.every((c) => c.base.verdict === "pass"));
  assert.deepEqual(
    matrix.cases.map((c) => units(c.newlyLate!)),
    ["90", "90", "0", "0", "70", "0", "60", "40", "52.4999999"],
  );
});
test("independent reproduction of all five recorded Testnet runs in the local host", () => {
  const { report } = replay(loadArchive("evidence"));
  const matching = [
    [0, 0],
    [0, 1],
    [1, 0],
    [2, 0],
    [3, 0],
  ];
  report.runs.forEach((run, i) => {
    const [row, side] = matching[i];
    assert.equal(run.digest, matrix.raw.builds[side].sha256);
    assert.deepEqual(
      run.steps.map(({ phase, paid, balances, reserve, transfers }) => ({
        phase,
        paid,
        balances,
        reserve,
        transfers,
      })),
      matrix.raw.observations[row][side],
    );
  });
});
test("three independent grant rounds have the same outcome through a different adapter", () => {
  const result = reviewMatrix(read("recordings/grants"));
  assert.deepEqual(result.raw.scenarios, read("grants"));
  assert.equal(result.decision, "pass");
  assert.equal(result.raw.builds[1].adapter, "grants");
  assert.equal(result.cases.length, 3);
  assert(
    result.cases.every(
      (c) => c.newlyLate === "0" && c.candidate.retryAmount === "0",
    ),
  );
});
test("policies accept minimum units without rounding", () => {
  const [row] = read("policies");
  const [{ policy }] = parseScenarios([
    { ...row, amounts: ["0.0000001", "0.001", "1", "22.000001"] },
  ]);
  assert.deepEqual(policy.amounts, ["1", "10000", "10000000", "220000010"]);
});
test("unknown fields, contradictory policies and invalid amounts stop the run", () => {
  const [row] = read("policies");
  for (const change of [
    { typo: true },
    { deadline: 0 },
    { deadline: 9 },
    { deadline: 1.5 },
    { policy: "atomic", batch: 1 },
    { batch: 0 },
    { amounts: ["-1", "2", "3", "4"] },
    { amounts: ["0.00000001", "2", "3", "4"] },
    { amounts: ["922337203685", "1", "2", "3"] },
    { blocked: ["E"] },
    { blocked: ["A", "A"] },
  ]) {
    assert.throws(() => parseScenarios([{ ...row, ...change }]));
  }
  assert.throws(() => parseScenarios([row, row]));
  assert.throws(() => parseScenarios([]));
});
test("substituting a different deadline or blocked role stops a comparison", () => {
  const origin = matrix.cases[0].base;
  for (const change of [
    { deadline: 3 },
    { blocked: [false, true, false, false] },
  ]) {
    assert.throws(
      () =>
        compare(origin, { ...origin, policy: { ...origin.policy, ...change } }),
      /Policies/,
    );
  }
});
test("missing local rows, invalid masks and empty claim pairs are rejected", () => {
  const t = queue();
  t.observations.pop();
  assert.throws(() => reviewMatrix(t), /Missing scenario/);
  const u = queue();
  u.observations[0][1][0].paid = 16;
  assert.throws(() => reviewMatrix(u), /mask/);
  const v = queue();
  v.observations[0].pop();
  assert.throws(() => reviewMatrix(v), /Both/);
});
test("importing results recomputes the verdict, including gaps", () => {
  const raw = queue();
  const edited = { ...raw, decision: "pass" };
  assert.equal(reviewMatrix(edited).decision, "hold");
  const grant = read("recordings/grants");
  grant.observations[0][1][0].transfers.pop();
  assert.equal(reviewMatrix(grant).decision, "recheck");
});
test("a four-call batch can need all four repair calls", () => {
  const r = matrix.cases[1];
  assert.equal(r.steps[1].filter((s) => s.phase === "recovery").length, 4);
  assert.equal(r.candidate.retryAmount, "0");
  assert(r.candidate.claims.every((c) => c.settled));
  assert.equal(r.decision, "hold");
});
test("local reports never present simulated calls as live transactions", () => {
  const text = matrixMarkdown(matrix);
  assert(text.includes("Local Soroban host") && text.includes("70 (C, D)"));
  assert(!text.includes("stellar.expert") && !text.includes("Testnet"));
});
test("all 16 eligibility patterns match the expected FIFO prefix, including no one eligible", () => {
  const raw = read("recordings/eligibility");
  assert.deepEqual(raw.scenarios, read("eligibility"));
  const rows = reviewMatrix(raw);
  assert.equal(rows.regressions, 11);
  assert.equal(rows.holds, 11);
  assert.equal(rows.gaps, 0);
  const order = byEligibility(rows)!;
  assert.equal(new Set(order).size, 16);
  for (const [mask, index] of order.entries()) {
    const row = rows.cases[index];
    assert.equal(row.base.verdict, "pass");
    assert.equal(row.candidate.retryAmount, "0");
    assert(row.candidate.claims.every((c) => c.settled));
    for (const [i, change] of row.delta.entries()) {
      const blocked = Boolean(mask & (1 << i));
      const earlierBlocked = Boolean(mask & ((1 << i) - 1));
      assert.equal(
        change,
        blocked ? "excluded" : earlierBlocked ? "new" : "on time",
      );
    }
  }
});
test("the eligibility map needs distinct masks and identical non-eligibility inputs", () => {
  const m = reviewMatrix(read("recordings/eligibility"));
  m.cases.reverse();
  assert.equal(byEligibility(m)![1], 14);
  m.cases[0].policy.batch = 2;
  assert.equal(byEligibility(m), null);
  m.cases[0] = m.cases[1];
  assert.equal(byEligibility(m), null);
  assert.equal(byEligibility(matrix), null);
});
test("fixing the reference FIFO clears the hold and identifies the three improved claims", () => {
  const raw = queue();
  raw.builds.reverse();
  for (const pair of raw.observations) pair.reverse();
  const m = reviewMatrix(raw);
  assert.equal(m.decision, "pass");
  assert.equal(m.regressions, 0);
  assert.deepEqual(m.cases[0].delta, [
    "excluded",
    "improved",
    "improved",
    "improved",
  ]);
  assert.match(matrixMarkdown(m), /B improved/);
});
test("a pre-existing violation holds the release with zero newly late amount", () => {
  const raw = queue();
  raw.builds[0] = raw.builds[1];
  for (const pair of raw.observations) pair[0] = pair[1];
  const m = reviewMatrix(raw);
  assert.equal(m.decision, "hold");
  assert.equal(m.holds, 6);
  assert.equal(m.regressions, 0);
  assert.equal(m.cases[0].newlyLate, "0");
  assert.equal(m.cases[0].delta[1], "existing");
});
test("local downloads omit arbitrary metadata and stale verdicts at every level", () => {
  const pristine = read("recordings/merkle");
  const incoming = structuredClone(pristine);
  const step = incoming.observations[0][0][0];
  for (const row of [
    incoming,
    incoming.builds[0],
    step,
    step.claim,
    step.transfers[0],
  ]) {
    Object.assign(row, { decision: "pass", privateMemo: "do-not-export" });
  }
  const reviewed = reviewMatrix(incoming);
  assert.equal(reviewed.decision, "hold");
  assert.deepEqual(reviewed.raw, pristine);
  assert(!JSON.stringify(reviewed).includes("do-not-export"));
});
