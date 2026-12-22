import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  sample,
  schedule,
  experiment,
  checkHost,
  hostMarkdown,
  type HostComparison,
} from "../engine/experiment.js";
import { diagnose } from "../engine/diagnosis.js";
import { totals } from "../engine/cost.js";
import { loadArchive, replay } from "../engine/evidence.js";
import { readAmounts } from "../engine/payroll.js";
import { reviewMatrix } from "../engine/matrix.js";
import { units } from "../engine/review.js";

const bench = (n: number): HostComparison =>
  JSON.parse(readFileSync("fixtures/bench/run-" + n + ".json", "utf8"));
const matrix = (name: string) =>
  reviewMatrix(
    JSON.parse(readFileSync("fixtures/recordings/" + name + ".json", "utf8")),
  );

test("alternating 4,000 attempts and one-row plans leaves no prior flags, slots or settlement", () => {
  const large = { ...sample(1000), attempts: 4000, blocked: [1, 1000] };
  const first = schedule(large);
  const original = structuredClone(first);
  for (let round = 0; round < 8; round++) {
    const small = schedule({ ...sample(1), blocked: [], attempts: 4000 });
    assert.deepEqual(small.order, [0]);
    assert.deepEqual(small.settled, [true]);
    assert.equal(small.decision, "pass");
    assert.equal(schedule(sample(1)).decision, "recheck");
    const allReady = schedule({ ...large, blocked: [] });
    assert.equal(allReady.order.length, 1000);
    assert.equal(allReady.held, "0");
    assert.equal(allReady.settled[999], true);
    assert.deepEqual(schedule(large), original);
  }
  assert.equal(first.order.length, 4000);
  assert.equal(first.held, "20000000");
  assert.deepEqual(first, original);
});

test("browser WASM order matches both real claim traces for every authorization pattern", () => {
  for (const row of matrix("merkle").cases) {
    const result = experiment({
      ...sample(4),
      blocked: row.policy.blocked.flatMap((v, i) => (v ? [i + 1] : [])),
    });
    for (const [i, r] of [result.after, result.before].entries()) {
      assert.deepEqual(
        r.order,
        row.steps[i].slice(0, 4).map((s) => s.claim!.index),
      );
      assert.equal(r.held, row.steps[i][3].reserve);
    }
    assert.equal(result.avoided, row.newlyLate);
  }
});
test("invalid policy amounts identify the first affected row without exposing its contents", () => {
  for (const amount of ["private-input", "1.00000001", "0", ""]) {
    const spec = { ...sample(4), amounts: ["0.0000001", amount, "0", "2"] };
    assert.throws(
      () => experiment(spec),
      (error: Error) => {
        assert.match(error.message, /^Amount in row 2 · /);
        assert.doesNotMatch(error.message, /private-input|1\.00000001/);
        return true;
      },
    );
  }
});
test("a bounded retry can fix some delays without meeting the policy", () => {
  const spec = { ...sample(4), retries: 1 };
  const result = experiment(spec);
  assert.deepEqual(result.after.order, [0, 0, 1, 2]);
  assert.deepEqual(result.after.late, [4]);
  assert.equal(units(result.avoided), "50");
  assert.equal(result.after.decision, "hold");
  assert.equal(experiment({ ...spec, attempts: 5 }).after.decision, "pass");
  assert.equal(experiment({ ...spec, retries: "always" }).firstChange, null);
  assert.equal(
    experiment({ ...spec, blocked: [], attempts: 100 }).after.order.length,
    4,
  );
  assert.equal(experiment({ ...spec, attempts: 2 }).minimum, 4);
  assert.match(experiment({ ...spec, attempts: 2 }).note, /at least 4/);
});
test("browser and local host agree at 10, 100 and 1,000 with a single blocked first row", () => {
  for (const n of [10, 100, 1000]) {
    const data = bench(n);
    assert.deepEqual(data.spec, sample(n));
    const r = checkHost(data);
    assert.equal(r.before.late.length, n - 1);
    assert.equal(r.after.late.length, 0);
    assert.equal(units(r.avoided), String(n - 1));
    assert.match(hostMarkdown(data), /PASS/);
  }
});
test("the host replay rejects altered timings, attempts, settlement and roots", () => {
  for (const patch of [
    { cpu: [0, 0, 0] },
    { order: [] },
    { settled: [true] },
    { root: "1".repeat(64) },
    { retry: "paid" },
    { finalReserve: "1" },
    { windowMs: -1 },
  ]) {
    const raw = bench(10);
    Object.assign(raw.readings[0], patch);
    assert.throws(() => checkHost(raw));
  }
});
test("scale CSV uses the same precision and supports a single 1,000-row distribution", () => {
  const amounts = readAmounts("amount\n" + "0.0000001\n".repeat(1000));
  assert.equal(
    units(experiment({ ...sample(1000), amounts }).avoided),
    "0.0000999",
  );
  assert.throws(() => readAmounts("amount\n" + "1\n".repeat(1001)));
  for (const bad of [
    { blocked: [0] },
    { blocked: [1, 1] },
    { blocked: [5] },
    { attempts: 0 },
    { attempts: 4001 },
    { retries: 9 },
    { amounts: ["1.00000001"] },
  ]) {
    assert.throws(() => experiment({ ...sample(4), ...bad }));
  }
});
test("retry cap matches an independent queue implementation and never pays a blocked recipient", () => {
  for (let i = 1; i <= 48; i++) {
    const n = (i % 13) + 1;
    const blocked = Array.from({ length: n }, (_, v) => v + 1).filter(
      (v) => (v * i) % 7 < 3,
    );
    const tries = i % 9;
    const input = { ...sample(n), blocked, attempts: n * 3, retries: tries };
    const r = experiment(input).after;
    const waiting = Array.from({ length: n }, (_, i) => i + 1);
    const reference: number[] = [];
    while (waiting.length && reference.length < input.attempts) {
      const id = waiting.shift()!;
      reference.push(id - 1);
      if (blocked.includes(id)) {
        for (let j = 0; j < tries && reference.length < input.attempts; j++)
          reference.push(id - 1);
        waiting.push(id);
      }
    }
    assert.deepEqual(r.order, reference);
  }
});
test("measured fees are lower for stalled processing but nearly identical after recovery", () => {
  const [a, b] = replay(loadArchive("evidence")).report.runs;
  assert.deepEqual(totals(a), {
    count: 4,
    charged: 47832n,
    resource: 47432n,
    instructionLimit: 4815036,
  });
  assert.equal(totals(b).charged, 42024n);
  assert.equal(totals(a, true).charged, 69369n);
  assert.equal(totals(b, true).charged, 69360n);
  a.steps[0].cost!.resource = "99999999";
  assert.throws(() => totals(a));
});
test("diagnosis distinguishes a blocked prefix, recovery, funding and missing evidence", () => {
  const row = matrix("queue").cases[0];
  const a = row.base,
    b = row.candidate;
  assert.match(diagnose(a, b).title, /head-of-line/);
  assert.match(diagnose(b, a).title, /resolved/);
  assert.match(diagnose(a, { ...b, gaps: ["missing"] }).title, /Incomplete/);
  assert.match(
    diagnose(a, { ...b, issues: ["Funds do not balance"] }).title,
    /violation/,
  );
});

test("a distribution with no eligible recipient cannot certify on-time payment", () => {
  const result = experiment({ ...sample(4), blocked: [1, 2, 3, 4] });
  assert.equal(result.after.decision, "recheck");
  assert.equal(result.eligible, 0);
  assert.equal(result.after.held, "1000000000");
  assert.match(result.note, /No eligible/);
});
test("import rejects unexpected metadata and internally inconsistent CPU reports", () => {
  const extra = bench(10);
  Object.assign(extra.spec, { email: "test@example.invalid" });
  assert.throws(() => checkHost(extra));
  for (const patch of [
    { peak: 1 },
    { cpu: [100, 0, 1] },
    { root: ["0".repeat(64)] },
  ]) {
    const raw = bench(10);
    Object.assign(raw.readings[0], patch);
    assert.throws(() => checkHost(raw));
  }
});

test("a refusal in row two keeps its reserve outside the delayed amount", () => {
  const amounts = readAmounts(readFileSync("fixtures/second-row.csv", "utf8"));
  const cases = [
    ["always", "82.5", "0", "87.5"],
    [1, "61.25", "21.25", "66.25"],
    [0, "0", "82.5", "5"],
  ] as const;
  for (const [retries, late, avoided, held] of cases) {
    const result = experiment({ amounts, retries, attempts: 4, blocked: [2] });
    assert.equal(units(result.after.lateAmount), late);
    assert.equal(units(result.avoided), avoided);
    assert.equal(units(result.after.held), held);
    assert.equal(result.after.decision, retries === 0 ? "pass" : "hold");
  }
});
