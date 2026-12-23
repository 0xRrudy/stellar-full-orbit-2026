import {
  creditReview,
  creditSummary,
  type CreditPolicy,
  type Credits,
} from "./credits.js";
import { units } from "./review.js";
import { amountToUnits, valid } from "./scenarios.js";
import { parseInput } from "./input.js";

// Parse before scanning, so escapes and whitespace have a single JSON grammar.
// Duplicate keys and rounded numeric row IDs can otherwise change the verdict.
export function readCreditInput(text: string) {
  valid(
    new TextEncoder().encode(text).length <= 524288,
    "Input exceeds 512 KiB",
  );
  return parseInput(text, "Invalid JSON", "credit");
}

export function compareCredits(
  policy: CreditPolicy,
  baseline: Credits,
  candidate: Credits,
) {
  // A malformed baseline cannot silently fall back to a single-trace review.
  const before = creditReview(policy, baseline);
  const after = creditReview(policy, candidate);
  const old = new Set(before.late);
  const current = new Set(after.late);
  const newlyLate = after.late.filter((row) => !old.has(row));
  const noLongerLate = before.late.filter((row) => !current.has(row));
  const stillLate = after.late.filter((row) => old.has(row));
  const amount = (rows: number[], paid: string[]) =>
    String(
      rows.reduce(
        (sum, row) =>
          sum +
          BigInt(amountToUnits(policy.amounts[row - 1])) -
          BigInt(paid[row - 1]),
        0n,
      ),
    );
  const first = baseline.window.findIndex(
    (step, i) =>
      step.row !== candidate.window[i].row ||
      step.credit !== candidate.window[i].credit,
  );
  return {
    before,
    after,
    newlyLate,
    noLongerLate,
    stillLate,
    newShortfall: amount(newlyLate, after.paid),
    priorShortfall: amount(noLongerLate, before.paid),
    firstChange: first < 0 ? null : first + 1,
  };
}
export type CreditDiff = ReturnType<typeof compareCredits>;
export const totalPaid = (values: string[]) =>
  units(values.reduce((sum, value) => sum + BigInt(value), 0n));

// Export every claim, independently of UI filters and summary row limits.
// Only validated numbers and fixed labels enter the spreadsheet.
export function comparisonCsv(
  policy: CreditPolicy,
  base: Credits,
  proposed: Credits,
) {
  const { before, after } = compareCredits(policy, base, proposed);
  const blocked = new Set(policy.blocked);
  const status = (trace: Credits, paid: string[]) => {
    const transfers = policy.amounts.map(() => 0);
    for (const { row, credit } of trace.window)
      if (credit !== "0") transfers[row - 1]++;
    return (i: number) => [
      units(paid[i]),
      transfers[i],
      !blocked.has(i + 1) &&
      BigInt(paid[i]) < BigInt(amountToUnits(policy.amounts[i]))
        ? "yes"
        : "no",
      units(trace.recovery[i]),
    ];
  };
  const original = status(base, before.paid);
  const candidate = status(proposed, after.paid);
  return [
    "row,due,blocked,baseline_paid,baseline_transfers,baseline_late,baseline_recovery,candidate_paid,candidate_transfers,candidate_late,candidate_recovery",
    ...policy.amounts.map((due, i) =>
      [
        i + 1,
        units(amountToUnits(due)),
        blocked.has(i + 1) ? "yes" : "no",
        ...original(i),
        ...candidate(i),
      ].join(","),
    ),
    "",
  ].join("\r\n");
}

export function rowList(rows: number[]) {
  return (
    rows.slice(0, 12).join(", ") + (rows.length > 12 ? " …" : "") || "None"
  );
}

export function comparisonSummary(
  policy: CreditPolicy,
  base: Credits,
  proposed: Credits,
) {
  const {
    before,
    after,
    newlyLate,
    noLongerLate,
    stillLate,
    newShortfall,
    priorShortfall,
    firstChange,
  } = compareCredits(policy, base, proposed);
  const step = (t: Credits, i: number) =>
    "row " + t.window[i].row + " (+" + units(t.window[i].credit) + ")";
  const [title, ...rest] = creditSummary(policy, proposed).split("\n");
  const recoveryChanged = base.recovery.flatMap((amount, i) =>
    amount === proposed.recovery[i] ? [] : [i + 1],
  );
  const line = (label: string, a: string, b: string) =>
    "| " + label + " | " + a + " | " + b + " |";
  return [
    title,
    "",
    "| Check | Baseline | Candidate |",
    "| --- | ---: | ---: |",
    line(
      "Decision",
      before.decision.toUpperCase(),
      after.decision.toUpperCase(),
    ),
    line("Paid by cutoff", totalPaid(before.paid), totalPaid(after.paid)),
    line("Eligible shortfall", units(before.missing), units(after.missing)),
    line("Reserve at cutoff", units(base.held), units(proposed.held)),
    line(
      "Paid during recovery",
      totalPaid(base.recovery),
      totalPaid(proposed.recovery),
    ),
    line(
      "Final reserve",
      units(base.finalReserve),
      units(proposed.finalReserve),
    ),
    line("Extra on retry", units(base.retry), units(proposed.retry)),
    "",
    firstChange === null
      ? "All attempts through the cutoff match."
      : "**First change at attempt " +
        firstChange +
        "** · " +
        step(base, firstChange - 1) +
        " → " +
        step(proposed, firstChange - 1),
    "",
    "- Newly late rows · " +
      rowList(newlyLate) +
      " (short by " +
      units(newShortfall) +
      ")",
    "- No longer late · " +
      rowList(noLongerLate) +
      " (previously short by " +
      units(priorShortfall) +
      ")",
    "- Still late · " + rowList(stillLate),
    ...(recoveryChanged.length
      ? ["- Recovery changed for rows · " + rowList(recoveryChanged)]
      : []),
    ...(before.missing === after.missing && newlyLate.length
      ? ["", "**Same total shortfall. Different recipients are waiting.**"]
      : []),
    ...before.issues.map((issue) => "\nBaseline · " + issue),
    "",
    "### Candidate check",
    ...rest,
  ].join("\n");
}
