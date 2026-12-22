import { readFileSync, statSync } from "node:fs";
import { decodeInput } from "./input.js";

// Keep file paths and raw decoder errors out of CLI and CI diagnostics.
export function readLocalText(path: string) {
  try {
    const file = statSync(path);
    if (file.isFile() && file.size <= 65536) {
      const bytes = readFileSync(path);
      if (bytes.length <= 65536) return decodeInput(bytes);
    }
  } catch {
    // All read failures get the same safe message.
  }
  throw Error("Use a readable local UTF-8 file up to 64 KiB");
}
