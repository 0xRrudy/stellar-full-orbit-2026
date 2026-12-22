import { readFileSync } from "node:fs";
import { challenge } from "../engine/preflight.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { xdr } from "@stellar/stellar-sdk";
import { enrollmentLines, loadArchive, replay } from "../engine/evidence.js";
import {
  eligibility,
  historical,
  lookup,
  source,
} from "../engine/trustlines.js";
import {
  forecast,
  planFor,
  preflightReview,
  retryBudget,
  stress,
  validateSnapshot,
} from "../engine/preflight.js";
import { experiment, sample, type Experiment } from "../engine/experiment.js";

const a = loadArchive("evidence");
const { csv, token, snapshot } = historical(a);
const original = source(csv, token);
const initial = a.runs.find((r) => r.id === "fifo")!.enroll;
const originalLines = enrollmentLines(initial, original.asset);

test("repeat preflight trials agree with full comparisons across cutoffs and blocked sets", () => {
  for (const attempts of [2, 4, 6, 12]) {
    for (const retries of [0, 2, 8, "always"] as const) {
      for (const blocked of [[], [3], [1, 2], [1, 2, 3], [1, 2, 3, 4]]) {
        const spec = { ...sample(4), attempts, retries, blocked };
        const results = stress(spec);
        assert.equal(results.trials.length, 4 - blocked.length);
        for (const trial of results.trials) {
          const comparison = experiment({
            ...spec,
            blocked: [...blocked, trial.row],
          });
          assert.deepEqual(trial.late, comparison.after.late);
          assert.equal(trial.amount, comparison.after.lateAmount);
          assert.equal(trial.eligible, comparison.eligible);
        }
      }
    }
  }
});

test("trustline capacity accounts for limits, buying liabilities and restricted authorization", () => {
  const line = { balance: 60n, limit: 100n, buying: 20n, flags: 5 };
  assert.equal(eligibility(line, 20n), "ready");
  assert.equal(eligibility(line, 21n), "capacity");
  for (const flags of [0, 2, 6])
    assert.equal(eligibility({ ...line, flags }, 1n), "unauthorized");
  assert.equal(eligibility(undefined, 1n), "missing");
  assert.throws(() => eligibility({ ...line, flags: 3 }, 1n));
  assert.throws(() => eligibility({ ...line, buying: 41n }, 1n));
});
test("the two enrollment snapshots anticipate recipient outcomes in both disjoint archives", () => {
  for (const dir of ["evidence", "evidence/repeat"]) {
    const archive = loadArchive(dir);
    const { report } = replay(archive);
    const input = historical(archive).snapshot;
    assert.deepEqual(
      input.rows.map((r) => r.status),
      ["unauthorized", "ready", "ready", "ready"],
    );
    const plan = planFor(input);
    const x = experiment({ ...plan, retries: 0 });
    for (const [id, outcome] of [
      ["fifo", x.before],
      ["baseline", x.after],
    ] as const) {
      const run = report.runs.find((r) => r.id === id)!;
      assert.deepEqual(
        outcome.settled,
        run.claims.map((c) => c.onTime),
      );
      assert.equal(outcome.held, run.held);
    }
    const { text, status, recommendation } = preflightReview(input);
    assert.equal(status, "hold");
    assert.equal(recommendation?.retries, 0);
    assert.match(text, /2 \| 20 \| Ready \| Late \| On time/);
    assert.match(text, /4 \| 40 \| Ready \| Late \| On time/);
    assert.equal(
      preflightReview(historical(archive, "healthy").snapshot).status,
      "pass",
    );
    assert.equal(input.assetId, archive.sac);
  }
});
test("a single read can return keys out of order and omit absent lines", async () => {
  let calls = 0;
  const returned = await lookup(original, async (...keys) => {
    calls++;
    assert.equal(keys.length, 4);
    const entries = keys.slice(0, 3).map((key, i) => ({
      key,
      val: xdr.LedgerEntryData.trustline(
        originalLines.get(original.rows[i].address)!,
      ),
    }));
    return { entries: entries.reverse(), latestLedger: initial.ledger };
  });
  assert.equal(calls, 1);
  assert.deepEqual(
    returned.rows.map((r) => r.status),
    ["unauthorized", "ready", "ready", "missing"],
  );
  assert.equal(
    JSON.stringify(returned).includes(original.rows[0].address),
    false,
  );
  const none = await lookup(original, async () => ({
    entries: [],
    latestLedger: 1,
  }));
  assert.equal(preflightReview(none).status, "recheck");
  assert.equal(preflightReview(none).recommendation, null);
});
test("no verdict from mismatched, duplicate, future or failed reads", async () => {
  const val = xdr.LedgerEntryData.trustline(
    originalLines.get(original.rows[0].address)!,
  );
  for (const fault of ["mismatch", "duplicate", "future", "failed"]) {
    await assert.rejects(
      lookup(original, async (...keys) => {
        if (fault === "failed") throw Error("example-secret");
        const entry = {
          key: keys[fault === "mismatch" ? 1 : 0],
          val,
          lastModifiedLedgerSeq: fault === "future" ? 101 : 99,
        };
        return {
          entries: fault === "duplicate" ? [entry, entry] : [entry],
          latestLedger: 100,
        };
      }),
      (err) => err instanceof Error && !err.message.includes("example-secret"),
    );
  }
});
test("invalid recipients, unsupported memo routing and unexpected data are rejected before lookup", () => {
  const address = original.rows[0].address;
  for (const file of [
    csv + address + ",10\n",
    csv.replace(address, a.issuer),
    csv.replace(address, "S" + "A".repeat(55)),
    "amount\n3",
    "walletAddress,amount,walletAddressMemo\n" + address + ",10,test",
    csv.replace(",10", ",0"),
    "walletAddress,amount\n" + (address + ",1\n").repeat(101),
  ])
    assert.throws(
      () => source(file, token),
      (e) => e instanceof Error && !e.message.includes(address),
    );
  assert.throws(() => source(csv, "XLM"));
  assert.throws(() => source(csv, token + ":other"));
  for (const change of [
    { rows: [] },
    { rows: [{ amount: "5", status: "ok" }] },
    { phone: "555" },
    { ledger: 0 },
    { rows: [{ ...snapshot.rows[0], address }] },
  ])
    assert.throws(() =>
      validateSnapshot({ ...snapshot, ...change } as typeof snapshot),
    );
});
test("single additional refusals are evaluated independently and the worst case replays", () => {
  const input = planFor(historical(a, "healthy").snapshot);
  const { trials, affected, worst } = stress(input);
  assert.equal(affected, 3);
  assert.deepEqual(
    trials.map((t) => t.amount),
    ["900000000", "700000000", "400000000", "0"],
  );
  assert.equal(worst?.row, 1);
  const x = stress({ ...input, retries: 1 });
  assert.equal(x.worst?.amount, "400000000");
  assert.equal(stress({ ...input, retries: 0 }).affected, 0);
  const short = stress({ ...input, blocked: [1] });
  assert.equal(short.trials.length, 3);
  assert.deepEqual(short.worst?.blocked, [1, 2]);
  assert.equal(stress({ ...input, blocked: [1, 2, 3] }).worst, null);
  assert.equal(
    stress({ ...sample(100), blocked: [], retries: "always" }).affected,
    99,
  );
});
test("retry ceiling meets the cutoff and the next larger setting fails for every four-row mask", () => {
  for (let mask = 0; mask < 16; mask++)
    for (const attempts of [1, 2, 3, 4, 5, 6, 10, 30]) {
      const spec: Experiment = {
        ...sample(4),
        blocked: [1, 2, 3, 4].filter((i) => mask & (1 << (i - 1))),
        attempts,
      };
      const { recommendation, budget } = forecast(spec);
      assert.deepEqual(budget, retryBudget(spec));
      if (!recommendation) {
        assert.notEqual(experiment(spec).after.decision, "pass");
      } else {
        assert.equal(experiment(recommendation).after.decision, "pass");
        if (recommendation.retries !== "always") {
          const r = recommendation.retries;
          assert.equal(
            experiment({ ...spec, retries: r === 8 ? "always" : r + 1 }).after
              .decision,
            "hold",
          );
        }
      }
    }
});

test("challenge preserves actual blocks and chooses the greatest eligible amount still late", () => {
  const allReady = historical(a, "healthy").snapshot;
  const found = challenge(allReady);
  assert.deepEqual(found.plan, sample(4));
  assert.equal(found.trial, 1);
  assert.equal(found.late, "900000000");
  assert.equal(challenge(snapshot).trial, null);
  const middle = {
    ...allReady,
    rows: allReady.rows.map((row, i) =>
      i === 1 ? { ...row, status: "missing" as const } : row,
    ),
  };
  assert.deepEqual(challenge(middle).plan.blocked, [2]);
  assert.throws(
    () => challenge({ ...snapshot, rows: snapshot.rows.slice(0, 1) }),
    /No eligible/,
  );
});

test("released Testnet snapshots match their sample rows and contain no recipient keys", () => {
  for (const [filename, name, expected] of [
    ["testnet", "repaired", ["ready", "ready", "ready", "ready"]],
    ["testnet-mixed", "limits", ["capacity", "missing", "ready"]],
  ] as const) {
    const raw = readFileSync("fixtures/preflight/" + name + ".json", "utf8");
    const snapshot = validateSnapshot(JSON.parse(raw));
    const input = source(
      readFileSync("fixtures/" + filename + ".csv", "utf8"),
      token,
    );
    assert.equal(snapshot.assetId, a.sac);
    assert.deepEqual(
      snapshot.rows.map((r) => r.amount),
      input.rows.map((r) => r.amount),
    );
    assert.deepEqual(
      snapshot.rows.map((r) => r.status),
      expected,
    );
    for (const row of input.rows) assert(!raw.includes(row.address));
    assert.equal(
      challenge(snapshot).late,
      name === "limits" ? "20000000" : "900000000",
    );
  }
});
