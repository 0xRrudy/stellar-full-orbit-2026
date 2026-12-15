// Regression checks for the bundled examples only. The release gate accepts
// other trajectories and does not read these snapshots.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { byEligibility, reviewMatrix, type Matrix } from "./matrix.js";
import { units } from "./review.js";

export function referenceExamples() {
  const load = (name: string) =>
    JSON.parse(readFileSync("fixtures/" + name + ".json", "utf8"));
  const reference = (
    recording: string,
    policy: string,
    size: number,
    holds: number,
  ) => {
    const m = reviewMatrix(load("recordings/" + recording));
    assert.deepEqual(m.raw.scenarios, load(policy));
    assert.equal(m.cases.length, size);
    assert.equal(m.regressions, holds);
    assert.equal(m.holds, holds);
    assert.equal(m.gaps, 0);
    assert(m.cases.every((c) => c.base.verdict === "pass"));
    return m;
  };
  const queue = reference("queue", "policies", 9, 6);
  const grants = reference("grants", "grants", 3, 0);
  const eligibility = reference("eligibility", "eligibility", 16, 11);
  const merkle = reference("merkle", "merkle", 16, 11);
  assert(merkle.dispatch && byEligibility(merkle));
  const order = byEligibility(eligibility);
  assert(order, "Incomplete coverage of trustline eligibility");
  assert.deepEqual(queue.raw.builds, eligibility.raw.builds);
  assert.deepEqual(queue.raw.builds[0], grants.raw.builds[0]);
  const amounts = [1, 2, 4, 8].map((mask) =>
    units(eligibility.cases[order[mask]].newlyLate!),
  );
  assert.deepEqual(amounts, ["90", "70", "40", "0"]);
  return { queue, grants, eligibility, amounts, merkle };
}

export function verifyLocalRun(
  queue: Matrix,
  grants: Matrix,
  eligibility: Matrix,
) {
  const examples = referenceExamples();
  for (const key of ["queue", "grants", "eligibility"] as const) {
    const fresh = { queue, grants, eligibility }[key].raw;
    const expected = examples[key].raw;
    // Rust and CLI versions can affect the compiled bytes.
    assert.deepEqual(fresh.scenarios, expected.scenarios);
    assert.deepEqual(
      fresh.observations,
      expected.observations,
      key + " outcomes differ from the recorded example",
    );
    if (fresh.builds.some((b, i) => b.sha256 !== expected.builds[i].sha256))
      console.log(
        key +
          " · The WASM hashes changed. All recorded observations still match.",
      );
  }
}
