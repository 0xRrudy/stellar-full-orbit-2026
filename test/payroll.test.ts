import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { payrollGroups } from "../engine/payroll.js";

test("the example payroll generates the pinned Merkle scenarios with no identities", () => {
  const groups = payrollGroups(readFileSync("fixtures/payroll.csv", "utf8"));
  assert.equal(groups.length, 1);
  assert.deepEqual(
    groups[0],
    JSON.parse(readFileSync("fixtures/merkle.json", "utf8")),
  );
  assert.doesNotMatch(JSON.stringify(groups), /@|demo-00|fictional/);
});
test("accept quoted instructions, BOM and reordered headers without exposing contact or memo", () => {
  const input =
    "\uFEFFamount,phone,id,verification,walletAddressMemo\r\n" +
    Array.from(
      { length: 8 },
      (_, i) =>
        '"' + (i + 1) + '.0000001",555001,local,"test, secret",do-not-export',
    ).join("\r\n");
  const result = payrollGroups(input);
  assert.equal(result.length, 2);
  assert.equal(result[1][0].amounts[0], "5.0000001");
  assert.doesNotMatch(JSON.stringify(result), /555001|local|secret|export/);
});
test("invalid CSV fails without echoing values or quietly discarding extra rows", () => {
  for (const input of [
    "amount\n12\n3",
    "amount\n" + "1\n".repeat(5),
    "amount\n" + "1\n".repeat(28),
    "amount,amount\n" + "1,2\n".repeat(4),
    'email,amount\nprivate@example.invalid,"2\n',
    "phone,amount\n" + "secret,NaN\n".repeat(4),
    "amount\n" + "0.00000001\n".repeat(4),
    "amount\n1\n1\n1\n1\n1\n1\n1\n-1",
    "amount\n" + "0".repeat(65536),
  ]) {
    assert.throws(
      () => payrollGroups(input),
      (err) => err instanceof Error && !/secret|private|NaN/.test(err.message),
    );
  }
});
