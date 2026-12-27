// Generated from engine/action.ts by npm run action:build.
import {
  appendFileSync,
  closeSync,
  constants,
  fstatSync,
  openSync,
  readSync,
  realpathSync,
} from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";
// engine/scenarios.ts
function valid(ok, reason) {
  if (!ok) throw Error(reason);
}
function integer(s) {
  valid(
    typeof s === "string" && /^(0|[1-9]\d{0,37})$/.test(s),
    "Invalid amount",
  );
  return BigInt(s);
}
function amountToUnits(n) {
  valid(
    typeof n === "string" && /^(0|[1-9]\d{0,11})(\.\d{1,7})?$/.test(n),
    "Use a positive decimal string with up to 7 fractional digits",
  );
  const [whole, fraction = ""] = n.split(".");
  const units = BigInt(whole) * 10000000n + BigInt(fraction.padEnd(7, "0"));
  valid(units > 0n, "Each claim must be positive");
  return String(units);
}
// engine/review.ts
function units(n) {
  const x = BigInt(n);
  const frac = (x % 10000000n).toString().padStart(7, "0").replace(/0+$/, "");
  return (x / 10000000n).toString() + (frac ? "." + frac : "");
}
// engine/credits.ts
function exact(obj, fields) {
  valid(
    obj &&
      typeof obj === "object" &&
      !Array.isArray(obj) &&
      Object.keys(obj).length === fields.length &&
      fields.every((k) => Object.hasOwn(obj, k)),
    "Unexpected or missing fields",
  );
}
function prepareCreditPolicy(policy) {
  exact(policy, ["format", "amounts", "blocked", "attempts"]);
  valid(
    policy.format === "payoutdiff.policy.v1" &&
      Array.isArray(policy.amounts) &&
      policy.amounts.length > 0 &&
      policy.amounts.length <= 1e3,
    "Invalid policy",
  );
  const due = policy.amounts.map((s) => BigInt(amountToUnits(s)));
  const total = due.reduce((a, b) => a + b, 0n);
  valid(
    total <= 9223372036854775807n,
    "Total exceeds Stellar asset supply limit",
  );
  const rowOk = (row) => Number.isInteger(row) && row > 0 && row <= due.length;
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
      policy.attempts <= 4e3,
    "Invalid attempt budget",
  );
  return {
    due,
    total,
    rowOk,
    blocked: new Set(policy.blocked),
  };
}
function creditReview(policy, trace) {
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
  const seen = /* @__PURE__ */ new Set();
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
  const late = [];
  let missing = 0n;
  const issues = [];
  if (paid.some((v, i) => v > 0n && blocked.has(i + 1)))
    issues.push("Blocked row received funds.");
  if (paid.some((v, i) => v > due[i] || transfers[i] > 1))
    issues.push("Excess or repeated deadline credit.");
  for (const [i, amount] of due.entries())
    if (!blocked.has(i + 1) && paid[i] < amount) {
      late.push(i + 1);
      missing += amount - paid[i];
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
  return {
    decision: issues.length ? "hold" : eligible ? "pass" : "recheck",
    eligible,
    late,
    missing: String(missing),
    repeats,
    issues,
    paid: paid.map(String),
  };
}
function creditSummary(policy, trace) {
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
// engine/input.ts
function decodeInput(bytes, message = "Invalid UTF-8") {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw Error(message);
  }
}
function parseInput(text, message = "Invalid JSON", numbers = "unsigned") {
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    throw Error(message);
  }
  const stack = [];
  let key = "";
  for (const match of text.matchAll(
    /("(?:[^"\\]|\\.)*")(\s*:)?|[{}]|-?\d[\d.eE+-]*/g,
  )) {
    const token = match[0];
    if (match[2]) {
      key = JSON.parse(match[1]);
      const fields = stack.at(-1);
      if (fields?.has(key)) throw Error("Repeated field");
      fields?.add(key);
    } else if (token === "{") stack.push(/* @__PURE__ */ new Set());
    else if (token === "}") stack.pop();
    else if (!match[1]) {
      if (numbers === "credit" && !/^[1-9]\d{0,3}$/.test(token))
        throw Error("Use positive integer row IDs and attempts");
      if (
        (numbers === "unsigned" ||
          (numbers === "horizon" && key === "ledger")) &&
        (!/^\d+$/.test(token) || !Number.isSafeInteger(Number(token)))
      )
        throw Error("Use whole numbers without decimals or exponents");
    }
  }
  return value;
}
// engine/credit-diff.ts
function readCreditInput(text) {
  valid(
    new TextEncoder().encode(text).length <= 524288,
    "Input exceeds 512 KiB",
  );
  return parseInput(text, "Invalid JSON", "credit");
}
function compareCredits(policy, baseline, candidate) {
  const before = creditReview(policy, baseline);
  const after = creditReview(policy, candidate);
  const old = new Set(before.late);
  const current = new Set(after.late);
  const newlyLate = after.late.filter((row) => !old.has(row));
  const noLongerLate = before.late.filter((row) => !current.has(row));
  const stillLate = after.late.filter((row) => old.has(row));
  const amount = (rows, paid) =>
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
var totalPaid = (values) =>
  units(values.reduce((sum, value) => sum + BigInt(value), 0n));
function rowList(rows) {
  return (
    rows.slice(0, 12).join(", ") + (rows.length > 12 ? " …" : "") || "None"
  );
}
function comparisonSummary(policy, base, proposed) {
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
  const step = (t, i) =>
    "row " + t.window[i].row + " (+" + units(t.window[i].credit) + ")";
  const [title, ...rest] = creditSummary(policy, proposed).split("\n");
  const recoveryChanged = base.recovery.flatMap((amount, i) =>
    amount === proposed.recovery[i] ? [] : [i + 1],
  );
  const line = (label, a, b) => "| " + label + " | " + a + " | " + b + " |";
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
// engine/local-input.ts
function readLocalText(path, limit = 65536) {
  let descriptor;
  try {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 524288)
      throw Error();
    descriptor = openSync(
      path,
      constants.O_RDONLY |
        (constants.O_NONBLOCK ?? 0) |
        (constants.O_NOFOLLOW ?? 0),
    );
    const file = fstatSync(descriptor);
    if (!file.isFile() || file.size > limit) throw Error();
    const bytes = new Uint8Array(limit + 1);
    let length = 0;
    while (length < bytes.length) {
      const read = readSync(
        descriptor,
        bytes,
        length,
        bytes.length - length,
        null,
      );
      if (!read) break;
      length += read;
    }
    if (length <= limit) return decodeInput(bytes.subarray(0, length));
  } catch {
  } finally {
    if (descriptor !== void 0) closeSync(descriptor);
  }
  throw Error("Use a readable local UTF-8 file up to " + limit / 1024 + " KiB");
}
// engine/action.ts
var env = process.env;
function read(path) {
  valid(path && !isAbsolute(path), "Relative path required");
  const workspace = realpathSync(env.GITHUB_WORKSPACE || ".");
  const file = resolve(workspace, path);
  const rel = relative(workspace, file);
  valid(
    rel && rel !== ".." && !rel.startsWith(".." + sep) && !isAbsolute(rel),
    "Outside workspace",
  );
  valid(realpathSync(file) === file, "Use a file without symbolic links");
  return readCreditInput(readLocalText(file, 524288));
}
function publish(decision, summary, late, missing, diff) {
  console.log(summary);
  if (env.GITHUB_STEP_SUMMARY)
    appendFileSync(env.GITHUB_STEP_SUMMARY, summary + "\n");
  if (env.GITHUB_OUTPUT)
    appendFileSync(
      env.GITHUB_OUTPUT,
      [
        "decision=" + decision,
        "late-count=" + (late ?? ""),
        "late-units=" + (missing ?? ""),
        ...(diff
          ? [
              "new-late-count=" + diff.newlyLate.length,
              "new-late-units=" + diff.newShortfall,
              "no-longer-late-count=" + diff.noLongerLate.length,
              "still-late-count=" + diff.stillLate.length,
              "first-change=" + (diff.firstChange ?? ""),
            ]
          : []),
        "",
      ].join("\n"),
    );
  process.exitCode = decision === "pass" ? 0 : decision === "hold" ? 1 : 2;
}
try {
  const args = process.argv.slice(2);
  valid(
    args.length === 0 ||
      args.length === 2 ||
      (args.length === 4 && args[2] === "--baseline" && args[3].trim()),
    "Invalid arguments",
  );
  const prior = args.length ? args[3] : env.INPUT_BASELINE;
  const policy = read(args.length ? args[0] : env.INPUT_POLICY);
  const trace = read(args.length ? args[1] : env.INPUT_TRACE);
  const baseline = prior ? read(prior) : void 0;
  const diff = prior ? compareCredits(policy, baseline, trace) : void 0;
  const result = diff?.after ?? creditReview(policy, trace);
  publish(
    result.decision,
    diff
      ? comparisonSummary(policy, baseline, trace)
      : creditSummary(policy, trace),
    result.late.length,
    result.missing,
    diff,
  );
} catch {
  publish(
    "recheck",
    "## PayoutDiff · RECHECK\n\nSupply a valid policy and complete credit traces inside the workspace. Check file sizes, one-based rows, attempt count and base-unit strings.\n\nUsage · `node index.mjs policy.json candidate.json [--baseline base.json]`\n",
  );
}
export {};
