import { roles } from "./plan.js";

// Values in JSON policy files are decimal strings, never floating-point numbers.
export type Policy = {
  amounts: string[];
  blocked: boolean[];
  batch: number;
  deadline: number;
  atomic: boolean;
};
export type Scenario = { name: string; policy: Policy };
export type Observation = {
  claim?: import("./dispatch.js").Attempt;
  phase: "window" | "recovery" | "retry";
  transfers: { index: number; amount: string }[];
  balances: string[];
  reserve: string;
  paid: number;
};
export function valid(ok: unknown, reason: string): asserts ok {
  if (!ok) throw Error(reason);
}
export function integer(s: string) {
  valid(
    typeof s === "string" && /^(0|[1-9]\d{0,37})$/.test(s),
    "Invalid amount",
  );
  return BigInt(s);
}
export function amountToUnits(n: unknown) {
  valid(
    typeof n === "string" && /^(0|[1-9]\d{0,11})(\.\d{1,7})?$/.test(n),
    "Use a positive decimal string with up to 7 fractional digits",
  );
  const [whole, fraction = ""] = n.split(".");
  const units = BigInt(whole) * 10000000n + BigInt(fraction.padEnd(7, "0"));
  valid(units > 0n, "Each claim must be positive");
  return String(units);
}
export function parseScenarios(input: unknown): Scenario[] {
  valid(
    Array.isArray(input) && input.length >= 1 && input.length <= 24,
    "Expected 1–24 scenarios",
  );
  const names = new Set<string>();
  return input.map((s) => {
    valid(
      s &&
        typeof s === "object" &&
        Object.keys(s).sort().join(",") ===
          "amounts,batch,blocked,deadline,name,policy",
      "Invalid scenario fields",
    );
    valid(
      typeof s.name === "string" &&
        /^[A-Za-z0-9][A-Za-z0-9 .()-]{0,48}$/.test(s.name) &&
        !names.has(s.name),
      "Use unique scenario names",
    );
    names.add(s.name);
    valid(
      s.policy === "independent" || s.policy === "atomic",
      "Unknown policy",
    );
    valid(
      Number.isInteger(s.deadline) && s.deadline >= 1 && s.deadline <= 8,
      "Deadline must be 1–8 calls",
    );
    valid(
      Number.isInteger(s.batch) &&
        s.batch >= 1 &&
        s.batch <= 4 &&
        (s.policy !== "atomic" || s.batch === 4),
      "Invalid batch for policy",
    );
    valid(
      Array.isArray(s.blocked) &&
        new Set(s.blocked).size === s.blocked.length &&
        s.blocked.every(
          (v: unknown) => typeof v === "string" && roles.includes(v),
        ),
      "Invalid blocked recipient",
    );
    valid(
      Array.isArray(s.amounts) && s.amounts.length === roles.length,
      "Expected four amounts",
    );
    const amounts: string[] = s.amounts.map(amountToUnits);
    valid(
      amounts.reduce((n, a) => n + BigInt(a), 0n) <= 9223372036854775807n,
      "Asset supply exceeds a signed i64",
    );
    return {
      name: s.name,
      policy: {
        amounts,
        blocked: roles.map((v) => s.blocked.includes(v)),
        deadline: s.deadline,
        batch: s.batch,
        atomic: s.policy === "atomic",
      },
    };
  });
}

export function validateObservations(steps: Observation[]) {
  valid(
    Array.isArray(steps) && steps.length > 0 && steps.length <= 13,
    "Invalid observation count",
  );
  for (const s of steps) {
    valid(
      s &&
        Array.isArray(s.transfers) &&
        s.transfers.length <= 32 &&
        Array.isArray(s.balances) &&
        s.balances.length === roles.length,
      "Missing balances or events",
    );
    valid(
      Number.isInteger(s.paid) && s.paid >= 0 && s.paid < 16,
      "Invalid settlement mask",
    );
    for (const m of s.transfers) {
      valid(
        m &&
          Number.isInteger(m.index) &&
          m.index >= 0 &&
          m.index < roles.length,
        "Unattributed transfer",
      );
      valid(integer(m.amount) > 0n, "Invalid transfer amount");
    }
    s.balances.forEach(integer);
    integer(s.reserve);
  }
}
