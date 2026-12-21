// Small synthetic snapshots show where to supply your test's balance reads.
// Use distinct, stable test keys and one asset ID that includes the issuer.
import { recordPair } from "./record-credits.mjs";
import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const output = process.argv[2];
if (!output) throw Error("Provide a new output directory");
const snapshot = (reserve, a, b, c) => ({
  asset: "DEMO/test-issuer",
  reserve,
  balances: [a, b, c].map((balance, i) => ({
    key: ["A", "B", "C"][i],
    balance,
  })),
});
const start = snapshot("1000000000", "0", "0", "0");
const settled = snapshot("0", "100000000", "450000000", "450000000");
const common = { initial: start, afterRepair: settled, afterRetry: settled };
const refused = { row: 1, snapshot: start };
const paidB = {
  row: 2,
  snapshot: snapshot("550000000", "0", "450000000", "0"),
};
const paidC = {
  row: 3,
  snapshot: snapshot("550000000", "0", "0", "450000000"),
};
const updated = {
  row: 3,
  snapshot: snapshot("100000000", "0", "450000000", "450000000"),
};
const base = { ...common, window: [refused, refused, paidB] };
const change = { ...common, window: [refused, refused, paidC] };
const fix = { ...common, window: [refused, paidB, updated] };
const { baseline, candidate } = recordPair(base, change);
const { candidate: repaired } = recordPair(base, fix);
mkdirSync(output);
for (const [name, data] of Object.entries({
  base: baseline,
  change: candidate,
  fix: repaired,
})) {
  writeFileSync(
    join(output, name + ".json"),
    JSON.stringify(data, null, 2) + "\n",
    { flag: "wx" },
  );
}
