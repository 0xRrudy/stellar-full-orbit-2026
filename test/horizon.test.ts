import { test } from "node:test";
import assert from "node:assert/strict";
import { loadArchive, replay } from "../engine/evidence.js";
import {
  checkEffects,
  checkReceipt,
  horizonLink,
  reviewSample,
  verifyHorizon,
} from "../engine/horizon.js";

const archive = loadArchive("evidence");
const { report, transactions } = replay(archive);
const sample = reviewSample(archive, report);
const fifo = report.runs.find((r) => r.id === "fifo")!;
const paid = fifo.steps[4];
const tx = sample.find((t) => t.hash === paid.hash)!;
const network = { network_passphrase: "Test SDF Network ; September 2015" };
function receipt(t: typeof tx) {
  return {
    hash: t.hash,
    ledger: t.ledger,
    successful: true,
    created_at: new Date(Number(t.time) * 1000).toISOString(),
    envelope_xdr: t.envelope,
    result_xdr: t.result,
  };
}
const effects = (records: unknown[]) => ({ _embedded: { records } });
function rows(hash: string) {
  const run = report.runs.find((r) => r.steps.some((s) => s.hash === hash))!;
  const step = run.steps.find((s) => s.hash === hash)!;
  return step.transfers.flatMap(({ index, amount }) => {
    const asset = {
      asset_type: "credit_alphanum4",
      asset_code: "DEMO",
      asset_issuer: report.issuer,
      amount: String(BigInt(amount) / 10000000n) + ".0000000",
    };
    return [
      { ...asset, type: "account_credited", account: run.addresses[index] },
      { ...asset, type: "contract_debited", contract: run.vault },
    ];
  });
}

test("short check covers first baseline payment, FIFO through retry and split through cutoff", async () => {
  assert.equal(sample.length, 11);
  const progress: number[] = [];
  const urls: string[] = [];
  const outcome = await verifyHorizon(
    report,
    sample,
    async (u) => {
      urls.push(u);
      const url = new URL(u);
      assert.equal(url.origin, "https://horizon-testnet.stellar.org");
      if (url.pathname === "/") return network;
      const hash = url.pathname.split("/")[2];
      return url.search
        ? effects(rows(hash).reverse())
        : receipt(transactions.find((t) => t.hash === hash)!);
    },
    (n) => progress.push(n),
  );
  assert.equal(urls.length, 23);
  assert.equal(urls[2], horizonLink(sample[0].hash, true));
  assert.deepEqual(outcome, { checked: 11, calls: 11, credits: 10 });
  assert.deepEqual(
    progress,
    Array.from({ length: 11 }, (_, i) => i + 1),
  );
});
test("incomplete and inconsistent inputs do not result in a live match", async () => {
  const wrong = structuredClone(archive);
  wrong.runs[1].before.pop();
  assert.throws(() => reviewSample(wrong, report), /differ/);
  assert.throws(() => horizonLink("not-a-hash"), /hash/);
  await assert.rejects(
    verifyHorizon(report, [], async () => network),
    /Missing/,
  );
  await assert.rejects(
    verifyHorizon(report, [tx, tx], async () => network),
    /duplicate/,
  );
  await assert.rejects(
    verifyHorizon(report, sample, async () => ({
      network_passphrase: "mainnet",
    })),
    /Testnet/,
  );
  await assert.rejects(
    verifyHorizon(report, sample, async (u) => {
      if (u.endsWith("/")) return network;
      throw Error("HTTP 404");
    }),
    /HTTP 404/,
  );
});
test("a different ledger, timestamp, envelope, result or hash invalidates a successful receipt", () => {
  const ok = receipt(tx);
  checkReceipt(ok, tx);
  for (const field of Object.keys(ok))
    assert.throws(() => checkReceipt({ ...ok, [field]: null }, tx));
});
test("credit, matching debit, exact amount and issuer are all required", () => {
  const original = rows(tx.hash);
  const check = (records: unknown[]) =>
    checkEffects(effects(records), report.issuer, fifo, paid);
  check(original);
  for (const [index, change] of [
    [0, { account: fifo.addresses[1] }],
    [1, { contract: report.sac }],
    [0, { asset_issuer: "other" }],
    [0, { asset_code: "XLM" }],
    [0, { amount: "10.0000001" }],
    [1, { amount: "10" }],
    [1, { type: "other" }],
  ] as const) {
    const altered = original.map((r, i) =>
      i === index ? { ...r, ...change } : r,
    );
    assert.throws(() => check(altered));
  }
  assert.throws(() => check(original.slice(1)));
  assert.throws(() => check([...original, original[0]]));
  assert.throws(() => check(Array(200).fill(original[0])), /paginated/);
});
test("zero-transfer calls need an explicit empty effect list", () => {
  const check = (x: unknown) =>
    checkEffects(x, report.issuer, fifo, fifo.steps[0]);
  check(effects([]));
  assert.throws(() => check({}));
  assert.throws(() => check(effects(rows(tx.hash))));
});
