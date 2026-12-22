import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { decodeInput, parseInput } from "../engine/input";
import { readBytes } from "../engine/response";
import { file } from "./common";

type RecordName = "report.json" | "lab.json" | "archive.json" | "horizon.json";
declare const __PAYOUT_RECORDS__: Record<
  RecordName,
  { size: number; sha256: string }
>;

// Hash the original bytes, including XDR metadata outside the Horizon fields.
// The embedded and hosted versions share this check and load files on demand.
export async function readRecord(name: RecordName, signal?: AbortSignal) {
  const expected = __PAYOUT_RECORDS__[name];
  const timeout = AbortSignal.timeout(15000);
  const response = await fetch(file(name), {
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    credentials: "omit",
    redirect: "error",
    referrerPolicy: "no-referrer",
  });
  if (!response.ok) throw Error("Recording unavailable");
  const bytes = await readBytes(
    response,
    expected.size,
    "Recording size differs",
  );
  if (
    bytes.length !== expected.size ||
    bytesToHex(sha256(bytes)) !== expected.sha256
  )
    throw Error("Recording differs from this build");
  return parseInput(decodeInput(bytes));
}
