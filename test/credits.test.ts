import { test } from "node:test";
import assert from "node:assert/strict";
import {
  copyFileSync,
  readFileSync,
  writeFileSync,
  mkdtempSync,
  mkdirSync,
  symlinkSync,
  rmSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import {
  creditReview,
  creditSummary,
  type CreditPolicy,
  type Credits,
} from "../engine/credits.js";
import { experiment } from "../engine/experiment.js";
const fixture = (name: string) =>
  JSON.parse(readFileSync("fixtures/sdp/" + name + ".json", "utf8"));
const policy: CreditPolicy = fixture("policy");
const move: Credits = fixture("move");
const retry: Credits = fixture("retry");
test("SDP amounts on one Soroban WASM · 200.05 → 100.03 → 0 late and unchanged liability", () => {
  for (const [key, amount, rows, decision] of [
    ["continuous", "2000500000", [2, 3], "hold"],
    ["retry", "1000300000", [3], "hold"],
    ["move", "0", [], "pass"],
  ] as const) {
    const input = fixture(key);
    const result = creditReview(policy, input);
    assert.deepEqual(result.late, rows);
    assert.equal(result.decision, decision);
    assert.equal(result.missing, amount);
    assert.equal(BigInt(input.held) - BigInt(amount), 1000100000n);
    assert.match(creditSummary(policy, input), /PayoutDiff/);
  }
});
test("distinguishes a blocked claim, short reserve, repeat payout and incomplete recovery", () => {
  for (const mutation of [
    (t: Credits) => (t.window[0].credit = "1"),
    (t: Credits) => (t.window[1].credit = "1000200001"),
    (t: Credits) => (t.held = "1000099999"),
    (t: Credits) => (t.recovery[0] = "0"),
    (t: Credits) => (t.finalReserve = "1"),
    (t: Credits) => (t.retry = "1"),
  ]) {
    const t = structuredClone(move);
    mutation(t);
    assert.equal(creditReview(policy, t).decision, "hold");
  }
  const short = structuredClone(move);
  short.window[1].credit = "1000199999";
  assert.equal(creditReview(policy, short).missing, "1");
  assert.equal(
    creditReview(policy, { ...move, window: retry.window }).decision,
    "hold",
  );
});
test("no eligible control never gives a green credit review", () => {
  const all = { ...policy, blocked: [1, 2, 3] };
  const t = {
    ...move,
    held: "3000600000",
    window: move.window.map(({ row }) => ({ row, credit: "0" })),
    recovery: ["1000100000", "1000200000", "1000300000"],
  };
  assert.equal(creditReview(all, t).decision, "recheck");
});
test("rechecks inconsistent slots, identities, injected fields and invalid unit strings", () => {
  for (const change of [
    { format: "unknown" },
    { window: [] },
    { window: [...move.window, move.window[0]] },
    { window: [{ row: 0, credit: "0" }, ...move.window.slice(1)] },
    { recovery: ["1000100000"] },
    { held: 1000100000 },
    { retry: "0.00" },
    { retry: "-1" },
    { decision: "pass" },
    { blocked: [] },
    { retry: "0\n::warning::x" },
  ])
    assert.throws(() =>
      creditReview(policy, { ...move, ...change } as Credits),
    );
  for (const change of [
    { attempts: 0 },
    { blocked: [1, 1] },
    { blocked: [4] },
    { amounts: [1] },
    { retries: 1 },
    { amounts: ["922337203685.4775808"] },
  ])
    assert.throws(() =>
      creditReview({ ...policy, ...change } as CreditPolicy, move),
    );
});
test("credit reviews agree with all retry settings and eight eligibility patterns on the three-row fixture", () => {
  for (let mask = 0; mask < 8; mask++) {
    const blocked = [1, 2, 3].filter((row) => mask & (1 << (row - 1)));
    for (const retries of [0, 1, 2, 3, 4, 5, 6, 7, 8, "always"] as const) {
      const p = { ...policy, blocked };
      const due = ["1000100000", "1000200000", "1000300000"];
      const plan = experiment({
        amounts: p.amounts,
        blocked,
        attempts: p.attempts,
        retries,
      }).after;
      const t = {
        ...move,
        window: plan.order.map((i) => ({
          row: i + 1,
          credit: blocked.includes(i + 1) ? "0" : due[i],
        })),
        held: plan.held,
        recovery: plan.settled.map((ok, i) => (ok ? "0" : due[i])),
      };
      const result = creditReview(p, t);
      assert.equal(result.decision, plan.decision);
      assert.equal(result.missing, plan.lateAmount);
      assert.deepEqual(result.late, plan.late);
    }
  }
});
test("standalone Node action in a separate workspace · summary, outputs, boundaries and exit codes", () => {
  const d = mkdtempSync(join(tmpdir(), "payoutdiff-action-"));
  try {
    const dir = join(d, "consumer project");
    mkdirSync(dir);
    const main = join(d, "index.mjs");
    copyFileSync(resolve("action/index.mjs"), main);
    const output = join(d, "out"),
      summary = join(d, "summary");
    writeFileSync(join(dir, "policy file.json"), JSON.stringify(policy));
    const file = "result file.json";
    const call = (trace = file) => {
      writeFileSync(output, "");
      writeFileSync(summary, "");
      const run = spawnSync(process.execPath, [main], {
        cwd: d,
        encoding: "utf8",
        env: {
          GITHUB_WORKSPACE: dir,
          INPUT_POLICY: "policy file.json",
          INPUT_TRACE: trace,
          GITHUB_OUTPUT: output,
          GITHUB_STEP_SUMMARY: summary,
        },
      });
      const md = readFileSync(summary, "utf8");
      assert.equal(run.stdout, md);
      assert.doesNotMatch(md + run.stderr, /secret-amount|consumer project/);
      return [run.status, readFileSync(output, "utf8")];
    };
    for (const [input, exit, verdict, count, units] of [
      [retry, 1, "hold", "1", "1000300000"],
      [move, 0, "pass", "0", "0"],
      ["secret-amount", 2, "recheck", "", ""],
    ] as const) {
      writeFileSync(join(dir, file), JSON.stringify(input));
      assert.deepEqual(call(), [
        exit,
        "decision=" +
          verdict +
          "\nlate-count=" +
          count +
          "\nlate-units=" +
          units +
          "\n",
      ]);
    }
    writeFileSync(join(d, "outside.json"), JSON.stringify(move));
    symlinkSync(join(d, "outside.json"), join(dir, "link.json"));
    const base = join(dir, "base");
    const proposed = join(dir, "proposed");
    mkdirSync(base);
    mkdirSync(proposed);
    writeFileSync(join(base, "credits.json"), JSON.stringify(move));
    symlinkSync(join(base, "credits.json"), join(proposed, "credits.json"));
    symlinkSync(base, join(proposed, "tests"), "dir");
    assert.equal(call("base/credits.json")[0], 0);
    for (const bad of [
      "proposed/credits.json",
      "proposed/tests/credits.json",
      "link.json",
      "../outside.json",
      "unknown",
      "",
      join(d, "outside.json"),
    ])
      assert.equal(call(bad)[0], 2);
    writeFileSync(join(dir, file), JSON.stringify(move) + " ".repeat(524288));
    assert.equal(call()[0], 2);
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});
