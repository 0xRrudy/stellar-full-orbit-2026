// Independent claims, one attempted destination per slot. A reviewer owns
// the policy. A caller supplies only observed credits in 10^-7 asset units.
import { amountToUnits, integer, valid } from "./scenarios.js";
import { units } from "./review.js";
export type CreditPolicy = {
  format: "payoutdiff.policy.v1";
  amounts: string[];
  blocked: number[];
  attempts: number;
};
export type Credits = {
  format: "payoutdiff.credits.v1";
  window: { row: number; credit: string }[];
  held: string;
  recovery: string[];
  finalReserve: string;
  retry: string;
};
function exact(obj: unknown, fields: string[]) {
  valid(
    obj &&
      typeof obj === "object" &&
      !Array.isArray(obj) &&
      Object.keys(obj).length === fields.length &&
      fields.every((k) => Object.hasOwn(obj, k)),
    "Unexpected or missing fields",
  );
}
export function prepareCreditPolicy(policy: CreditPolicy) {
  exact(policy, ["format", "amounts", "blocked", "attempts"]);
  valid(
    policy.format === "payoutdiff.policy.v1" &&
      Array.isArray(policy.amounts) &&
      policy.amounts.length > 0 &&
      policy.amounts.length <= 1000,
    "Invalid policy",
  );
  const due = policy.amounts.map((s) => BigInt(amountToUnits(s)));
  const total = due.reduce((a, b) => a + b, 0n);
  valid(
    total <= 9223372036854775807n,
    "Total exceeds Stellar asset supply limit",
  );
  const rowOk = (row: number) =>
    Number.isInteger(row) && row > 0 && row <= due.length;
  valid(
    Array.isArray(policy.blocked) &&
      policy.blocked.length <= due.length &&
      policy.blocked.every(rowOk) &&
      new Set(policy.blocked).size === policy.blocked.length,
    "Invalid eligibility",
  );
  valid(
    Number.isInteger(policy.attempts) &&
      policy.attempts >= 1 &&
      policy.attempts <= 4000,
    "Invalid attempt budget",
  );
  return { due, total, rowOk, blocked: new Set(policy.blocked) };
}
export function creditReview(policy: CreditPolicy, trace: Credits) {
  const { due, total, rowOk, blocked } = prepareCreditPolicy(policy);
  exact(trace, [
    "format",
    "window",
    "held",
    "recovery",
    "finalReserve",
    "retry",
  ]);
  valid(
    trace.format === "payoutdiff.credits.v1" &&
      Array.isArray(trace.window) &&
      trace.window.length === policy.attempts &&
      Array.isArray(trace.recovery) &&
      trace.recovery.length === due.length,
    "Incomplete credit trace",
  );
  const paid = due.map(() => 0n);
  const transfers = due.map(() => 0);
  const seen = new Set<number>();
  let repeats = 0;
  for (const step of trace.window) {
    exact(step, ["row", "credit"]);
    valid(rowOk(step.row), "Unknown recipient row");
    const credit = integer(step.credit);
    if (seen.has(step.row)) repeats++;
    seen.add(step.row);
    paid[step.row - 1] += credit;
    if (credit > 0n) transfers[step.row - 1]++;
  }
  const held = integer(trace.held);
  const recovered = trace.recovery.map(integer);
  const retry = integer(trace.retry);
  const reserve = integer(trace.finalReserve);
  const late: number[] = [];
  let missing = 0n;
  const issues: string[] = [];
  if (paid.some((v, i) => v > 0n && blocked.has(i + 1)))
    issues.push("Blocked row received funds.");
  if (paid.some((v, i) => v > due[i] || transfers[i] > 1))
    issues.push("Excess or repeated deadline credit.");
  for (const [i, amount] of due.entries()) {
    if (!blocked.has(i + 1) && paid[i] < amount) {
      late.push(i + 1);
      missing += amount - paid[i];
    }
  }
  if (late.length) issues.push("Eligible claims missed the cutoff.");
  if (paid.reduce((a, b) => a + b, 0n) + held !== total)
    issues.push("Deadline reserve does not reconcile.");
  if (
    paid.some(
      (v, i) => v + recovered[i] !== due[i] || (v > 0n && recovered[i] > 0n),
    ) ||
    reserve !== 0n ||
    recovered.reduce((a, b) => a + b, 0n) !== held
  )
    issues.push("Recovery must settle each claim once and empty the reserve.");
  if (retry !== 0n) issues.push("A repeat claim moved funds.");
  const eligible = due.length - blocked.size;
  const decision = issues.length ? "hold" : eligible ? "pass" : "recheck";
  return {
    decision,
    eligible,
    late,
    missing: String(missing),
    repeats,
    issues,
    paid: paid.map(String),
  } as const;
}
export function creditSummary(policy: CreditPolicy, trace: Credits) {
  const r = creditReview(policy, trace);
  const list =
    r.late.slice(0, 12).join(", ") + (r.late.length > 12 ? " …" : "");
  return [
    "## PayoutDiff · " + r.decision.toUpperCase(),
    "",
    "Independent payouts · " +
      policy.attempts +
      " attempts · " +
      r.eligible +
      " eligible · " +
      r.repeats +
      (r.repeats === 1 ? " repeated attempt" : " repeated attempts"),
    "",
    "| Eligible rows late | Amount short | Reserve at cutoff | Final reserve | Extra on retry |",
    "| --- | ---: | ---: | ---: | ---: |",
    "| " +
      [
        list || "None",
        units(r.missing),
        units(trace.held),
        units(trace.finalReserve),
        units(trace.retry),
      ].join(" | ") +
      " |",
    "",
    ...r.issues.map((i) => "- " + i),
    "",
    r.decision === "pass"
      ? "Eligible claims met the deadline. Recovery and retry totals reconcile."
      : r.decision === "recheck"
        ? "No eligible claims. Include an eligible control."
        : r.late.length && r.repeats
          ? "Try moving on after a refusal. Keep the unpaid claim reserved and rerun the same policy."
          : "Inspect the recorded credits, cutoff and recovery before release.",
    "",
    "Based on supplied test observations. No network lookup or on-chain attestation.",
    "",
  ].join("\n");
}
