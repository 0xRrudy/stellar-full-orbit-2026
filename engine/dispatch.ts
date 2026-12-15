import { valid, type Policy, type Observation } from "./scenarios.js";
export const upstream = "53536cff84f45f2a436f00afd3a9e7eb208cc783";
export const upstreamLink =
  "https://github.com/stellar/soroban-examples/tree/" +
  upstream +
  "/merkle_distribution";
export type Dispatch = "rotate" | "retry-first";

export type Attempt = {
  index: number;
  authorized: boolean;
  status: "paid" | "blocked" | "already-claimed";
  root: string;
};

// A refusal consumes an attempt in this comparison. Distinguish it from a
// confirmed zero-transfer invocation of the local queue or the Testnet fixture.
export function validateDispatch(
  steps: Observation[],
  policy: Policy,
  mode: Dispatch,
) {
  valid(
    !policy.atomic && policy.batch === 1 && policy.deadline === 4,
    "Expected four independent single-claim attempts",
  );
  let closed = 0;
  const root = steps[0].claim?.root;
  valid(
    typeof root === "string" && /^[a-f0-9]{64}$/.test(root),
    "Missing Merkle root",
  );
  for (const [slot, step] of steps.entries()) {
    const c = step.claim;
    valid(c && c.root === root, "Claim proof root differs");
    const next = policy.amounts.findIndex((_, i) => !(closed & (1 << i)));
    const i =
      step.phase === "retry"
        ? 0
        : step.phase === "window" && mode === "rotate"
          ? slot
          : next;
    valid(i >= 0 && c.index === i, "Unexpected dispatch order");
    const eligible = step.phase !== "window" || !policy.blocked[i];
    valid(c.authorized === eligible, "Authorization mismatch");
    const status =
      step.phase === "retry"
        ? "already-claimed"
        : eligible
          ? "paid"
          : "blocked";
    valid(c.status === status, "Unexpected claim result");
    if (status === "paid") closed |= 1 << i;
    valid(step.paid === closed, "Unexpected claim storage change");
    valid(
      step.transfers.every((m) => m.index === i),
      "Wrong payment destination",
    );
  }
  valid(closed === 15, "Unsettled Merkle distribution");
  return root;
}
