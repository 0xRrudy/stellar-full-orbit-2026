import { parse } from "csv-parse/browser/esm/sync";
import { csvAmount } from "./payroll.js";
import { units } from "./review.js";
import { amountToUnits, valid } from "./scenarios.js";

// Only test snapshots at a reviewer-chosen checkpoint. An export does not
// attest to settlement, supply a ledger timestamp or authorize a retry.
const states = [
  "DRAFT",
  "READY",
  "PENDING",
  "PAUSED",
  "SUCCESS",
  "FAILED",
  "CANCELED",
] as const;
type State = (typeof states)[number];
const required = [
  "ID",
  "ExternalPaymentID",
  "Receiver.ExternalID",
  "Amount",
  "Type",
  "Disbursement.ID",
  "Asset.Code",
  "Asset.Issuer",
  "Status",
];
const extra = [
  "StellarTransactionID",
  "Wallet.Name",
  "Receiver.ID",
  "Receiver.PhoneNumber",
  "Receiver.Email",
  "ReceiverWallet.Address",
  "ReceiverWallet.Status",
  "CreatedAt",
  "UpdatedAt",
  "CircleTransactionID",
  "CircleTransactionType",
];

export const exportLimit = 512 * 1024;
function read(
  text: string,
  fields: string[],
  other: string[],
  isExport = false,
) {
  const limit = isExport ? exportLimit : 65536;
  valid(
    new TextEncoder().encode(text).length <= limit,
    "Use a UTF-8 CSV up to " + limit / 1024 + " KiB.",
  );
  let table: string[][];
  try {
    table = parse(text, {
      bom: true,
      skip_empty_lines: false,
      max_record_size: 4096,
    });
  } catch {
    throw Error("Check CSV quoting, row lengths and column counts.");
  }
  const header = table.shift();
  valid(
    header &&
      new Set(header).size === header.length &&
      fields.every((f) => header.includes(f)) &&
      header.every((f) => fields.includes(f) || other.includes(f)),
    "Check the required column names. Remove unknown or repeated columns.",
  );
  valid(
    table.length > 0 && table.length <= (isExport ? 1000 : 100),
    isExport
      ? "Use 1–1,000 rows in a payment export."
      : "Use 1–100 instructions.",
  );
  return table.map((row) =>
    Object.assign((name: string) => row[header.indexOf(name)] ?? "", {
      has: (name: string) => header.includes(name),
    }),
  );
}
function key(value: string) {
  valid(
    /^[a-zA-Z0-9_.:-]{1,128}$/.test(value),
    "Provide simple, nonempty test IDs on every row.",
  );
  return value;
}
function amount(value: string) {
  try {
    return amountToUnits(csvAmount(value));
  } catch {
    throw Error(
      "Use positive decimal amounts with up to seven fractional digits.",
    );
  }
}
export function readRoster(text: string) {
  const seen = new Set<string>();
  return read(
    text,
    ["id", "amount"],
    [
      "paymentID",
      "phone",
      "email",
      "verification",
      "walletAddress",
      "walletAddressMemo",
    ],
  ).map((get) => {
    const byReceiver = !get.has("paymentID");
    const receiver = key(get("id"));
    const id = byReceiver ? receiver : key(get("paymentID"));
    valid(
      !seen.has(id),
      byReceiver
        ? "Repeated receiver. Provide a unique paymentID for each instruction."
        : "Each instruction needs a unique paymentID.",
    );
    seen.add(id);
    valid(!get("walletAddressMemo"), "Memo routing is not supported.");
    return {
      id,
      receiver,
      byReceiver,
      amount: amount(get("amount")),
      address: get("walletAddress"),
    };
  });
}
type Entry = {
  receiver: string;
  amount: string;
  state: State;
  address: string;
  group: string;
  asset: string;
};
export function readSnapshot(text: string) {
  const entries = new Map<string, Entry>();
  const unkeyed: Entry[] = [];
  const internal = new Set<string>();
  const groups = new Map<string, number>();
  const external = new Set<string>();
  let direct = 0;
  for (const get of read(text, required, extra, true)) {
    const id = get("ExternalPaymentID"),
      payment = key(get("ID"));
    valid(
      !internal.has(payment) && (!id || !external.has(key(id))),
      "Repeated payment ID. Export the complete batch once.",
    );
    internal.add(payment);
    if (id) external.add(id);
    if (get("Type") === "DIRECT") {
      valid(!get("Disbursement.ID"), "Direct payment has a disbursement ID.");
      direct++;
      continue;
    }
    valid(get("Type") === "DISBURSEMENT", "Unknown payment type.");
    const group = key(get("Disbursement.ID"));
    groups.set(group, (groups.get(group) ?? 0) + 1);
    // Count even rows without optional external IDs. They cannot disappear
    // from the matched disbursement just because the ID field is blank.
    const code = get("Asset.Code"),
      issuer = get("Asset.Issuer");
    valid(
      /^[A-Za-z0-9]{1,12}$/.test(code) &&
        (/^G[A-Z2-7]{55}$/.test(issuer) || (code === "XLM" && !issuer)),
      "Check the asset code and issuer.",
    );
    const token = code + ":" + issuer;
    const state = get("Status") as State;
    valid(
      states.includes(state),
      "Unknown payment status. Check the export version.",
    );
    const row = {
      group,
      asset: token,
      receiver: get("Receiver.ExternalID"),
      amount: amount(get("Amount")),
      state,
      address: get("ReceiverWallet.Address"),
    };
    if (id) entries.set(id, row);
    else unkeyed.push(row);
  }
  return { entries, groups, total: internal.size, direct, unkeyed };
}
export type Roster = ReturnType<typeof readRoster>;
export type Snapshot = ReturnType<typeof readSnapshot>;
function matchBatch(roster: Roster, s: Snapshot) {
  let group = "",
    asset = "";
  let indexById = s.entries;
  if (roster[0].byReceiver) {
    valid(
      s.direct === 0 && s.groups.size === 1 && s.entries.size === 0,
      "Without paymentID, use one complete batch with blank external payment IDs and no direct payments.",
    );
    indexById = new Map();
    for (const v of s.unkeyed) {
      valid(
        !indexById.has(key(v.receiver)),
        "Repeated receiver. Match by paymentID instead.",
      );
      indexById.set(v.receiver, v);
    }
  }
  for (const [index, { id }] of roster.entries()) {
    const match = indexById.get(id);
    valid(
      match,
      "Missing disbursement match at instruction " +
        (index + 1) +
        ". Include all statuses.",
    );
    valid(
      !group || group === match.group,
      "Instructions span multiple disbursements.",
    );
    valid(!asset || asset === match.asset, "Do not mix assets or issuers.");
    group = match.group;
    asset = match.asset;
  }
  valid(
    s.groups.get(group) === roster.length,
    "Extra payment in the matched batch. Check the instruction list.",
  );
  return {
    asset,
    indexById,
    scope: {
      exported: s.total,
      direct: s.direct,
      other: s.total - s.direct - roster.length,
    },
  };
}
export function compareExports(
  roster: Roster,
  base: Snapshot,
  candidate: Snapshot,
) {
  const aBatch = matchBatch(roster, base),
    bBatch = matchBatch(roster, candidate);
  valid(
    aBatch.asset === bBatch.asset,
    "The exports use different assets or issuers.",
  );
  const rows = roster.map(({ id, receiver, amount, address }, i) => {
    const a = aBatch.indexById.get(id),
      b = bBatch.indexById.get(id);
    const row = i + 1;
    valid(a && b, "Missing payment match at instruction " + row + ".");
    valid(
      [a, b].every(
        (r) =>
          r.receiver === receiver &&
          r.amount === amount &&
          (!address || address === r.address),
      ),
      "Receiver, requested wallet or amount changed at instruction " +
        row +
        ".",
    );
    const before = a.state,
      after = b.state;
    const change =
      before === "SUCCESS"
        ? after === "SUCCESS"
          ? "Still successful"
          : "New gap"
        : after === "SUCCESS"
          ? "Now successful"
          : before === after
            ? "Still open"
            : "Status changed";
    return { row, due: units(amount), before, after, change };
  });
  const total = (select: (r: (typeof rows)[number]) => boolean) =>
    units(
      rows.reduce(
        (sum, r, i) => (select(r) ? sum + BigInt(roster[i].amount) : sum),
        0n,
      ),
    );
  const outstanding = rows.filter((r) => r.after !== "SUCCESS");
  return {
    rows,
    assetCode: aBatch.asset.split(":")[0],
    match: roster[0].byReceiver ? "Unique receiver ID" : "Payment ID",
    scope: [aBatch.scope, bBatch.scope],
    successfulBefore: rows.filter((r) => r.before === "SUCCESS").length,
    successfulAfter: rows.length - outstanding.length,
    count: outstanding.length,
    requested: total(() => true),
    before: total((r) => r.before === "SUCCESS"),
    after: total((r) => r.after === "SUCCESS"),
    open: total((r) => r.after !== "SUCCESS"),
    newlyOpen: total((r) => r.change === "New gap"),
    newlySuccessful: total((r) => r.change === "Now successful"),
    changes: rows.filter((r) => r.before !== r.after).length,
    openChanges: rows.filter((r) => r.change === "Status changed").length,
    pending: total((r) => r.after === "PENDING"),
    failed: total((r) => r.after === "FAILED"),
    other: total((r) => !["PENDING", "FAILED", "SUCCESS"].includes(r.after)),
    decision: outstanding.length ? "REVIEW" : "ALL REPORTED",
  };
}
export type ExportReview = ReturnType<typeof compareExports>;

// Each export is from a separate run. The comparison cannot establish a
// transition within one payment or authorize resubmission.
const checks = {
  CANCELED: "Confirm the cancellation and check settlement before any resend.",
  PENDING:
    "Reconcile the submission before retrying. It may already be on the network.",
  FAILED: "Inspect the failure reason and the submission record.",
  PAUSED: "Review the pause with the disbursement owner.",
  READY: "Check receiver registration and submission readiness.",
  DRAFT: "Check whether the disbursement started.",
} satisfies Record<Exclude<State, "SUCCESS">, string>;

export function reviewSteps(report: ExportReview) {
  return (Object.keys(checks) as (keyof typeof checks)[]).flatMap((status) => {
    const group = report.rows.filter((r) => r.after === status);
    const rows = group.map((r) => r.row);
    if (!rows.length) return [];
    const value = units(
      group.reduce((sum, r) => sum + BigInt(amountToUnits(r.due)), 0n),
    );
    const label =
      (rows.length === 1 ? "Row " : "Rows ") +
      rows.slice(0, 5).join(", ") +
      (rows.length > 5 ? " and " + (rows.length - 5) + " more" : "");
    return [{ status, label, value, next: checks[status] }];
  });
}
export function statusCsv(r: ExportReview) {
  return [
    "instruction,amount,baseline_status,candidate_status,change,asset_code",
    ...r.rows.map((v) =>
      [v.row, v.due, v.before, v.after, v.change, r.assetCode].join(","),
    ),
    "",
  ].join("\r\n");
}
export const boundary =
  "Open means the export does not report SUCCESS. These snapshots cannot prove settlement, timing or whether a retry is safe.";
export function scopeText(r: ExportReview) {
  return r.scope.map(
    (v, i) =>
      (i === 0 ? "Baseline" : "Candidate") +
      " · " +
      r.rows.length +
      " of " +
      v.exported +
      " matched · Excluded " +
      v.direct +
      " direct and " +
      v.other +
      " from other batches.",
  );
}
export function statusSummary(r: ExportReview) {
  return [
    "## PayoutDiff · " + r.decision,
    "",
    "Asset code · " + r.assetCode,
    "Matched by · " + r.match,
    ...scopeText(r),
    "Successful instructions · " +
      r.successfulBefore +
      " → " +
      r.successfulAfter +
      " of " +
      r.rows.length,
    "Changed statuses · " + r.changes,
    "Open in both runs with a different status · " + r.openChanges,
    "",
    ...reviewSteps(r).map(
      ({ label, status, value, next }) =>
        `- **${label} · ${status} · ${value} ${r.assetCode}** ${next}`,
    ),
    "",
    "Reported success " +
      r.before +
      " → " +
      r.after +
      " of " +
      r.requested +
      ". Open " +
      r.open +
      " across " +
      r.count +
      " of " +
      r.rows.length +
      " instructions.",
    "New gaps " +
      r.newlyOpen +
      " · Newly successful " +
      r.newlySuccessful +
      " · Pending " +
      r.pending +
      " · Failed " +
      r.failed +
      " · Other open " +
      r.other,
    "",
    "| Instruction | Due | Baseline | Candidate | Change |",
    "| --- | ---: | --- | --- | --- |",
    ...r.rows.map(
      (v) =>
        "| " + [v.row, v.due, v.before, v.after, v.change].join(" | ") + " |",
    ),
    "",
    boundary,
    "",
  ].join("\n");
}
