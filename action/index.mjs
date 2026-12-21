// Generated from engine/action.ts by npm run action:build.
import { appendFileSync, readFileSync, realpathSync, statSync } from "node:fs";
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
function creditReview(policy, trace) {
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
  const blocked = new Set(policy.blocked);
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
// engine/action.ts
var env = process.env;
function read(path) {
  valid(path && !isAbsolute(path), "Relative path required");
  const workspace = realpathSync(env.GITHUB_WORKSPACE || ".");
  const file = realpathSync(resolve(workspace, path));
  const rel = relative(workspace, file);
  valid(
    rel && rel !== ".." && !rel.startsWith(".." + sep) && !isAbsolute(rel),
    "Outside workspace",
  );
  const stat = statSync(file);
  valid(stat.isFile() && stat.size <= 524288, "Invalid file");
  return JSON.parse(
    new TextDecoder("utf-8", { fatal: true }).decode(readFileSync(file)),
  );
}
function publish(decision, summary, late, missing) {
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
        "",
      ].join("\n"),
    );
  process.exitCode = decision === "pass" ? 0 : decision === "hold" ? 1 : 2;
}
try {
  const args = process.argv.slice(2);
  valid(args.length === 0 || args.length === 2, "Two paths required");
  const policy = read(args.length ? args[0] : env.INPUT_POLICY);
  const trace = read(args.length ? args[1] : env.INPUT_TRACE);
  const result = creditReview(policy, trace);
  publish(
    result.decision,
    creditSummary(policy, trace),
    result.late.length,
    result.missing,
  );
} catch {
  publish(
    "recheck",
    "## PayoutDiff · RECHECK\n\nSupply a valid policy and complete credit trace inside the workspace. Check file sizes, one-based rows, attempt count and base-unit strings.\n",
  );
}
export {};
