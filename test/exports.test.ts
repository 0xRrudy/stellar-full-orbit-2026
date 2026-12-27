import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { readAmounts, readDestinations } from "../engine/payroll.js";
import { amountToUnits } from "../engine/scenarios.js";
import {
  compareExports,
  readSnapshot,
  readRoster,
  statusSummary,
  statusCsv,
} from "../engine/exports.js";
const dir = "fixtures/exports/";
const csv = (name: string) => readFileSync(dir + name + ".csv", "utf8");
const initial = csv("instructions"),
  base = csv("base"),
  change = csv("change"),
  repair = csv("repair");
const review = (a = base, b = change, c = initial) =>
  compareExports(readRoster(c), readSnapshot(a), readSnapshot(b));

test("SDP templates allow leading-dot fractions only at the CSV boundary", () => {
  const templates = JSON.parse(
    readFileSync(dir + "source.json", "utf8"),
  ).instructions;
  assert.equal(templates.length, 5);
  for (const entry of templates) {
    const csv =
      entry.fields.join(",") +
      "\n" +
      entry.fields
        .map((k: string) => (k === "amount" ? entry.amounts[0] : "test"))
        .join(",");
    assert.deepEqual(readAmounts(csv), ["0.1"]);
  }
  assert.deepEqual(readDestinations("walletAddress,amount\nA,.0000001"), [
    { address: "A", amount: "0.0000001" },
  ]);
  for (const s of ["..5", ".", "-.1", ".0", ".00000001", "1e-7", "00.5"])
    assert.throws(() => readAmounts("amount\n" + s));
  assert.throws(() => amountToUnits(".1"));
});
test("match reordered exports to instructions and separate pending from failed", () => {
  const r = review();
  assert.deepEqual(
    [
      r.before,
      r.after,
      r.pending,
      r.failed,
      r.other,
      r.newlyOpen,
      r.open,
      r.count,
    ],
    ["600", "200", "100", "300", "0", "400", "400", 2],
  );
  assert.deepEqual(
    r.rows.map((v) => [v.row, v.after]),
    [
      [1, "PENDING"],
      [2, "SUCCESS"],
      [3, "FAILED"],
    ],
  );
  const again = review(change, repair);
  assert.equal(again.count, 0);
  assert.equal(again.after, "600");
  assert.equal(again.rows[0].change, "Now successful");
  assert.equal(review(change, change).newlyOpen, "0");
  assert.equal(review(change, change).count, 2);
});
test("same reported success total can conceal a new gap", () => {
  const r = review(csv("same-base"), csv("same-change"));
  assert.equal(r.before, "300");
  assert.equal(r.after, "300");
  assert.equal(r.newlyOpen, "300");
  assert.deepEqual(
    r.rows.map((x) => x.change),
    ["Now successful", "Now successful", "New gap"],
  );
});
test("100 reversed rows retain exact amounts and the final instruction", () => {
  const ids = Array.from({ length: 100 }, (_, i) => i + 1);
  const instructions = [
    "id,paymentID,amount",
    ...ids.map((i) => "r" + i + ",p" + i + ",.0000001"),
  ].join("\n");
  const snapshot = (gap: number) =>
    [
      "ID,ExternalPaymentID,Receiver.ExternalID,Amount,Type,Disbursement.ID,Asset.Code,Asset.Issuer,Status",
      ...ids
        .map((i) =>
          [
            i,
            "p" + i,
            "r" + i,
            "0.0000001",
            "DISBURSEMENT",
            "batch",
            "XLM",
            "",
            i === gap ? "PENDING" : "SUCCESS",
          ].join(","),
        )
        .reverse(),
    ].join("\n");
  const result = review(snapshot(0), snapshot(100), instructions);
  assert.equal(result.before, "0.00001");
  assert.equal(result.newlyOpen, "0.0000001");
  assert.equal(result.rows[99].change, "New gap");
  assert.throws(() => readRoster(instructions + "\nr101,p101,3"));
});

test("incomplete or mismatched exports cannot produce a result", () => {
  for (const s of [
    change.replace("PAY01", "PAY03"),
    change.replace("PAY01", "other"),
    change.replace("change-1", "change-2"),
    change.replace("test-1", "test-4"),
    change.replace("100.0000000", "100.0000001"),
    change.replace("PENDING", "UNKNOWN"),
    change.replace("DISBURSEMENT", "DIRECT"),
    change.replace(",change,", ",different,"),
    change.replace("DEMO", "USD"),
    change.replaceAll("DEMO", "USD"),
    change.replaceAll("GAAAA", "GBBBB"),
    change.replace("ID,Amount", "ID,ID"),
    change.trim().split("\n").slice(0, -1).join("\n"),
    change + " ".repeat(65536),
  ])
    assert.throws(() => review(base, s));
  for (const s of [
    initial.replace("PAY01", "PAY02"),
    initial.replace("PAY02", ""),
    initial.replace("test-3", ""),
  ])
    assert.throws(() => review(base, change, s));
  assert.throws(() =>
    readRoster("paymentID,id,amount,walletAddressMemo\nx,alpha,1,123"),
  );
  assert.throws(() =>
    review(
      base,
      change,
      initial
        .trim()
        .split("\n")
        .map((s, i) => s + (i ? ",test-address" : ",walletAddress"))
        .join("\n"),
    ),
  );
});
test("no identifiers appear in reports or diagnostics", () => {
  const r = review(
    base,
    change.replace("test-2,,,", "test-2,contact-demo,private-demo,"),
  );
  for (const text of [statusCsv(r), statusSummary(r), JSON.stringify(r)])
    assert.doesNotMatch(
      text,
      /PAY0|test-|contact-demo|private-demo|GAAAA|change-2/,
    );
  assert.throws(
    () => readSnapshot(change.replace("PENDING", "private-demo")),
    (e: Error) => !e.message.includes("private-demo"),
  );
});
test("exact at one base unit and includes other open statuses", () => {
  const replace = (s: string) => s.replaceAll("100.0000000", ".0000001");
  const r = review(
    replace(base),
    replace(change).replace("PENDING", "CANCELED"),
    initial.replace(",100", ",0.0000001"),
  );
  assert.equal(r.requested, "500.0000001");
  assert.equal(r.open, "300.0000001");
  assert.equal(r.other, "0.0000001");
});
test("local status comparison exits 1, 0 or 2", () => {
  for (const [from, to, exit, match] of [
    ["base", "change", 1, "REVIEW"],
    ["change", "repair", 0, "ALL REPORTED"],
    ["base", "missing-demo", 2, "RECHECK"],
  ] as const) {
    const p = spawnSync(
      process.execPath,
      [
        "--import",
        "tsx",
        "engine/check-exports.ts",
        ...["instructions", from, to].map((s) => dir + s + ".csv"),
      ],
      { encoding: "utf8" },
    );
    assert.equal(p.status, exit, p.stderr);
    assert.ok((p.stdout + p.stderr).includes(match));
    assert.doesNotMatch(p.stdout + p.stderr, /missing-demo|PAY0|test-[123]/);
  }
});

test("report and row CSV preserve the asset code for issued and native assets", () => {
  const issuer = readSnapshot(base).entries.get("PAY01")!.asset.split(":")[1];
  for (const code of ["USDC", "XLM"]) {
    const convert = (text: string) => {
      const renamed = text.replaceAll("DEMO", code);
      return code === "XLM" ? renamed.replaceAll(issuer, "") : renamed;
    };
    const r = review(convert(base), convert(change));
    assert.equal(r.assetCode, code);
    assert.equal(r.open, "400");
    assert.match(statusSummary(r), new RegExp("Asset code · " + code));
    assert.ok(!statusSummary(r).includes(issuer));
    const lines = statusCsv(r).trim().split("\r\n");
    assert.equal(
      lines[0],
      "instruction,amount,baseline_status,candidate_status,change,asset_code",
    );
    assert.ok(
      lines
        .slice(1)
        .every(
          (row) => row.split(",").length === 6 && row.endsWith("," + code),
        ),
    );
  }
});
