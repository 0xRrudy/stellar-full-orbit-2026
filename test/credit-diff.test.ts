import { test } from "node:test";
import assert from "node:assert/strict";
import { join, resolve } from "node:path";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import type { CreditPolicy, Credits } from "../engine/credits.js";
import {
  compareCredits,
  comparisonCsv,
  comparisonSummary,
  readCreditInput,
} from "../engine/credit-diff.js";

const fixture = (key: string) =>
  readCreditInput(readFileSync("fixtures/equal/" + key + ".json", "utf8"));
const policy: CreditPolicy = fixture("policy");
const base: Credits = fixture("base");
const change: Credits = fixture("change");
const fix: Credits = fixture("fix");

test("equal totals do not cancel a newly late 45 DEMO claim", () => {
  const delta = compareCredits(policy, base, change);
  assert.equal(base.held, change.held);
  assert.equal(delta.before.missing, delta.after.missing);
  assert.equal(delta.newShortfall, "450000000");
  assert.equal(delta.priorShortfall, "450000000");
  assert.equal(delta.firstChange, 3);
  assert.deepEqual(delta.newlyLate, [2]);
  assert.deepEqual(delta.noLongerLate, [3]);
  const summary = comparisonSummary(policy, base, change);
  assert.match(summary, /Same total shortfall/);
  assert.ok(summary.includes("| Paid by cutoff | 45 | 45 |"));
  assert.ok(summary.includes("| Paid during recovery | 55 | 55 |"));
  assert.ok(summary.includes("Recovery changed for rows · 2, 3"));
  const repaired = compareCredits(policy, base, fix);
  assert.equal(repaired.after.decision, "pass");
  assert.equal(repaired.firstChange, 2);
  assert.equal(repaired.newShortfall, "0");
  assert.deepEqual(repaired.noLongerLate, [3]);
  assert.equal(fix.held, "100000000");
});
test("the linked HOLD and PASS reports match the current evaluator", () => {
  for (const [name, trace] of [
    ["change", change],
    ["fix", fix],
  ] as const) {
    const report = readFileSync("fixtures/equal/" + name + ".md", "utf8");
    assert.equal(
      report.replaceAll("\r\n", "\n").trimEnd(),
      comparisonSummary(policy, base, trace).trimEnd(),
    );
  }
});

test("CSV covers all rows and retains single-unit differences across large claims", () => {
  const sample = comparisonCsv(policy, base, change).trim().split("\r\n");
  assert.deepEqual(sample.slice(1), [
    "1,10,yes,0,0,no,10,0,0,no,10",
    "2,45,no,45,1,no,0,0,0,yes,45",
    "3,45,no,0,0,yes,45,45,1,no,0",
  ]);
  const amounts = Array<string>(1000).fill("1");
  amounts[999] = "700000000001.0000001";
  const many = { ...policy, attempts: 1, blocked: [], amounts };
  const original = {
    ...base,
    window: [{ row: 1000, credit: "7000000000010000001" }],
    recovery: [...Array<string>(999).fill("10000000"), "0"],
    held: "9990000000",
  };
  const short = {
    ...original,
    window: [{ row: 1000, credit: "7000000000010000000" }],
  };
  const csv = comparisonCsv(many, original, short).trim().split("\r\n");
  assert.equal(csv.length, 1001);
  assert.equal(
    csv.at(-1),
    "1000,700000000001.0000001,no,700000000001.0000001,1,no,0,700000000001,1,yes,0",
  );
  assert.throws(() => comparisonCsv(many, original, { ...short, retry: "=1" }));
});
test("a matching cutoff never clears an outstanding claim or a recovery defect", () => {
  const same = compareCredits(policy, base, base);
  assert.equal(same.firstChange, null);
  assert.deepEqual(same.stillLate, [3]);
  assert.equal(same.after.decision, "hold");
  for (const changed of [
    { retry: "1" },
    { finalReserve: "1" },
    { recovery: ["0", "0", "0"] },
  ]) {
    const damaged = { ...fix, ...changed };
    const result = compareCredits(policy, fix, damaged);
    assert.equal(result.firstChange, null);
    assert.equal(result.after.decision, "hold");
    const summary = comparisonSummary(policy, fix, damaged);
    assert.match(summary, /All attempts through the cutoff match/);
    assert.ok(summary.includes("| Decision | PASS | HOLD |"));
    assert.ok(
      summary.includes(
        changed.retry
          ? "| Extra on retry | 0 | 0.0000001 |"
          : changed.finalReserve
            ? "| Final reserve | 0 | 0.0000001 |"
            : "| Paid during recovery | 10 | 0 |",
      ),
    );
  }
  const partial = structuredClone(fix);
  partial.window[2].credit = "449999999";
  assert.equal(compareCredits(policy, fix, partial).newShortfall, "1");
  assert.equal(compareCredits(policy, fix, partial).firstChange, 3);
});
test("5,832 ordered comparisons agree with an independent set of fully paid rows", () => {
  const ids = [1, 2, 3];
  const orders = ids.flatMap((a) =>
    ids.flatMap((b) => ids.map((c) => [a, b, c])),
  );
  const due = [100000000n, 450000000n, 450000000n];
  let checked = 0;
  for (let mask = 0; mask < 8; mask++) {
    const blocked = ids.filter((row) => mask & (1 << (row - 1)));
    const eligible = ids.filter((row) => !blocked.includes(row));
    const inputs = orders.map((order) => {
      const late = eligible.filter((row) => !order.includes(row));
      const recovery = ids.map((row) =>
        late.includes(row) || blocked.includes(row) ? due[row - 1] : 0n,
      );
      const trace: Credits = {
        ...fix,
        window: order.map((row, i) => ({
          row,
          credit:
            eligible.includes(row) && order.indexOf(row) === i
              ? String(due[row - 1])
              : "0",
        })),
        held: String(recovery.reduce((a, b) => a + b)),
        recovery: recovery.map(String),
      };
      return { late, trace };
    });
    for (const a of inputs)
      for (const b of inputs) {
        const result = compareCredits({ ...policy, blocked }, a.trace, b.trace);
        const added = b.late.filter((row) => !a.late.includes(row));
        assert.equal(
          result.after.decision,
          b.late.length ? "hold" : eligible.length ? "pass" : "recheck",
        );
        assert.deepEqual(result.newlyLate, added);
        assert.deepEqual(
          result.stillLate,
          a.late.filter((row) => b.late.includes(row)),
        );
        assert.deepEqual(
          result.noLongerLate,
          a.late.filter((row) => !b.late.includes(row)),
        );
        assert.equal(
          result.newShortfall,
          String(added.reduce((sum, row) => sum + due[row - 1], 0n)),
        );
        checked++;
      }
  }
  assert.equal(checked, 5832);
});
test("strict review inputs reject ambiguous fields, rounded row IDs and oversized files", () => {
  for (const raw of [
    '{"attempts":1,"attempts":3}',
    '{"window":[{"row":2,"r\\u006fw":3}]}',
    '{"row":1.00000000000000001}',
    '{"attempts":3e0}',
    '{"attempts":0}',
    "[]".padEnd(524289),
    '{"synthetic-private-input"',
  ])
    assert.throws(
      () => readCreditInput(raw),
      (error) => !String(error).includes("synthetic-private-input"),
    );
  assert.deepEqual(
    readCreditInput('{"test":"{}\\\"","quoted\\\"key":[{"row":1},{"row":2}]}'),
    { test: '{}"', 'quoted"key': [{ row: 1 }, { row: 2 }] },
  );
});
test("maximum 1,000-row comparison fits a compact summary and preserves the last row", () => {
  const p = {
    ...policy,
    amounts: Array(1000).fill("0.0000001"),
    attempts: 4000,
  };
  const t: Credits = {
    ...base,
    window: Array.from({ length: 4000 }, () => ({ row: 1, credit: "0" })),
    held: "1000",
    recovery: Array(1000).fill("1"),
  };
  const prior = structuredClone(t);
  prior.window[3999] = { row: 1000, credit: "1" };
  prior.held = "999";
  prior.recovery[999] = "0";
  const result = compareCredits(p, prior, readCreditInput(JSON.stringify(t)));
  assert.equal(result.firstChange, 4000);
  assert.deepEqual(result.newlyLate, [1000]);
  assert.equal(result.stillLate.length, 998);
  assert.ok(comparisonSummary(p, prior, t).length < 2200);
});
test("standalone paired CLI and Action mirror the browser and fail closed on bad baselines", () => {
  const cwd = mkdtempSync(join(tmpdir(), "paired-review-"));
  try {
    for (const data of ["policy", "base", "change", "fix"])
      writeFileSync(join(cwd, data), JSON.stringify(fixture(data)));
    writeFileSync(join(cwd, "bad"), '{"private-test":true}');
    const output = join(cwd, "output");
    const run = (args: string[], prior = "base") => {
      writeFileSync(output, "");
      const proc = spawnSync(
        process.execPath,
        [resolve("action/index.mjs"), ...args],
        {
          cwd,
          encoding: "utf8",
          env: {
            GITHUB_OUTPUT: output,
            INPUT_POLICY: "policy",
            INPUT_TRACE: "change",
            INPUT_BASELINE: prior,
          },
        },
      );
      assert.doesNotMatch(proc.stdout + proc.stderr, /private-test/);
      return { ...proc, output: readFileSync(output, "utf8") };
    };
    const main = run([]);
    assert.equal(main.status, 1);
    assert.equal(main.stdout, comparisonSummary(policy, base, change) + "\n");
    assert.match(
      main.output,
      /new-late-count=1\nnew-late-units=450000000\nno-longer-late-count=1\nstill-late-count=0\nfirst-change=3\n/,
    );
    assert.equal(run(["policy", "fix", "--baseline", "base"]).status, 0);
    assert.equal(run([], "bad").status, 2);
    for (const args of [
      ["--baseline"],
      ["--baseline", ""],
      ["--baseline", "missing"],
      ["--baseline", "bad"],
      ["--base", "base"],
      ["--baseline", "../private-test"],
      ["--baseline", "base", "--baseline", "base"],
    ]) {
      const result = run(["policy", "fix", ...args]);
      assert.equal(result.status, 2);
      assert.equal(
        result.output,
        "decision=recheck\nlate-count=\nlate-units=\n",
      );
    }
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
