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
  const value = parseInput(text);
  for (const match of text.matchAll(
    /("(?:[^"\\]|\\.)*")(\s*:)?|[{}]|-?\d[\d.eE+-]*/g,
  )) {
    const token = match[0];
    if (!match[1] && token !== "{" && token !== "}")
      valid(
        /^[1-9]\d{0,3}$/.test(token),
        "Use positive integer row IDs and attempts",
      );
  }
  return value;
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
  return [
    title,
    "",
    "| At cutoff | Baseline | Candidate |",
    "| --- | ---: | ---: |",
    "| Decision | " +
      before.decision.toUpperCase() +
      " | " +
      after.decision.toUpperCase() +
      " |",
    "| Eligible shortfall | " +
      units(before.missing) +
      " | " +
      units(after.missing) +
      " |",
    "| Reserve | " + units(base.held) + " | " + units(proposed.held) + " |",
    "",
    firstChange === null
      ? "All recorded attempts match."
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
    ...(before.missing === after.missing && newlyLate.length
      ? ["", "**Same total shortfall. Different recipients are waiting.**"]
      : []),
    ...before.issues.map((issue) => "\nBaseline · " + issue),
    "",
    "### Candidate check",
    ...rest,
  ].join("\n");
}
