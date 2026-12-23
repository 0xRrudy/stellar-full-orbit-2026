import { compareCredits, totalPaid } from "./credit-diff.js";
import { creditReview, type CreditPolicy, type Credits } from "./credits.js";
import { amountToUnits, valid } from "./scenarios.js";
import { units } from "./review.js";

// One ascending order per subset. This enumerates recipient sets, not permutations.
const ready = Array.from({ length: 8 }, (_, i) => i + 2);
const four: number[][] = [];
for (const a of ready)
  for (const b of ready.filter((i) => i > a))
    for (const c of ready.filter((i) => i > b))
      for (const d of ready.filter((i) => i > c)) four.push([a, b, c, d]);

export const orders = [...four, ready].map((paid) => [
  ...Array<number>(9 - paid.length).fill(1),
  ...paid,
]);
const same = (a: number[], b: number[]) =>
  a.length === b.length && a.every((v, i) => v === b[i]);

export function reviewSchedules(policy: CreditPolicy, traces: Credits[]) {
  const amounts = Array.from({ length: 9 }, (_, i) => String(10 * (i + 1)));
  valid(
    policy.attempts === 9 &&
      same(policy.blocked, [1]) &&
      policy.amounts.length === amounts.length &&
      amounts.every((v, i) => policy.amounts[i] === v),
    "Expected the nine distinct claims and a blocked first row",
  );
  valid(
    traces.length === orders.length,
    "Expected 70 schedules plus the repair",
  );
  const due = amounts.map(amountToUnits);
  const runs = traces.map((trace, i) => {
    const check = creditReview(policy, trace);
    const expected = orders[i];
    valid(
      same(
        trace.window.map((step) => step.row),
        expected,
      ),
      "Schedule order changed",
    );
    const onTime = expected.filter((row) => row !== 1);
    const late = ready.filter((row) => !onTime.includes(row));
    valid(
      trace.window.every(
        ({ credit, row }) => credit === (row === 1 ? "0" : due[row - 1]),
      ),
      "Unexpected transfer at cutoff",
    );
    valid(
      same(check.late, late) &&
        check.decision === (late.length ? "hold" : "pass") &&
        trace.recovery.every(
          (credit, j) => credit === (onTime.includes(j + 1) ? "0" : due[j]),
        ) &&
        trace.held ===
          String(trace.recovery.reduce((sum, n) => sum + BigInt(n), 0n)) &&
        trace.retry === "0" &&
        trace.finalReserve === "0",
      "Recovery, reserve, retry or verdict changed",
    );
    return { trace, onTime, late, total: totalPaid(check.paid), index: i };
  });
  const samples = runs.slice(0, -1);
  const fix = runs.at(-1)!;
  const base = samples.find((r) => same(r.onTime, [2, 5, 6, 9]))!;
  const change = samples.find((r) => same(r.onTime, [3, 4, 7, 8]))!;
  const groups = new Map<string, number>();
  for (const { total } of samples)
    groups.set(total, (groups.get(total) ?? 0) + 1);
  const sharing = samples.filter((r) => groups.get(r.total)! > 1).length;
  const pairs = [...groups.values()].reduce((n, k) => n + (k * (k - 1)) / 2, 0);
  const diff = compareCredits(policy, base.trace, change.trace);
  valid(
    base.total === change.total &&
      same(diff.newlyLate, base.onTime) &&
      same(diff.noLongerLate, change.onTime) &&
      diff.firstChange === 6,
    "Recipient swap changed",
  );
  return { samples, groups, sharing, pairs, base, change, fix };
}
export type ScheduleSet = ReturnType<typeof reviewSchedules>;
export function schedulesCsv({ samples, fix }: ScheduleSet) {
  return [
    "run,attempt_order,on_time_rows,late_eligible_rows,paid_at_cutoff,held_at_cutoff,paid_after_recovery,extra_on_retry",
    ...[...samples, fix].map(({ index, trace, onTime, late, total }) =>
      [
        index === fix.index ? "repair" : index + 1,
        trace.window.map((step) => step.row).join(" "),
        onTime.join(" "),
        late.join(" "),
        total,
        units(trace.held),
        totalPaid([...trace.window.map((s) => s.credit), ...trace.recovery]),
        units(trace.retry),
      ].join(","),
    ),
    "",
  ].join("\r\n");
}
