// Only the compiled scheduler runs in a browser. A matching native scheduler
// drives the actual Soroban contract in examples/merkle/scale.rs.
import encoded from "./router.json";
import { amountToUnits, valid } from "./scenarios.js";
import { units } from "./review.js";

export type Experiment = {
  amounts: string[];
  blocked: number[]; // one-based row numbers
  attempts: number;
  retries: number | "always";
};
export const limit = 4000;
function fields(value: unknown, names: string[]) {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    Object.keys(value).length === names.length &&
    names.every((k) => Object.hasOwn(value, k))
  );
}
export function prepare(spec: Experiment) {
  valid(
    fields(spec, ["amounts", "attempts", "blocked", "retries"]),
    "Invalid plan fields",
  );
  valid(
    spec &&
      Array.isArray(spec.amounts) &&
      spec.amounts.length >= 1 &&
      spec.amounts.length <= 1000,
    "Use 1–1,000 amounts",
  );
  const n = spec.amounts.length;
  valid(
    Array.isArray(spec.blocked) &&
      new Set(spec.blocked).size === spec.blocked.length &&
      spec.blocked.every((i) => Number.isInteger(i) && i >= 1 && i <= n),
    "Use valid, unique blocked row numbers",
  );
  valid(
    Number.isInteger(spec.attempts) &&
      spec.attempts >= 1 &&
      spec.attempts <= limit,
    "Use 1–4,000 attempts",
  );
  valid(
    spec.retries === "always" ||
      (Number.isInteger(spec.retries) &&
        spec.retries >= 0 &&
        spec.retries <= 8),
    "Use 0–8 extra retries or always",
  );
  const amounts = spec.amounts.map((amount, i) => {
    try {
      return amountToUnits(amount);
    } catch (e) {
      throw Error(
        "Amount in row " +
          (i + 1) +
          " · " +
          (e instanceof Error ? e.message : "Invalid amount"),
      );
    }
  });
  valid(
    amounts.reduce((sum, v) => sum + BigInt(v), 0n) <= 9223372036854775807n,
    "Total exceeds Stellar asset supply limit",
  );
  const blockedSet = new Set(spec.blocked);
  return {
    amounts,
    blocked: amounts.map((_, i) => blockedSet.has(i + 1)),
    attempts: spec.attempts,
    retries: spec.retries === "always" ? limit : spec.retries,
  };
}
export function sample(n: number): Experiment {
  valid(Number.isInteger(n) && n >= 1 && n <= 1000, "Invalid sample size");
  return {
    amounts: n === 4 ? ["10", "20", "30", "40"] : Array(n).fill("1"),
    blocked: [1],
    attempts: n,
    retries: 0,
  };
}

type RouterExports = {
  memory: WebAssembly.Memory;
  blocked_ptr(): number;
  order_ptr(): number;
  route(n: number, budget: number, retries: number): number;
};
// route() builds a new Rust Router for each synchronous call. The module
// has no imports. Reuse its fixed scratch space and copy out the result
// before another trial can overwrite it.
let router: RouterExports | undefined;
function route(blocked: boolean[], attempts: number, retry: number) {
  if (!router) {
    const bytes = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
    router = new WebAssembly.Instance(new WebAssembly.Module(bytes))
      .exports as unknown as RouterExports;
  }
  const { memory, blocked_ptr, order_ptr } = router;
  const flags = new Uint8Array(memory.buffer, blocked_ptr(), blocked.length);
  const output = new Uint16Array(memory.buffer, order_ptr(), attempts);
  for (let i = 0; i < blocked.length; i++) flags[i] = Number(blocked[i]);
  try {
    const count = router.route(blocked.length, attempts, retry);
    valid(count > 0 && count <= attempts, "Invalid dispatch length");
    return Array.from(output.subarray(0, count));
  } finally {
    flags.fill(0);
    output.fill(0);
  }
}
function execute(input: ReturnType<typeof prepare>, retry: number) {
  const n = input.amounts.length;
  const order = route(input.blocked, input.attempts, retry);
  const settled = Array<boolean>(n).fill(false);
  const visited = new Set<number>();
  let repeated = 0;
  for (const i of order) {
    valid(i < n && !settled[i], "Invalid dispatch");
    if (visited.has(i)) repeated++;
    visited.add(i);
    settled[i] = !input.blocked[i];
  }
  const late = input.amounts.flatMap((_, i) =>
    !settled[i] && !input.blocked[i] ? [i + 1] : [],
  );
  const total = (select: (i: number) => boolean) =>
    input.amounts
      .reduce((sum, v, i) => (select(i) ? sum + BigInt(v) : sum), 0n)
      .toString();
  return {
    order,
    settled,
    late,
    lateAmount: total((i) => !settled[i] && !input.blocked[i]),
    held: total((i) => !settled[i]),
    paid: total((i) => settled[i]),
    repeated,
    decision: input.blocked.every(Boolean)
      ? "recheck"
      : late.length
        ? "hold"
        : "pass",
  };
}

// Single-policy trials don't need a baseline and a second counterfactual.
export function schedule(spec: Experiment) {
  const input = prepare(spec);
  return execute(input, input.retries);
}

export function experiment(spec: Experiment) {
  const input = prepare(spec);
  const before = execute(input, limit);
  const after = execute(input, input.retries);
  // With zero retries the first pass tries every row in order.
  const minimum = input.blocked.lastIndexOf(false) + 1;
  const divergence = before.order.findIndex((idx, k) => idx !== after.order[k]);
  const lateBefore = before.late.length,
    lateAfter = after.late.length;
  const note =
    minimum === 0
      ? "No eligible recipients. Check recovery before release."
      : input.attempts < minimum
        ? "Even moving on immediately leaves unpaid claims. Allow at least " +
          minimum +
          " attempts with 0 extra retries or reconsider the cutoff."
        : lateAfter
          ? "Repeated attempts use the available slots. Set extra retries to 0 to pay all eligible claims within the cutoff."
          : lateBefore
            ? "Moving past a refused claim restores on-time payment for " +
              (lateBefore - lateAfter) +
              " eligible " +
              (lateBefore - lateAfter === 1 ? "recipient." : "recipients.")
            : "Both policies pay all eligible recipients before the cutoff.";
  return {
    before,
    after,
    minimum,
    note,
    firstChange: divergence < 0 ? null : divergence + 1,
    avoided: String(BigInt(before.lateAmount) - BigInt(after.lateAmount)),
    eligible: input.blocked.filter((b) => !b).length,
  };
}

export type HostReading = {
  root: string;
  order: number[];
  settled: boolean[];
  held: string;
  cpu: number[];
  peak: number;
  windowMs: number;
  totalMs: number;
  retry: string;
  finalReserve: string;
};
export type HostComparison = {
  format: "payoutdiff.experiment.v1";
  spec: Experiment;
  sha256: string;
  readings: HostReading[];
};
export function checkHost(record: HostComparison) {
  valid(
    fields(record, ["format", "spec", "readings", "sha256"]) &&
      record.format === "payoutdiff.experiment.v1" &&
      typeof record.sha256 === "string" &&
      /^[a-f0-9]{64}$/.test(record.sha256) &&
      Array.isArray(record.readings) &&
      record.readings.length === 2,
    "Expected a host experiment",
  );
  const result = experiment(record.spec);
  for (const [idx, r] of record.readings.entries()) {
    const expected = idx === 0 ? result.before : result.after;
    valid(
      fields(r, [
        "root",
        "order",
        "settled",
        "held",
        "cpu",
        "peak",
        "windowMs",
        "totalMs",
        "retry",
        "finalReserve",
      ]) &&
        typeof r.root === "string" &&
        /^[a-f0-9]{64}$/.test(r.root) &&
        record.readings[0].root === r.root,
      "Merkle root mismatch",
    );
    valid(
      JSON.stringify(r.order) === JSON.stringify(expected.order) &&
        JSON.stringify(r.settled) === JSON.stringify(expected.settled) &&
        r.held === expected.held,
      "Host and scheduler disagree",
    );
    valid(
      r.retry === "already-claimed" && r.finalReserve === "0",
      "Unconfirmed settlement or duplicate check",
    );
    valid(
      Array.isArray(r.cpu) &&
        r.cpu.length === 3 &&
        [...r.cpu, r.peak, r.windowMs, r.totalMs].every(
          (v) => Number.isSafeInteger(v) && v >= 0,
        ) &&
        Number.isSafeInteger(r.cpu.reduce((total, c) => total + c, 0)) &&
        r.cpu[1] > 0 === expected.settled.includes(false) &&
        r.peak <= Math.max(...r.cpu) &&
        r.peak >= r.cpu[2] &&
        r.cpu[0] > 0 &&
        r.cpu[2] > 0 &&
        r.peak > 0 &&
        r.totalMs >= r.windowMs,
      "Invalid measurements",
    );
  }
  return result;
}
export function hostMarkdown(record: HostComparison) {
  const report = checkHost(record);
  const { spec } = record;
  return [
    "## PayoutDiff · " + report.after.decision.toUpperCase(),
    "",
    "Local Soroban host · " +
      spec.amounts.length +
      " recipients · " +
      spec.attempts +
      " attempts allowed · extra retries set to " +
      spec.retries,
    "",
    "Shared WASM `" + record.sha256 + "`",
    "",
    "| Policy | On time | Late | DEMO late | Repeated attempts | Window CPU | Full CPU | Window ms | Total ms |",
    "| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
    ...record.readings.map((r, i) => {
      const p = i === 0 ? report.before : report.after;
      return (
        "| " +
        [
          i === 0 ? "Always retry" : "Proposed",
          report.eligible - p.late.length,
          p.late.length,
          units(p.lateAmount),
          p.repeated,
          r.cpu[0],
          r.cpu.reduce((a, b) => a + b, 0),
          r.windowMs,
          r.totalMs,
        ].join(" | ") +
        " |"
      );
    }),
    "",
    report.note,
    "",
    "Both runs settled after repair. A repeat claim was rejected with zero extra paid. CPU counts are SDK estimates. Durations include host checks and exclude initial setup. No network fees were incurred.",
    "",
  ].join("\n");
}
