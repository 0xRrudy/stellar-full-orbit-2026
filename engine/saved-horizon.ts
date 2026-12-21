import type { Archive } from "./collect.js";
import type { Report } from "./evidence.js";
import type { RecordXDR } from "./network.js";
import { verifyHorizon, type Read } from "./horizon.js";
import { valid } from "./scenarios.js";
export type Snapshot = {
  format: "payoutdiff.horizon.v1";
  checkedAt: string;
  responses: Record<string, unknown>;
};
// Capture the exact fields compared by the live checker. Keep empty
// effect lists, including zero-transfer calls. Never fill from local XDR.
function project(url: string, row: any) {
  if (url.endsWith("/")) return { network_passphrase: row.network_passphrase };
  if (url.includes("/effects?")) {
    return {
      _embedded: {
        records: row._embedded.records.map((e: any) => {
          const {
            type,
            asset_type,
            asset_code,
            asset_issuer,
            amount,
            account,
            contract,
          } = e;
          return {
            type,
            asset_type,
            asset_code,
            asset_issuer,
            amount,
            account,
            contract,
          };
        }),
      },
    };
  }
  const { hash, ledger, created_at, successful, envelope_xdr, result_xdr } =
    row;
  return { hash, ledger, created_at, successful, envelope_xdr, result_xdr };
}
export async function captureHorizon(
  report: Report,
  txs: RecordXDR[],
  read: Read,
) {
  const responses: Snapshot["responses"] = {};
  await verifyHorizon(report, txs, async (url) => {
    const data = await read(url);
    responses[url] = project(url, data);
    return data;
  });
  const snapshot: Snapshot = {
    format: "payoutdiff.horizon.v1",
    checkedAt: new Date().toISOString(),
    responses,
  };
  await verifySaved(report, txs, snapshot);
  return snapshot;
}
export function archivedTransactions(a: Archive) {
  return [
    a.issue,
    a.wrap,
    a.builds.skip.tx,
    a.builds.fifo.tx,
    ...a.runs.flatMap((r) => [
      r.enroll,
      r.deploy,
      r.fund,
      ...r.before,
      ...(r.repair ? [r.repair] : []),
      ...r.after,
      r.retry,
    ]),
  ];
}
export async function verifySaved(
  report: Report,
  txs: RecordXDR[],
  snapshot: Snapshot,
) {
  valid(
    snapshot.format === "payoutdiff.horizon.v1" &&
      typeof snapshot.checkedAt === "string" &&
      Date.parse(snapshot.checkedAt) >= Date.parse(report.generated) &&
      new Date(snapshot.checkedAt).toISOString() === snapshot.checkedAt,
    "Invalid saved check",
  );
  const expected = [
    ...report.shared,
    ...report.runs.flatMap((r) => [
      r.setup.enroll,
      r.setup.deploy,
      r.setup.fund,
      ...(r.setup.repair ? [r.setup.repair] : []),
      ...r.steps,
    ]),
  ];
  const byHash = new Map(txs.map((t) => [t.hash, t]));
  valid(
    txs.length === report.count &&
      expected.length === report.count &&
      new Set(expected.map((t) => t.hash)).size === expected.length &&
      expected.every((s) => {
        const tx = byHash.get(s.hash);
        return (
          tx &&
          tx.ledger === s.ledger &&
          Number(tx.time) === s.time &&
          tx.order === s.order
        );
      }),
    "Recorded calls differ from report",
  );
  const { responses } = snapshot;
  const remaining = new Set(Object.keys(responses));
  const result = await verifyHorizon(report, txs, async (url) => {
    valid(remaining.delete(url), "Missing saved response");
    return responses[url];
  });
  valid(!remaining.size, "Unexpected saved responses");
  return result;
}
