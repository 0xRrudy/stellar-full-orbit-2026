import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  creditReview,
  creditSummary,
  type CreditPolicy,
  type Credits,
} from "./credits.js";
import { compareCredits, comparisonSummary } from "./credit-diff.js";
import { experiment, prepare } from "./experiment.js";
import { units } from "./review.js";
import { checkSchedules } from "./check-schedules.js";

export function runCase() {
  const wasm = ".local/merkle/soroban_merkle_distribution_contract.wasm";
  const digest = () =>
    createHash("sha256").update(readFileSync(wasm)).digest("hex");
  const sha256 = digest();
  const path = mkdtempSync(".local/sdp-");
  const load = (name: string) =>
    JSON.parse(readFileSync(join("fixtures/sdp", name + ".json"), "utf8"));
  const save = (name: string, value: unknown) =>
    writeFileSync(
      join(path, name + ".json"),
      JSON.stringify(value, null, 2) + "\n",
    );
  function record(input: ReturnType<typeof prepare> & { dispatch?: number[] }) {
    const proc = spawnSync(
      "cargo",
      [
        "run",
        "--quiet",
        "--locked",
        "--example",
        "runner",
        "--",
        "--credits",
        wasm,
      ],
      {
        encoding: "utf8",
        input: JSON.stringify(input),
        timeout: 600000,
      },
    );
    if (proc.error) throw proc.error;
    assert.equal(proc.status, 0, proc.stderr.slice(0, 500));
    const observed: { root: string; trace: Credits } = JSON.parse(proc.stdout);
    assert.match(observed.root, /^[a-f0-9]{64}$/);
    return observed;
  }
  const policy: CreditPolicy = load("policy");
  assert.deepEqual(policy, {
    format: "payoutdiff.policy.v1",
    amounts: ["100.01", "100.02", "100.03"],
    blocked: [1],
    attempts: 3,
  });
  save("policy", policy);
  let root: string | undefined;
  const cases = [
    ["continuous", [1], "always", "hold", "200.05"],
    ["retry", [1], 1, "hold", "100.03"],
    ["move", [1], 0, "pass", "0"],
    ["middle", [2], 1, "hold", "100.03"],
    ["last", [3], 1, "pass", "0"],
    ["ready", [], 1, "pass", "0"],
    ["none", [1, 2, 3], 1, "recheck", "0"],
  ] as const;
  for (const [name, rows, retries, decision, missing] of cases) {
    const trial = { ...policy, blocked: [...rows] };
    const spec = {
      amounts: policy.amounts,
      attempts: policy.attempts,
      blocked: trial.blocked,
      retries,
    };
    const observed = record(prepare(spec));
    root ??= observed.root;
    assert.equal(observed.root, root, "Distribution root changed");
    const t = observed.trace;
    const review = creditReview(trial, t);
    const expected = experiment(spec).after;
    assert.equal(review.decision, decision);
    assert.equal(units(review.missing), missing);
    assert.equal(expected.decision, decision);
    assert.deepEqual(
      t.window.map((s) => s.row - 1),
      expected.order,
    );
    assert.deepEqual(review.late, expected.late);
    assert.equal(t.held, expected.held);
    assert.equal(review.missing, expected.lateAmount);
    assert.equal(t.retry, "0");
    assert.equal(t.finalReserve, "0");
    save(name, t);
    if (trial.blocked[0] !== 1 || trial.blocked.length !== 1)
      save(name + "-policy", trial);
    writeFileSync(join(path, name + ".md"), creditSummary(trial, t));
    console.log(
      name,
      t.window.map((s) => s.row).join(" → "),
      review.decision.toUpperCase(),
      missing,
      "DEMO late",
    );
    if (["continuous", "retry", "move"].includes(name))
      assert.deepEqual(t, load(name), "Recorded host credits differ");
  }

  console.log("Shared Merkle root", root, "\nLocal WASM", sha256);
  const reference = load("reference");
  assert.equal(root, reference.root);
  if (sha256 !== reference.sha256)
    console.log(
      "This build has different WASM bytes. The recorded transfers still match.",
    );
  save("reference", { root, sha256 });
  // Synthetic twin amounts make an aggregate-only check blind to a swap.
  // Keep the leaf order fixed. Only the order of claim submissions varies.
  const equal = (name: string) =>
    JSON.parse(readFileSync(join("fixtures/equal", name + ".json"), "utf8"));
  const terms: CreditPolicy = equal("policy");
  assert.deepEqual(terms, { ...policy, amounts: ["10", "45", "45"] });
  const spec = prepare({
    amounts: terms.amounts,
    blocked: terms.blocked,
    attempts: terms.attempts,
    retries: 0,
  });
  const referenceEqual = equal("reference");
  assert.equal(referenceEqual.sha256, reference.sha256);
  save("equal-policy", terms);
  save("equal-reference", { root: referenceEqual.root, sha256 });
  const capture = (name: string, dispatch: number[]) => {
    const observed = record({ ...spec, dispatch });
    assert.equal(
      observed.root,
      referenceEqual.root,
      "Changed recipient mapping",
    );
    const t = observed.trace;
    assert.deepEqual(
      t.window.map((s) => s.row),
      dispatch,
    );
    assert.deepEqual(t, equal(name), "Recorded schedule differs");
    save("equal-" + name, t);
    const result = creditReview(terms, t);
    console.log(
      name,
      dispatch.join(" → "),
      result.decision.toUpperCase(),
      "late rows",
      result.late.join(", ") || "none",
    );
    return t;
  };
  const base = capture("base", [1, 1, 2]);
  const change = capture("change", [1, 1, 3]);
  const fix = capture("fix", [1, 2, 3]);
  const delta = compareCredits(terms, base, change);
  assert.equal(delta.before.missing, delta.after.missing);
  assert.equal(delta.newShortfall, "450000000");
  assert.equal(delta.firstChange, 3);
  assert.deepEqual(delta.newlyLate, [2]);
  assert.deepEqual(delta.noLongerLate, [3]);
  assert.equal(compareCredits(terms, base, fix).after.decision, "pass");
  for (const [name, t] of [
    ["change", change],
    ["fix", fix],
  ] as const)
    writeFileSync(
      join(path, "equal-" + name + ".md"),
      comparisonSummary(terms, base, t),
    );
  assert.equal(sha256, digest(), "WASM changed during the comparison");
  console.log(
    "Ten local Soroban trials reproduced. Credit traces saved in " + path,
  );
  checkSchedules({ record, sha256 });
  assert.equal(sha256, digest(), "WASM changed while recording schedules");
}
