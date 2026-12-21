// Verify a pinned public test fixture. Retain no contact or identity fields.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const rev = "3388d1b50da7eb416e6f79e5d7d8bd432d641788";
const url =
  "https://raw.githubusercontent.com/stellar/stellar-disbursement-platform-backend/" +
  rev +
  "/internal/data/disbursement_instructions_test.go";
const response = await fetch(url, {
  redirect: "error",
  credentials: "omit",
  signal: AbortSignal.timeout(20000),
});
assert.ok(response.ok, "SDP sample unavailable");
const bytes = new Uint8Array(await response.arrayBuffer());
assert.equal(
  createHash("sha256").update(bytes).digest("hex"),
  "8786a74060d77a64ff4e7fac4f2c07a09e8e7dab0f90681dc34f948770ecc5fa",
);
const text = new TextDecoder().decode(bytes);
const rows = Array.from(
  text.matchAll(
    /smsInstruction([123]) := DisbursementInstruction\{[^}]*\bAmount:\s*"([0-9.]+)"/g,
  ),
);
assert.equal(rows.length, 3);
assert.ok(
  text.includes(
    "smsInstructions := []*DisbursementInstruction{&smsInstruction1, &smsInstruction2, &smsInstruction3}",
  ),
);
const policy = JSON.parse(readFileSync("fixtures/sdp/policy.json", "utf8"));
assert.deepEqual(
  rows.map((r) => r[1]),
  ["1", "2", "3"],
);
assert.deepEqual(
  rows.map((r) => r[2]),
  policy.amounts,
);
console.log(
  "SDP test amounts match in order · " +
    policy.amounts.join(", ") +
    " · " +
    rev,
);
