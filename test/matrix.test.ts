import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  reviewMatrix,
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
