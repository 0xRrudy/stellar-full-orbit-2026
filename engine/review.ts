import {
  integer,
  valid as requireData,
  validateObservations,
  type Policy,
  type Observation,
} from "./scenarios.js";
import { amounts, limit, plan, roles, type Case } from "./plan.js";

export type Ref = { hash: string; ledger: number; time: number; order: number };
export type Step = Ref & Observation & { cost?: import("./cost.js").CallCost };
export type Trace = {
  id: Case;
  vault: string;
  addresses: string[];
  digest: string;
  setup: { enroll: Ref; deploy: Ref; fund: Ref; repair: Ref | null };
  steps: Step[];
};
export function units(n: bigint | string) {
  const x = BigInt(n);
  const frac = (x % 10000000n).toString().padStart(7, "0").replace(/0+$/, "");
  return (x / 10000000n).toString() + (frac ? "." + frac : "");
}
// Each claim has a single, distinct destination. Only confirmed SAC movements
// advance its payment clock. The immutable deadline precedes repair and retry.
export function assess(trace: Trace) {
  const spec = plan[trace.id];
  const seen = new Set<string>();
  for (const step of trace.steps) {
    requireData(!seen.has(step.hash), "Repeated transaction");
    seen.add(step.hash);
  }
  requireData(
    spec.frozen ? !!trace.setup.repair : !trace.setup.repair,
    "Incomplete call sequence",
  );
  requireData(
    new Set(trace.addresses).size === roles.length &&
      trace.addresses.length === roles.length,
    "Ambiguous claim ownership",
  );
  const policy: Policy = {
    amounts,
    blocked: roles.map((_, i) => spec.frozen && i === 0),
    deadline: limit,
    batch: spec.batch,
    atomic: spec.atomic,
  };
  return { ...trace, ...evaluate(policy, trace.steps) };
}

// The local host and the XDR decoder supply the same observed payment facts.
// Only the XDR path accepts transaction hashes and ledger positions.
export function evaluate(spec: Policy, steps: Observation[]) {
  validateObservations(steps);
  const { amounts, blocked, deadline, atomic } = spec;
  const capital = amounts.reduce((n, a) => n + integer(a), 0n);
  const frozen = blocked.some(Boolean);
  const issues = new Set<string>();
  const gaps = new Set<string>();
  const paid = roles.map(() => 0n);
  const first = roles.map(() => 0);
  const curve: string[] = [];
  const mandatory = blocked.map((b) => !b && !(atomic && frozen));
  const window = steps.filter((s) => s.phase === "window");
  const recovery = steps.filter((s) => s.phase === "recovery");
  const retry = steps.filter((s) => s.phase === "retry");
  requireData(
    window.length === deadline &&
      retry.length === 1 &&
      recovery.length <= limit &&
      (frozen ? recovery.length > 0 : !recovery.length),
    "Incomplete call sequence",
  );
  const ordered = [...window, ...recovery, ...retry];
  requireData(
    ordered.length === steps.length && ordered.every((s, i) => s === steps[i]),
    "Phases out of order",
  );
  for (const [j, step] of steps.entries()) {
    if (step.phase === "retry" && step.transfers.length)
      issues.add("Additional transfer on retry");
    for (const movement of step.transfers) {
      const i = movement.index;
      if (first[i]) issues.add(roles[i] + " paid twice");
      if (movement.amount !== amounts[i])
        issues.add(roles[i] + " amount differs from claim");
      if (blocked[i] && step.phase === "window")
        issues.add("Payment to ineligible recipient");
      paid[i] += integer(movement.amount);
      first[i] ||= j + 1;
    }
    const balance = step.balances.map(integer);
    const total = balance.reduce((a, b) => a + b, 0n);
    // The ledger establishes partial settlement. A missing event on its own
    // is an evidence gap, even if three of the four receipts are present.
    if (
      spec.atomic &&
      balance.some((value) => value > 0n) &&
      !balance.every((value, i) => value === BigInt(amounts[i]))
    )
      issues.add("Partial atomic group");
    const held = integer(step.reserve);
    if (total + held !== capital) issues.add("Funds do not balance");
    let liabilities = 0n;
    for (const [i, received] of balance.entries()) {
      if (paid[i] !== received)
        gaps.add(roles[i] + " ledger and events disagree");
      const closed = (step.paid & (1 << i)) !== 0;
      if (!closed) liabilities += BigInt(amounts[i]);
      const paidInFull = received >= BigInt(amounts[i]);
      if (closed !== paidInFull)
        issues.add(roles[i] + " settlement state differs from balance");
      if (received > BigInt(amounts[i])) issues.add(roles[i] + " overpaid");
    }
    if (liabilities !== held)
      issues.add("Outstanding claims differ from reserve");
    curve.push(total.toString());
  }
  const end = window.at(-1)!;
  const final = recovery.at(-1) ?? end;
  const claims = roles.map((role, i) => {
    const due = amounts[i];
    const received = end.balances[i];
    // Overpayment is a separate violation. Keep it out of the late amount.
    const onTime = BigInt(received) >= BigInt(due);
    const shortfall = onTime ? "0" : String(BigInt(due) - BigInt(received));
    const settled = BigInt(final.balances[i]) >= BigInt(due);
    if (!settled && recovery.length < limit && frozen)
      gaps.add("Incomplete recovery");
    else if (!settled) issues.add("Incomplete final settlement");
    return {
      role,
      due,
      received,
      shortfall,
      required: mandatory[i],
      onTime,
      settled,
      call: first[i] || null,
      late: mandatory[i] && !onTime,
    };
  });
  if (claims.some((c) => c.late)) issues.add("Deadline missed");
  const verdict = issues.size ? "hold" : gaps.size ? "recheck" : "pass";
  return {
    policy: spec,
    curve,
    claims,
    verdict,
    issues: [...issues],
    gaps: [...gaps],
    held: end.reserve,
    retryAmount: retry[0].transfers
      .reduce((n, t) => n + integer(t.amount), 0n)
      .toString(),
  };
}
export type Review = ReturnType<typeof assess>;

export type Assessment = ReturnType<typeof evaluate>;
export function compare(a: Assessment, b: Assessment) {
  const left = a.policy,
    right = b.policy;
  if (
    left.atomic !== right.atomic ||
    left.deadline !== right.deadline ||
    left.blocked.some((value, i) => value !== right.blocked[i])
  )
    throw Error("Policies or eligibility differ");
  const incomplete = !!(a.gaps.length || b.gaps.length);
  const delta = b.claims.map((c, i) => {
    const base = a.claims[i];
    if (
      c.role !== base.role ||
      c.due !== base.due ||
      c.required !== base.required
    )
      throw Error("Claim specifications differ");
    if (incomplete) return "unknown";
    if (!c.required) return "excluded";
    if (base.late) return c.late ? "existing" : "improved";
    return c.late ? "new" : "on time";
  });
  const late = b.claims.reduce(
    (sum, c, i) => (delta[i] === "new" ? sum + BigInt(c.shortfall) : sum),
    0n,
  );
  return {
    delta,
    newlyLate: incomplete ? null : late.toString(),
    decision: b.issues.length ? "hold" : incomplete ? "recheck" : "pass",
  };
}
