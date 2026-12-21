import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  realpathSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

// Check the paths passed to the actual shell wrapper even in a Node-only
// checkout. Stand-ins record the environment and never compile a module.
test(
  "source comparisons isolate both Cargo directories even when the caller shares them",
  { skip: process.platform === "win32" },
  () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "payoutdiff build ")));
    try {
      const dirs = ["base", "new build"].map((d) => join(root, d));
      for (const dir of dirs) {
        mkdirSync(dir);
        writeFileSync(join(dir, "Cargo.toml"), "");
      }
      const record = join(root, "calls");
      for (const tool of ["stellar", "npm"]) {
        writeFileSync(
          join(root, tool),
          `#!/usr/bin/env bash
set -eu
echo "$PWD|$CARGO_TARGET_DIR|$CARGO_BUILD_BUILD_DIR" >> "$RECORD"
`,
          { mode: 0o700 },
        );
      }
      const shared = join(root, "shared");
      execFileSync("bash", [resolve("scripts/review-pr.sh"), dirs[1]], {
        cwd: dirs[0],
        env: {
          ...process.env,
          PATH: root + ":" + process.env.PATH,
          RECORD: record,
          CARGO_TARGET_DIR: shared,
          CARGO_BUILD_BUILD_DIR: shared,
        },
      });
      const calls = readFileSync(record, "utf8").trim().split("\n");
      assert.deepEqual(
        calls,
        [...dirs, dirs[0]].map((dir) =>
          [dir, join(dir, "target"), join(dir, "target")].join("|"),
        ),
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  },
);
