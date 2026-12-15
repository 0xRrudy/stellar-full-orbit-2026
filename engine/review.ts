import { amounts, capital, limit, plan, roles, type Case } from "./plan.js";

export type Ref = { hash: string; ledger: number; time: number; order: number };
export type Step = Ref & {
  phase: "window" | "recovery" | "retry";
  transfers: { index: number; amount: string }[];
  balances: string[];
  reserve: string;
  paid: number;
};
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
function requireData(ok: unknown, reason: string): asserts ok {
  if (!ok) throw Error(reason);
}
function integer(s: string) {
  requireData(
    typeof s === "string" && /^(0|[1-9]\d{0,37})$/.test(s),
    "Invalid amount",
  );
  return BigInt(s);
}

// Each claim has a single, distinct destination. Only confirmed SAC movements
// advance its payment clock. The immutable deadline precedes repair and retry.
export function assess(trace: Trace) {
  const spec = plan[trace.id];
  const issues = new Set<string>();
  const gaps = new Set<string>();
  const paid = roles.map(() => 0n);
  const first = roles.map(() => 0);
  const curve: string[] = [];
  const seen = new Set<string>();
  const mandatory = roles.map(
    (_, i) => !spec.frozen || (!spec.atomic && i !== 0),
  );
  const window = trace.steps.filter((s) => s.phase === "window");
  const recovery = trace.steps.filter((s) => s.phase === "recovery");
  const retry = trace.steps.filter((s) => s.phase === "retry");
  requireData(
    window.length === limit &&
      retry.length === 1 &&
      recovery.length <= limit &&
      (spec.frozen
        ? trace.setup.repair && recovery.length > 0
        : !trace.setup.repair && !recovery.length),
    "Incomplete call sequence",
  );
  const ordered = [...window, ...recovery, ...retry];
  requireData(
    ordered.length === trace.steps.length &&
      ordered.every((s, i) => s === trace.steps[i]),
    "Phases out of order",
  );
  requireData(
    new Set(trace.addresses).size === roles.length &&
      trace.addresses.length === roles.length,
    "Ambiguous claim ownership",
  );
  for (const [j, step] of trace.steps.entries()) {
    requireData(!seen.has(step.hash), "Repeated transaction");
    seen.add(step.hash);
    requireData(
      Array.isArray(step.transfers) && step.balances.length === roles.length,
      "Missing balances or events",
    );
    if (step.phase === "retry" && step.transfers.length)
      issues.add("Additional transfer on retry");
    for (const movement of step.transfers) {
      const i = movement.index;
      requireData(
        Number.isInteger(i) && i >= 0 && i < roles.length,
        "Unattributed transfer",
      );
      if (first[i]) issues.add(roles[i] + " paid twice");
      if (movement.amount !== amounts[i])
        issues.add(roles[i] + " amount differs from claim");
      if (i === 0 && step.phase === "window" && spec.frozen)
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
    if (!settled && recovery.length < limit && spec.frozen)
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
    ...trace,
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

export function compare(a: Review, b: Review) {
  const left = plan[a.id],
    right = plan[b.id];
  if (left.atomic !== right.atomic || left.frozen !== right.frozen)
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
