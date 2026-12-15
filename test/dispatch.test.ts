import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import {
  matrixMarkdown,
  reviewMatrix,
  type Recording,
} from "../engine/matrix.js";
import { upstream } from "../engine/dispatch.js";
import { units } from "../engine/review.js";

const sample = (): Recording =>
  JSON.parse(readFileSync("fixtures/recordings/merkle.json", "utf8"));

test("the vendored package, tests and license match all pinned digests", () => {
  const dir = "third_party/stellar/";
  const entries = readFileSync(dir + "SHA256SUMS", "utf8")
    .trim()
    .split("\n");
  assert.equal(entries.length, 5);
  for (const entry of entries) {
    const [hash, path] = entry.split("  ");
    assert.equal(
      createHash("sha256")
        .update(readFileSync(dir + path))
        .digest("hex"),
      hash,
    );
  }
  assert(readFileSync(dir + "README.md", "utf8").includes(upstream));
});

test("one Merkle WASM, two dispatchers and all 16 eligibility combinations", () => {
  const m = reviewMatrix(sample());
  assert.equal(m.raw.builds[0].sha256, m.raw.builds[1].sha256);
  assert.equal(m.regressions, 11);
  assert.equal(m.holds, 11);
  assert.equal(m.gaps, 0);
  assert.equal(m.cases.length, 16);
  assert.deepEqual(
    m.raw.scenarios,
    JSON.parse(readFileSync("fixtures/merkle.json", "utf8")),
  );
  const text = matrixMarkdown(m);
  assert(text.includes("Attempts") && text.includes(upstream));
  for (const row of m.cases) {
    assert.equal(row.base.verdict, "pass");
    for (const side of row.steps) {
      const retry = side.at(-1)!;
      assert.equal(retry.claim!.status, "already-claimed");
      assert.deepEqual(retry.transfers, []);
      assert.equal(retry.reserve, "0");
      assert.equal(retry.paid, 15);
      assert.deepEqual(retry.balances, row.policy.amounts);
    }
  }
});

test("the dispatch trace explains the delay and eventual recovery", () => {
  const { steps, newlyLate } = reviewMatrix(sample()).cases[2];
  assert.equal(units(newlyLate!), "70");
  assert.deepEqual(
    steps.map((s) => s.slice(0, 4).map((t) => t.claim!.index)),
    [
      [0, 1, 2, 3],
      [0, 1, 1, 1],
    ],
  );
  assert.deepEqual(
    steps[1].slice(1, 4).map((t) => t.claim!.status),
    ["blocked", "blocked", "blocked"],
  );
  assert.deepEqual(
    steps[1].map((s) => units(s.reserve)),
    ["90", "90", "90", "90", "70", "40", "0", "0"],
  );
});

test("inconsistent roots, authorization, scheduling and outcomes stop the replay", () => {
  const a = sample();
  a.builds[1].sha256 = "a".repeat(64);
  assert.throws(() => reviewMatrix(a), /Incompatible/);
  const b = sample();
  for (const s of b.observations[1][0]) s.claim!.root = "b".repeat(64);
  assert.throws(() => reviewMatrix(b), /roots/);
  for (const change of [
    { authorized: true },
    { index: 2 },
    { status: "paid" },
    { root: "12" },
  ]) {
    const raw = sample();
    Object.assign(raw.observations[1][1][1].claim!, change);
    assert.throws(() => reviewMatrix(raw));
  }
});

test("a missing transfer requires rechecking even with a claimed bit and a paid label", () => {
  const raw = sample();
  raw.observations[0][1][1].transfers = [];
  const row = reviewMatrix(raw).cases[0];
  assert.equal(row.decision, "recheck");
  assert.equal(row.newlyLate, null);
});
