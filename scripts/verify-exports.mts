// Optional, read-only source check. Never save the upstream contact fields.
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { parse } from "csv-parse/sync";
import { readAmounts } from "../engine/payroll.js";
import { compareExports, readRoster, readSnapshot } from "../engine/exports.js";
const anchor = JSON.parse(readFileSync("fixtures/exports/source.json", "utf8"));
const rev = "17660115b515ea2a33168afbb7bedd402bb25729";
assert.equal(anchor.commit, rev);
async function readSource(ref: { path: string; sha256: string }) {
  assert.ok(/^(internal|dev)\/[a-zA-Z0-9_/-]+\.(go|csv)$/.test(ref.path));
  const body = await fetch(
    "https://raw.githubusercontent.com/stellar/stellar-disbursement-platform-backend/" +
      rev +
      "/" +
      ref.path,
    {
      credentials: "omit",
      redirect: "error",
      signal: AbortSignal.timeout(25000),
    },
  );
  assert.ok(body.ok, "Pinned upstream file unavailable");
  const bytes = new Uint8Array(await body.arrayBuffer());
  assert.equal(createHash("sha256").update(bytes).digest("hex"), ref.sha256);
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}
assert.equal(anchor.instructions.length, 5);
assert.equal(
  new Set(anchor.instructions.map((s: { path: string }) => s.path)).size,
  5,
);
for (const f of anchor.instructions) {
  const csv = await readSource(f);
  assert.deepEqual(readAmounts(csv), ["0.1"]);
  const pair = f.path.startsWith("dev/") ? "sample" : "integration";
  const load = (kind: string) =>
    readSnapshot(
      readFileSync(
        "fixtures/sdp-exports/" + pair + "-" + kind + ".csv",
        "utf8",
      ),
    );
  const result = compareExports(readRoster(csv), load("base"), load("change"));
  assert.equal(result.match, "Unique receiver ID");
  assert.equal(result.before, "0.1");
  assert.equal(result.pending, "0.1");
  assert.equal(result.newlyOpen, "0.1");
  console.log(
    "Original instruction CSV matched to two local exports · " + f.path,
  );
}
const source = await readSource(anchor.test);
const fields = source.match(
  /expectedHeaders := \[\]string\{\s*("ID", "Amount", "StellarTransactionID"[^}]+)}/,
);
assert.ok(fields);
const order = Array.from(fields[1].matchAll(/"([^"]+)"/g), (m) => m[1]);
const text = readFileSync("fixtures/exports/change.csv", "utf8");
const [header] = parse(text);
assert.equal(order.length, 20);
assert.deepEqual(header, order);
const actual = readSnapshot(text);
const paymentData = source.slice(source.indexOf("pendingPayment :="));
const entries = Array.from(
  paymentData.matchAll(
    /Amount:\s+"(\d+)",\s+Status:\s+data\.(\w+)PaymentStatus,[^}]*?ExternalPaymentID:\s+"(PAY0[1-3])"/g,
  ),
);
assert.equal(entries.length, 3);
assert.equal(actual.entries.size, 3);
for (const [, amount, status, id] of entries) {
  const snapshot = actual.entries.get(id);
  assert.equal(snapshot?.amount, String(BigInt(amount) * 10000000n));
  assert.equal(snapshot?.state, status.toUpperCase());
}
console.log(
  "20 export headers and three payment ID, amount and status tuples match the upstream Go test. Other fields and paired runs are synthetic.",
);
