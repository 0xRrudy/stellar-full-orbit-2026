import { closeSync, constants, fstatSync, openSync, readSync } from "node:fs";
import { decodeInput } from "./input.js";

// Keep file paths and raw decoder errors out of CLI and CI diagnostics.
export function readLocalText(path: string, limit = 65536) {
  let descriptor: number | undefined;
  try {
    // Validate and read the opened file. A file can grow or be replaced after
    // a path-based stat. Nonblocking open also lets us reject pipes immediately.
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 524288)
      throw Error();
    descriptor = openSync(
      path,
      constants.O_RDONLY |
        (constants.O_NONBLOCK ?? 0) |
        (constants.O_NOFOLLOW ?? 0),
    );
    const file = fstatSync(descriptor);
    if (!file.isFile() || file.size > limit) throw Error();
    const bytes = new Uint8Array(limit + 1);
    let length = 0;
    while (length < bytes.length) {
      const read = readSync(
        descriptor,
        bytes,
        length,
        bytes.length - length,
        null,
      );
      if (!read) break;
      length += read;
    }
    if (length <= limit) return decodeInput(bytes.subarray(0, length));
  } catch {
    // All read failures get the same safe message.
  } finally {
    if (descriptor !== undefined) closeSync(descriptor);
  }
  throw Error("Use a readable local UTF-8 file up to " + limit / 1024 + " KiB");
}
