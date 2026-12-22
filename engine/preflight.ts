import {
  experiment,
  prepare,
  schedule,
  type Experiment,
} from "./experiment.js";
import { units } from "./review.js";
import { valid } from "./scenarios.js";

export const states = {
  ready: "Ready",
  missing: "No trustline",
  unauthorized: "Not authorized",
  capacity: "Limit too low",
} as const;
export type Reason = keyof typeof states;
export type Snapshot = {
  format: "payoutdiff.preflight.v1";
  ledger: number;
  code: string;
  assetId: string;
  rows: { amount: string; status: Reason }[];
};
export function validateSnapshot(s: Snapshot) {
  valid(
    s?.format === "payoutdiff.preflight.v1" &&
      Object.keys(s).sort().join() === "assetId,code,format,ledger,rows" &&
      Number.isSafeInteger(s.ledger) &&
      s.ledger > 0 &&
      typeof s.code === "string" &&
      /^[a-zA-Z0-9]{1,12}$/.test(s.code) &&
      typeof s.assetId === "string" &&
      /^C[A-Z2-7]{55}$/.test(s.assetId) &&
      Array.isArray(s.rows) &&
      s.rows.length >= 1 &&
      s.rows.length <= 100 &&
      s.rows.every(
        (r) =>
          r &&
          Object.keys(r).sort().join() === "amount,status" &&
          typeof r.status === "string" &&
          Object.hasOwn(states, r.status),
      ),
    "Expected a Testnet preflight file with 1–100 rows",
  );
  prepare(planFor(s));
  return s;
}
export function planFor(snapshot: Snapshot): Experiment {
  return {
    amounts: snapshot.rows.map((r) => r.amount),
    blocked: snapshot.rows.flatMap((r, i) =>
      r.status === "ready" ? [] : [i + 1],
    ),
    attempts: snapshot.rows.length,
    retries: "always",
  };
}

// In the first pass each row through the last eligible row costs one
// attempt, plus the extra retries at each earlier refusal. No later
// retry can settle an eligible row that was skipped during this pass.
export function retryBudget(spec: Experiment) {
  const input = prepare(spec);
  const last = input.blocked.lastIndexOf(false) + 1;
  const refusals = input.blocked.slice(0, last).filter(Boolean).length;
  if (!last) return { kind: "empty" } as const;
  if (spec.attempts < last) return { kind: "short", minimum: last } as const;
  if (!refusals) return { kind: "unbounded" } as const;
  return {
    kind: "bounded",
    cap: Math.min(8, Math.floor((spec.attempts - last) / refusals)),
  } as const;
}
export function forecast(spec: Experiment) {
  const result = experiment(spec);
  const budget = retryBudget(spec);
  const next =
    budget.kind === "bounded"
      ? budget.cap
      : budget.kind === "unbounded"
        ? "always"
        : null;
  const recommendation: Experiment | null =
    next === null ? null : { ...spec, retries: next };
  if (recommendation)
    valid(
      schedule(recommendation).decision === "pass",
      "Retry boundary did not replay",
    );
  return { spec, result, budget, recommendation };
}
export function stress(spec: Experiment) {
  prepare(spec);
  valid(spec.amounts.length <= 100, "Use up to 100 rows for the stress test");
  const base = new Set(spec.blocked);
  // Independent trials. Compare the effect on recipients still eligible
  // in each trial. Never add delayed amounts across hypothetical runs.
  const trials = spec.amounts.flatMap((_, i) => {
    const row = i + 1;
    if (base.has(row)) return [];
    const blocked = [...spec.blocked, row].sort((a, b) => a - b);
    const after = schedule({ ...spec, blocked });
    const eligible = spec.amounts.length - blocked.length;
    return [
      { row, eligible, late: after.late, amount: after.lateAmount, blocked },
    ];
  });
  const affected = trials.filter((t) => t.late.length);
  const worst = affected.reduce<(typeof trials)[number] | null>(
    (best, t) => (!best || BigInt(t.amount) > BigInt(best.amount) ? t : best),
    null,
  );
  return { trials, affected: affected.length, worst };
}

export function preflightReview(snapshot: Snapshot) {
  const spec = planFor(validateSnapshot(snapshot));
  const { result, recommendation } = forecast({ ...spec, retries: 0 });
  const { worst, trials, affected } = stress(spec);
  const status = !result.eligible
    ? "recheck"
    : spec.blocked.length
      ? "hold"
      : "pass";
  const text = [
    "## PayoutDiff · " + status.toUpperCase() + " · recipient trustlines",
    "",
    "Stellar Testnet · ledger " +
      snapshot.ledger +
      " · " +
      snapshot.code +
      " · `" +
      snapshot.assetId +
      "`",
    "",
    "| Row | Amount | Trustline | Always retry | Move on |",
    "| ---: | ---: | --- | --- | --- |",
    ...snapshot.rows.map((r, i) => {
      const outcome = (paid: boolean) =>
        r.status !== "ready" ? "Blocked" : paid ? "On time" : "Late";
      return (
        "| " +
        [
          i + 1,
          r.amount,
          states[r.status],
          outcome(result.before.settled[i]),
          outcome(result.after.settled[i]),
        ].join(" | ") +
        " |"
      );
    }),
    "",
    result.eligible +
      " of " +
      snapshot.rows.length +
      " ready · " +
      spec.attempts +
      " attempts allowed.",
    "Eligible amount late if retrying continuously · " +
      units(result.before.lateAmount) +
      " " +
      snapshot.code +
      ".",
    recommendation
      ? "Highest supported extra retries that meet the cutoff for ready rows · " +
        recommendation.retries +
        "."
      : "No eligible rows to assess.",
    "One additional refusal at a time · " +
      affected +
      " of " +
      trials.length +
      " trials leave a ready row late under continuous retry.",
    ...(worst
      ? [
          "Largest remaining delay in those trials · block row " +
            worst.row +
            ", leaving " +
            units(worst.amount) +
            " " +
            snapshot.code +
            " late.",
        ]
      : []),
    "",
    "Payment order is simulated. Recheck authorization, capacity, funding and settlement before sending. Skipping a row leaves it owed. No transaction was submitted.",
    "",
  ].join("\n");
  return { status, text, spec, recommendation };
}

// Compare the real readiness pattern and one additional refusal at a time.
// Prefer the observed pattern on a tie. The clock and amounts stay fixed.
export function challenge(snapshot: Snapshot) {
  const actual = planFor(validateSnapshot(snapshot));
  const current = experiment(actual);
  valid(current.eligible > 0, "No eligible rows to test");
  const { worst, affected, trials } = stress(actual);
  const trial =
    worst && BigInt(worst.amount) > BigInt(current.after.lateAmount)
      ? worst
      : null;
  const selected = trial ? { ...actual, blocked: trial.blocked } : actual;
  const { recommendation, result } = forecast(selected);
  valid(recommendation, "No feasible plan at this cutoff");
  return {
    plan: recommendation,
    trial: trial?.row ?? null,
    affected,
    count: trials.length,
    late: result.before.lateAmount,
  };
}
