// The policy and deadline are fixed before the first payment.
export const plan = {
  baseline: { build: "skip", batch: 4, atomic: false, frozen: true },
  fifo: { build: "fifo", batch: 4, atomic: false, frozen: true },
  split: { build: "skip", batch: 1, atomic: false, frozen: true },
  atomic: { build: "skip", batch: 4, atomic: true, frozen: true },
  healthy: { build: "skip", batch: 4, atomic: false, frozen: false },
} as const;
export type Case = keyof typeof plan;
export const cases = Object.keys(plan) as Case[];
export const roles = ["A", "B", "C", "D"];
export const amounts = ["100000000", "200000000", "300000000", "400000000"];
export const capital = 1000000000n;
export const limit = 4;
