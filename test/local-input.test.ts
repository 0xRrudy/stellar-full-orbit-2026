import assert from "node:assert/strict";
import { test, mock } from "node:test";
import fs from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { syncBuiltinESMExports } from "node:module";
import { execFileSync } from "node:child_process";
import { readLocalText } from "../engine/local-input.js";

test("local files reject oversized bytes, invalid UTF-8 and nonregular input without printing paths", () => {
  const dir = fs.mkdtempSync(join(tmpdir(), "input-check-"));
  const file = join(dir, "private-test");
  const rejects = (path: string, limit = 8) =>
    assert.throws(
      () => readLocalText(path, limit),
      (error: Error) =>
        !error.message.includes(dir) && !error.message.includes("private-test"),
    );
  try {
    fs.writeFileSync(file, "hello");
    assert.equal(readLocalText(file, 5), "hello");
    rejects(file, 4);
    rejects(dir);
    rejects(join(dir, "missing"));
    fs.writeFileSync(file, new Uint8Array([0xff]));
    rejects(file);
    for (const limit of [0, -1, Infinity, NaN, 1.2, 524289])
      rejects(file, limit);
    if (process.platform !== "win32") {
      fs.symlinkSync(file, join(dir, "link"));
      rejects(join(dir, "link"));
      const pipe = join(dir, "pipe");
      execFileSync("mkfifo", [pipe]);
      rejects(pipe);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("the opened file is read fully across short reads and closed after success or failure", () => {
  const dir = fs.mkdtempSync(join(tmpdir(), "input-check-"));
  const file = join(dir, "sample");
  const open = fs.openSync;
  const read = fs.readSync;
  let descriptor = -1;
  try {
    fs.writeFileSync(file, "example");
    mock.method(fs, "openSync", (...args: Parameters<typeof open>) => {
      descriptor = open(...args);
      return descriptor;
    });
    mock.method(
      fs,
      "readSync",
      (
        fd: number,
        bytes: Uint8Array,
        offset: number,
        length: number,
        position: number | null,
      ) => read(fd, bytes, offset, Math.min(length, 2), position),
    );
    syncBuiltinESMExports();
    assert.equal(readLocalText(file, 8), "example");
    assert.throws(() => fs.fstatSync(descriptor), { code: "EBADF" });
    fs.writeFileSync(file, new Uint8Array([0xff]));
    assert.throws(() => readLocalText(file, 8));
    assert.throws(() => fs.fstatSync(descriptor), { code: "EBADF" });
  } finally {
    mock.restoreAll();
    syncBuiltinESMExports();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("a file growing during the read cannot escape the byte limit", () => {
  const dir = fs.mkdtempSync(join(tmpdir(), "input-check-"));
  const file = join(dir, "sample");
  const read = fs.readSync;
  let calls = 0;
  try {
    fs.writeFileSync(file, "four");
    mock.method(
      fs,
      "readSync",
      (
        fd: number,
        bytes: Uint8Array,
        offset: number,
        length: number,
        position: number | null,
      ) => {
        if (!calls++) fs.appendFileSync(file, " more text");
        assert.ok(bytes.byteLength <= 9);
        return read(fd, bytes, offset, length, position);
      },
    );
    syncBuiltinESMExports();
    assert.throws(() => readLocalText(file, 8), /readable local UTF-8/);
    assert.equal(calls, 1);
  } finally {
    mock.restoreAll();
    syncBuiltinESMExports();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
