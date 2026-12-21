// A narrower, read-only corroboration of recorded transactions. Horizon's
// effects alone cannot reconstruct Soroban storage or check claim obligations.
import type { Archive } from "./collect.js";
import type { Report } from "./evidence.js";
import type { RecordXDR } from "./network.js";
import type { Step, Review } from "./review.js";
import { valid } from "./scenarios.js";
import { parseInput } from "./input.js";

const root = "https://horizon-testnet.stellar.org";
const network = "Test SDF Network ; September 2015";
const maxEffects = 200;
const effectQuery = "/effects?limit=" + maxEffects;

export function horizonLink(hash: string, effects = false) {
  valid(/^[a-f0-9]{64}$/.test(hash), "Invalid Testnet hash");
  return root + "/transactions/" + hash + (effects ? effectQuery : "");
}

function object(row: unknown): Record<string, unknown> {
  valid(
    row && typeof row === "object" && !Array.isArray(row),
    "Malformed Horizon response",
  );
  return row as Record<string, unknown>;
}

function movement(entry: unknown, issuer: string) {
  const row = object(entry);
  valid(
    row.asset_type === "credit_alphanum4" &&
      row.asset_code === "DEMO" &&
      row.asset_issuer === issuer,
    "Asset or issuer differs",
  );
  valid(
    row.type === "account_credited" || row.type === "contract_debited",
    "Unexpected payout effect",
  );
  const destination =
    row.type === "account_credited" ? row.account : row.contract;
  valid(
    typeof destination === "string" && /^[GC][A-Z2-7]{55}$/.test(destination),
    "Missing payout address",
  );
  valid(
    typeof row.amount === "string" &&
      /^(0|[1-9]\d{0,11})\.\d{7}$/.test(row.amount),
    "Invalid effect amount",
  );
  const amount = BigInt(row.amount.replace(".", ""));
  return [row.type, destination, amount.toString()].join("/");
}

export function checkEffects(
  response: unknown,
  issuer: string,
  run: Review,
  step: Step,
) {
  const effects = object(object(response)._embedded).records;
  valid(
    Array.isArray(effects) && effects.length < maxEffects,
    "Missing or paginated payout effects",
  );
  const expected = step.transfers.flatMap(({ index, amount }) => [
    "contract_debited/" + run.vault + "/" + amount,
    "account_credited/" + run.addresses[index] + "/" + amount,
  ]);
  // Keep multiplicities. Two identical debits can be legitimate.
  const actual = effects.map((entry) => movement(entry, issuer)).sort();
  expected.sort();
  valid(
    actual.length === expected.length &&
      actual.every((e, i) => e === expected[i]),
    "Payment effects differ from recorded transfers",
  );
}

export function checkReceipt(response: unknown, tx: RecordXDR) {
  const row = object(response);
  valid(
    row.hash === tx.hash &&
      row.ledger === tx.ledger &&
      row.successful === true &&
      typeof row.created_at === "string" &&
      Date.parse(row.created_at) === Number(tx.time) * 1000,
    "Transaction identity, success or ledger time differs",
  );
  valid(
    typeof tx.envelope === "string" &&
      tx.envelope.length &&
      row.envelope_xdr === tx.envelope,
    "Transaction envelope differs",
  );
  valid(
    typeof tx.result === "string" &&
      tx.result.length &&
      row.result_xdr === tx.result,
    "Transaction result differs",
  );
}

export type Read = (url: string) => Promise<unknown>;
export async function readHorizon(url: string, signal?: AbortSignal) {
  valid(
    url === root + "/" ||
      /^https:\/\/horizon-testnet\.stellar\.org\/transactions\/[a-f0-9]{64}(\/effects\?limit=200)?$/.test(
        url,
      ),
    "Unexpected Horizon URL",
  );
  const limit = AbortSignal.timeout(15000);
  const response = await fetch(url, {
    redirect: "error",
    credentials: "omit",
    referrerPolicy: "no-referrer",
    cache: "no-store",
    signal: signal ? AbortSignal.any([signal, limit]) : limit,
  });
  if (!response.ok) throw Error("Horizon HTTP " + response.status);
  const maxBytes = 1048576;
  const declared = response.headers.get("content-length");
  if (declared && Number(declared) > maxBytes)
    throw Error("Horizon response exceeds 1 MiB");
  const reader = response.body?.getReader();
  if (!reader) throw Error("Empty Horizon response");
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      throw Error("Horizon response exceeds 1 MiB");
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw Error("Invalid Horizon UTF-8");
  }
  return parseInput(text, "Invalid Horizon JSON");
}

// The short browser path checks the baseline's first payout, the whole FIFO
// trace (including recovery and retry) and all four split calls.
export function reviewSample(archive: Archive, report: Report) {
  const items = archive.runs.flatMap((run) => {
    if (run.id === "fifo") return [...run.before, ...run.after, run.retry];
    if (run.id === "baseline") return run.before.slice(0, 1);
    if (run.id === "split") return run.before;
    return [];
  });
  const expected = report.runs.flatMap((run) => {
    if (run.id === "fifo") return run.steps;
    if (run.id === "baseline") return run.steps.slice(0, 1);
    if (run.id === "split") return run.steps.slice(0, 4);
    return [];
  });
  valid(
    items.length === 11 &&
      expected.length === items.length &&
      expected.every(
        (s, i) =>
          s.hash === items[i].hash &&
          s.ledger === items[i].ledger &&
          s.time === Number(items[i].time),
      ),
    "Report and recorded calls differ",
  );
  return items;
}

export async function verifyHorizon(
  report: Report,
  transactions: RecordXDR[],
  read: Read,
  progress?: (checked: number) => void,
) {
  valid(
    transactions.length > 0 &&
      new Set(transactions.map((t) => t.hash)).size === transactions.length,
    "Missing or duplicate transaction",
  );
  const info = object(await read(root + "/"));
  valid(
    info.network_passphrase === network,
    "Horizon is not on Stellar Testnet",
  );
  const steps = new Map(
    report.runs.flatMap((run) =>
      run.steps.map((step) => [step.hash, { step, run }] as const),
    ),
  );
  let checked = 0,
    calls = 0,
    credits = 0;
  for (const tx of transactions) {
    try {
      checkReceipt(await read(horizonLink(tx.hash)), tx);
      const found = steps.get(tx.hash);
      if (found) {
        const { step, run } = found;
        checkEffects(
          await read(horizonLink(tx.hash, true)),
          report.issuer,
          run,
          step,
        );
        calls++;
        credits += step.transfers.length;
      }
      checked++;
      progress?.(checked);
    } catch (error) {
      const reason = error instanceof Error ? error.message : "Lookup failed";
      throw Error(tx.hash.slice(0, 10) + " · " + reason);
    }
  }
  return { checked, calls, credits };
}
