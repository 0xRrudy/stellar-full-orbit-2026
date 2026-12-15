import {
  Asset,
  Keypair,
  Networks,
  StrKey,
  xdr,
  type rpc,
} from "@stellar/stellar-sdk";
import { enrollmentLines } from "./evidence.js";
import type { Archive } from "./collect.js";
import { amounts } from "./plan.js";
import { units } from "./review.js";
import { amountToUnits, valid } from "./scenarios.js";
import { prepare } from "./experiment.js";
import { type Reason, type Snapshot, validateSnapshot } from "./preflight.js";
import { readDestinations } from "./payroll.js";

type Line = { balance: bigint; limit: bigint; buying: bigint; flags: number };
export function eligibility(line: Line | undefined, amount: bigint): Reason {
  if (!line) return "missing";
  const { flags, limit, balance, buying } = line;
  valid(
    Number.isInteger(flags) &&
      flags >= 0 &&
      flags <= 7 &&
      (flags & 3) !== 3 &&
      balance >= 0n &&
      buying >= 0n &&
      limit > 0n &&
      balance + buying <= limit,
    "Invalid trustline data",
  );
  if (!(flags & 1)) return "unauthorized";
  return amount > limit - balance - buying ? "capacity" : "ready";
}
function values(line: xdr.TrustLineEntry): Line {
  return {
    limit: line.limit,
    balance: line.balance,
    flags: line.flags,
    buying: line.ext.type === "v1" ? line.ext.v1.liabilities.buying : 0n,
  };
}
export function source(csv: string, token: string) {
  const parts = token.split(":");
  const [code, issuer] = parts;
  valid(
    parts.length === 2 &&
      /^[A-Za-z0-9]{1,12}$/.test(code) &&
      StrKey.isValidEd25519PublicKey(issuer),
    "Use an issued asset CODE:G… on Testnet",
  );
  const asset = new Asset(code, issuer);
  const rows = readDestinations(csv);
  const seen = new Set<string>();
  for (const [i, row] of rows.entries()) {
    valid(
      StrKey.isValidEd25519PublicKey(row.address) &&
        row.address !== issuer &&
        !seen.has(row.address),
      "Use a distinct non-issuer G address at row " + (i + 1),
    );
    seen.add(row.address);
  }
  prepare({
    amounts: rows.map((r) => r.amount),
    blocked: [],
    attempts: rows.length,
    retries: 0,
  });
  return { rows, asset };
}
type Batch = ReturnType<typeof source>;
function summarize(
  { asset, rows }: Batch,
  ledger: number,
  lines: Map<string, xdr.TrustLineEntry>,
): Snapshot {
  return validateSnapshot({
    format: "payoutdiff.preflight.v1",
    ledger,
    code: asset.code,
    assetId: asset.contractId(Networks.TESTNET),
    rows: rows.map(({ amount, address }) => {
      const line = lines.get(address);
      return {
        amount,
        status: eligibility(
          line && values(line),
          BigInt(amountToUnits(amount)),
        ),
      };
    }),
  });
}
export function historical(archive: Archive, id: "fifo" | "healthy" = "fifo") {
  const run = archive.runs.find((r) => r.id === id)!;
  const csv =
    [
      "walletAddress,amount",
      ...run.addresses.map((addr, i) => addr + "," + units(amounts[i])),
    ].join("\n") + "\n";
  const token = "DEMO:" + archive.issuer;
  const batch = source(csv, token);
  const lines = enrollmentLines(run.enroll, batch.asset);
  valid(
    lines.size === batch.rows.length &&
      batch.rows.every((r) => lines.has(r.address)),
    "Incomplete enrollment",
  );
  return { snapshot: summarize(batch, run.enroll.ledger, lines), csv, token };
}

type Lookup = (
  ...keys: xdr.LedgerKey[]
) => Promise<rpc.Api.GetLedgerEntriesResponse>;
export async function lookup(batch: Batch, read: Lookup) {
  const { asset, rows } = batch;
  const keys = rows.map(({ address }) =>
    xdr.LedgerKey.trustline(
      new xdr.LedgerKeyTrustLine({
        accountId: Keypair.fromPublicKey(address).xdrAccountId(),
        asset: asset.toTrustLineXdrObject(),
      }),
    ),
  );
  let response;
  try {
    response = await read(...keys);
  } catch {
    throw Error("Testnet trustline read failed. Retry later.");
  }
  const { entries, latestLedger } = response;
  valid(
    Array.isArray(entries) && latestLedger > 0,
    "Incomplete Testnet response",
  );
  const requested = new Set(keys.map((k) => k.toXdr("base64")));
  const lines = new Map<string, xdr.TrustLineEntry>();
  for (const { key, val, lastModifiedLedgerSeq } of entries) {
    valid(
      key.type === "trustline" &&
        val.type === "trustline" &&
        requested.delete(key.toXdr("base64")) &&
        (lastModifiedLedgerSeq === undefined ||
          (lastModifiedLedgerSeq > 0 && lastModifiedLedgerSeq <= latestLedger)),
      "Unexpected trustline response",
    );
    const line = val.trustLine;
    valid(
      line.asset.equals(key.trustLine.asset) &&
        line.accountId.equals(key.trustLine.accountId),
      "Trustline key mismatch",
    );
    lines.set(
      StrKey.encodeEd25519PublicKey(line.accountId.ed25519.value),
      line,
    );
  }
  // In a successful getLedgerEntries response, nonexistent keys are omitted.
  return summarize(batch, latestLedger, lines);
}
