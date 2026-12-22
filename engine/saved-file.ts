import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { decodeInput, parseInput } from "./input.js";
import type { Snapshot } from "./saved-horizon.js";

export const horizonChecksum = (bytes: Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex") + "  horizon.json\n";

// Use the same bytes for the checksum, replay and exported dashboard.
export function loadSavedFile(dir: string) {
  const bytes = readFileSync(join(dir, "horizon.json"));
  assert.equal(
    horizonChecksum(bytes),
    readFileSync(join(dir, "HORIZON.sha256"), "utf8"),
    "Horizon checksum mismatch",
  );
  const snapshot: Snapshot = parseInput(decodeInput(bytes));
  return { bytes, snapshot };
}
