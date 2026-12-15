import assert from "node:assert/strict";
import { referenceExamples, verifyLocalRun } from "./reference.js";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  readFileSync,
  appendFileSync,
  writeFileSync,
  mkdirSync,
  mkdtempSync,
  statSync,
} from "node:fs";
import { join } from "node:path";
import { parseScenarios, valid } from "./scenarios.js";
import {
  reviewMatrix,
  matrixMarkdown,
  type ModuleRef,
  type Recording,
} from "./matrix.js";

const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
function checkBuild(path: string, adapter: ModuleRef["adapter"]): ModuleRef {
  valid(
    statSync(path).size <= 2_000_000,
    "WASM exceeds the local runner limit",
  );
  const bytes = readFileSync(path);
  valid(
    bytes.subarray(0, 8).toString("hex") === "0061736d01000000",
    "WASM required",
  );
  return { sha256: sha(bytes), adapter };
}
function run(
  base: string,
  candidate: string,
  source: string,
  adapter: ModuleRef["adapter"],
  prefix: string,
) {
  valid(statSync(source).size <= 65536, "Policy too large");
  const scenarios = JSON.parse(readFileSync(source, "utf8"));
  const specs = parseScenarios(scenarios);
  const dispatch = adapter === "retry-first";
  if (dispatch)
    valid(
      specs.every(
        (s) =>
          !s.policy.atomic && s.policy.batch === 1 && s.policy.deadline === 4,
      ),
      "Merkle distribution requires independent claims, batch 1 and deadline 4",
    );
  if (adapter === "grants")
    valid(
      specs.every((s) => !s.policy.atomic && s.policy.batch === 4),
      "Grants require an independent full scan",
    );
  const builds: [ModuleRef, ModuleRef] = [
    checkBuild(base, dispatch ? "rotate" : "queue"),
    checkBuild(candidate, adapter),
  ];
  const proc = spawnSync(
    "cargo",
    [
      "run",
      "--locked",
      "--quiet",
      "--example",
      "runner",
      "--",
      base,
      builds[0].adapter,
      candidate,
      adapter,
    ],
    {
      input: JSON.stringify(specs.map((s) => s.policy)),
      encoding: "utf8",
      timeout: 600000,
      maxBuffer: 2_000_000,
    },
  );
  if (proc.error) throw proc.error;
  if (proc.status !== 0)
    throw Error("Host execution incomplete. " + proc.stderr.slice(0, 500));
  valid(
    sha(readFileSync(base)) === builds[0].sha256 &&
      sha(readFileSync(candidate)) === builds[1].sha256,
    "Build changed during execution",
  );
  const raw: Recording = {
    format: "payoutdiff.host.v1",
    builds,
    scenarios,
    observations: JSON.parse(proc.stdout),
  };
  const result = reviewMatrix(raw);
  const output = matrixMarkdown(result);
  writeFileSync(prefix + ".json", JSON.stringify(raw, null, 2) + "\n");
  writeFileSync(prefix + ".md", output);
  console.log(output);
  return result;
}

try {
  const [cmd, ...args] = process.argv.slice(2);
  mkdirSync(".local", { recursive: true });
  if (cmd === "merkle") {
    valid(args.length <= 1, "Usage: npm run merkle -- [policies.json]");
    const path = join(mkdtempSync(".local/dispatch-"), "merkle");
    const wasm = ".local/merkle/soroban_merkle_distribution_contract.wasm";
    const review = run(
      wasm,
      wasm,
      args[0] ?? "fixtures/merkle.json",
      "retry-first",
      path,
    );
    console.log("Recording saved in " + path + ".json");
    if (args.length) {
      process.exitCode =
        review.decision === "pass" ? 0 : review.decision === "hold" ? 1 : 2;
    } else {
      const expected = referenceExamples().merkle.raw;
      assert.deepEqual(review.raw.scenarios, expected.scenarios);
      assert.deepEqual(
        review.raw.observations,
        expected.observations,
        "Merkle example differs from the archived observations",
      );
      if (review.raw.builds[0].sha256 !== expected.builds[0].sha256)
        console.log(
          "The WASM hash changed. All observed attempts still match.",
        );
      console.log(
        "Dispatcher example reproduced. The retry-first policy remains on hold.",
      );
    }
  } else if (cmd === "demo") {
    const baseline = ".local/skip/review_queue.wasm";
    const dir = mkdtempSync(".local/lab-");
    const first = run(
      baseline,
      ".local/fifo/review_queue.wasm",
      "fixtures/policies.json",
      "queue",
      join(dir, "queue"),
    );
    const second = run(
      baseline,
      ".local/grants/grant_round.wasm",
      "fixtures/grants.json",
      "grants",
      join(dir, "grants"),
    );
    const coverage = run(
      baseline,
      ".local/fifo/review_queue.wasm",
      "fixtures/eligibility.json",
      "queue",
      join(dir, "eligibility"),
    );
    verifyLocalRun(first, second, coverage);
    console.log("All 28 pairs matched the stored local observations.");
    console.log(
      "Local examples passed. FIFO remains on hold. Open a JSON file in the report’s Build lab.",
    );
    console.log("Recordings saved in " + dir);
  } else {
    valid(
      cmd === "gate" && args.length >= 2 && args.length <= 4,
      "Usage: npm run gate -- BASE.wasm CANDIDATE.wasm [policies.json] [queue|grants]",
    );
    const [
      base,
      candidate,
      source = "fixtures/policies.json",
      adapter = "queue",
    ] = args;
    valid(adapter === "queue" || adapter === "grants", "Unknown adapter");
    const path = join(mkdtempSync(".local/review-"), "result");
    const check = run(base, candidate, source, adapter, path);
    if (process.env.GITHUB_STEP_SUMMARY)
      appendFileSync(process.env.GITHUB_STEP_SUMMARY, matrixMarkdown(check));
    console.log("Recording saved in " + path + ".json");
    process.exitCode =
      check.decision === "pass" ? 0 : check.decision === "hold" ? 1 : 2;
  }
} catch (error) {
  console.error(
    "RECHECK ·",
    error instanceof Error ? error.message : String(error),
  );
  process.exitCode = 2;
}
