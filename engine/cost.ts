import { valid } from "./scenarios.js";
import type { Review } from "./review.js";

export type CallCost = {
  charged: string;
  resource: string;
  instructionLimit: number;
};
export function totals(run: Review, full = false) {
  let charged = 0n,
    resource = 0n,
    instructionLimit = 0,
    count = 0;
  for (const s of run.steps) {
    if (!full && s.phase !== "window") continue;
    const c = s.cost;
    valid(
      c &&
        typeof c.charged === "string" &&
        /^(0|[1-9]\d{0,18})$/.test(c.charged) &&
        typeof c.resource === "string" &&
        /^(0|[1-9]\d{0,18})$/.test(c.resource) &&
        BigInt(c.charged) >= BigInt(c.resource) &&
        Number.isSafeInteger(c.instructionLimit) &&
        c.instructionLimit > 0 &&
        c.instructionLimit <= 0xffffffff,
      "Missing or inconsistent cost data",
    );
    charged += BigInt(c.charged);
    resource += BigInt(c.resource);
    instructionLimit += c.instructionLimit;
    count++;
  }
  return { charged, resource, instructionLimit, count };
}
