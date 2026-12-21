// These checks bind the fixed walkthrough and labels to the data they describe.
// Full XDR and signature verification still belongs to replay() in the CLI.
import { totals } from "./cost.js";
import type { Report } from "./evidence.js";
import { cases, amounts, limit, plan, type Case } from "./plan.js";
import { validateSnapshot, type Snapshot } from "./preflight.js";
import { assess, compare, units, type Ref } from "./review.js";
import { valid } from "./scenarios.js";

export type Checks = Record<"fifo" | "healthy", Snapshot>;
export type DemoReport = Report & { checks: Checks };

const paidMasks: Record<Case, number[]> = {
  baseline: [14, 14, 14, 14, 15, 15],
  fifo: [0, 0, 0, 0, 15, 15],
  split: [0, 2, 6, 14, 15, 15],
  atomic: [0, 0, 0, 0, 15, 15],
  healthy: [15, 15, 15, 15, 15],
};
const account = (s: string) =>
  typeof s === "string" && /^G[A-Z2-7]{55}$/.test(s);
const contract = (s: string) =>
  typeof s === "string" && /^C[A-Z2-7]{55}$/.test(s);
const hash = (s: string) => typeof s === "string" && /^[a-f0-9]{64}$/.test(s);
const positive = (n: number) => Number.isSafeInteger(n) && n > 0;

export function validateDemo(data: DemoReport): DemoReport {
  valid(
    data?.protocol === 30 &&
      typeof data.generated === "string" &&
      Number.isFinite(Date.parse(data.generated)) &&
      account(data.issuer) &&
      contract(data.sac) &&
      Array.isArray(data.shared) &&
      data.shared.length === 4 &&
      Array.isArray(data.runs) &&
      data.runs.length === cases.length,
    "Incomplete Testnet report",
  );
  const references = new Set<string>();
  const positions = new Set<string>();
  const addresses = new Set([data.sac, data.issuer]);
  function register(batch: Ref[]) {
    let last: Ref | undefined;
    for (const tx of batch) {
      valid(
        tx &&
          hash(tx.hash) &&
          positive(tx.ledger) &&
          positive(tx.order) &&
          positive(tx.time),
        "Invalid receipt reference",
      );
      const slot = tx.ledger + "-" + tx.order;
      valid(
        !references.has(tx.hash) && !positions.has(slot),
        "Duplicate receipt or ledger position",
      );
      valid(
        !last ||
          tx.ledger > last.ledger ||
          (tx.ledger === last.ledger && tx.order > last.order),
        "Receipts out of order",
      );
      references.add(tx.hash);
      positions.add(slot);
      last = tx;
    }
  }
  register(data.shared);
  const runs = data.runs.map((input, index) => {
    valid(input?.id === cases[index], "Missing or misplaced scenario");
    valid(
      hash(input.digest) &&
        contract(input.vault) &&
        Array.isArray(input.addresses) &&
        input.addresses.every(account) &&
        (plan[input.id].build === "fifo"
          ? input.digest !== data.runs[0].digest
          : input.digest === data.runs[0].digest),
      "Invalid scenario identifiers",
    );
    for (const id of [input.vault, ...input.addresses]) {
      valid(!addresses.has(id), "Overlapping scenario accounts");
      addresses.add(id);
    }
    const run = assess(input);
    const { enroll, deploy, fund, repair } = run.setup;
    register([
      enroll,
      deploy,
      fund,
      ...run.steps.slice(0, limit),
      ...(repair ? [repair] : []),
      ...run.steps.slice(limit),
    ]);
    valid(
      enroll.ledger >= data.shared.at(-1)!.ledger,
      "Scenario predates setup",
    );
    totals(run, true);
    valid(
      !run.gaps.length &&
        (run.id === "fifo"
          ? run.issues.join() === "Deadline missed"
          : !run.issues.length) &&
        run.steps.map((s) => s.paid).join() === paidMasks[run.id].join() &&
        run.retryAmount === "0",
      "Unexpected payout trajectory",
    );
    if (run.id === "fifo" || run.id === "healthy") {
      const snapshot = validateSnapshot(data.checks[run.id]);
      valid(
        snapshot.assetId === data.sac &&
          snapshot.code === "DEMO" &&
          snapshot.ledger === enroll.ledger &&
          snapshot.rows.length === amounts.length &&
          snapshot.rows.every(
            (row, i) =>
              row.amount === units(amounts[i]) &&
              row.status === (run.policy.blocked[i] ? "unauthorized" : "ready"),
          ),
        "Enrollment differs from the payout example",
      );
    }
    return run;
  });
  valid(references.size === data.count, "Receipt count differs");
  valid(
    compare(runs[0], runs[1]).newlyLate === "900000000" &&
      compare(runs[0], runs[2]).decision === "pass",
    "Unexpected comparison",
  );
  return { ...data, runs };
}
