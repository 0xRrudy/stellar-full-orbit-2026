// Execute just the shipped JS artifact, with no package install in the consumer.
import {
  copyFileSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import assert from "node:assert/strict";
const home = mkdtempSync(join(tmpdir(), "credit-consumer-"));
const action = join(home, "index.mjs");
const workspace = join(home, "separate project");
const summary = join(home, "summary");
const outputs = join(home, "out");
try {
  mkdirSync(workspace);
  copyFileSync("action/index.mjs", action);
  for (const name of ["policy", "retry", "move", "reference"])
    copyFileSync(
      "fixtures/sdp/" + name + ".json",
      join(workspace, name + ".json"),
    );
  for (const name of ["policy", "base", "change", "fix"])
    copyFileSync(
      "fixtures/equal/" + name + ".json",
      join(workspace, "equal-" + name + ".json"),
    );
  console.log(
    "PayoutDiff JS entry · " +
      statSync(action).size +
      " bytes · Node " +
      process.version +
      " · " +
      process.platform +
      "/" +
      process.arch,
  );
  console.log(
    "Local fresh Node processes, 21 runs each. Includes file I/O, output and process startup. Excludes checkout, job startup and observation generation.",
  );
  for (const [name, status, verdict] of [
    ["retry", 1, "hold"],
    ["move", 0, "pass"],
    ["reference", 2, "recheck"],
    ["equal-change", 1, "hold"],
    ["equal-fix", 0, "pass"],
  ]) {
    const samples = [];
    for (let i = 0; i < 21; i++) {
      writeFileSync(outputs, "");
      writeFileSync(summary, "");
      const start = performance.now();
      const proc = spawnSync(process.execPath, [action], {
        cwd: workspace,
        encoding: "utf8",
        env: {
          INPUT_POLICY: name.startsWith("equal-")
            ? "equal-policy.json"
            : "policy.json",
          INPUT_BASELINE: name.startsWith("equal-") ? "equal-base.json" : "",
          INPUT_TRACE: name + ".json",
          GITHUB_WORKSPACE: workspace,
          GITHUB_STEP_SUMMARY: summary,
          GITHUB_OUTPUT: outputs,
        },
      });
      samples.push(performance.now() - start);
      assert.equal(proc.status, status);
      assert.equal(proc.stdout, readFileSync(summary, "utf8"));
      assert.equal(
        readFileSync(outputs, "utf8").split("\n")[0],
        "decision=" + verdict,
      );
    }
    samples.sort((a, b) => a - b);
    console.log(
      name,
      verdict.toUpperCase(),
      "· exit",
      status,
      "· median",
      samples[10].toFixed(1),
      "ms · range",
      samples[0].toFixed(1),
      "to",
      samples[20].toFixed(1),
      "ms",
    );
  }
} finally {
  rmSync(home, { recursive: true, force: true });
}
