import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { decodeInput, parseInput } from "../engine/input";
import { fetchBytes } from "../engine/response";
import { file } from "./common";

type RecordName =
  | "report.json"
  | "lab.json"
  | "archive.json"
  | "horizon.json"
  | "exports.json"
  | "schedules.json";
declare const __PAYOUT_RECORDS__: Record<
  RecordName,
  { size: number; sha256: string }
>;

// Hash the original bytes, including XDR metadata outside the Horizon fields.
// The embedded and hosted versions share this check and load files on demand.
export async function readRecord(name: RecordName, signal?: AbortSignal) {
  const expected = __PAYOUT_RECORDS__[name];
  const bytes = await fetchBytes(
    file(name),
    "Recording",
    expected.size,
    "Recording size differs",
    signal,
  );
  if (
    bytes.length !== expected.size ||
    bytesToHex(sha256(bytes)) !== expected.sha256
  )
    throw Error("Recording differs from this build");
  return parseInput(decodeInput(bytes));
}
