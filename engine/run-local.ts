import { runCase } from "./case.js";
import { loadArchive, replay } from "./evidence.js";
import { historical } from "./trustlines.js";
import { runExperiment, prove } from "./host-experiment.js";
import { payrollGroups } from "./payroll.js";
import { roles } from "./plan.js";
import { units } from "./review.js";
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
import { parseInput } from "./input.js";
import { parseScenarios, valid } from "./scenarios.js";
import {
  reviewMatrix,
  matrixMarkdown,
  type ModuleRef,
  type Recording,
} from "./matrix.js";

const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
function checkBuild(path: string, adapter: ModuleRef["adapter"]): ModuleRef {
  const file = statSync(path);
  valid(
    file.isFile() && file.size <= 2_000_000,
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
  const file = statSync(source);
  valid(
    file.isFile() && file.size <= 65536,
    "Expected a policy file up to 64 KiB",
  );
  const scenarios = parseInput(
    readFileSync(source, "utf8"),
    "Invalid policy JSON",
  );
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
  if (cmd === "case") {
    valid(!args.length, "This case uses the pinned public fixture");
    runCase();
  } else if (cmd === "prove") {
    valid(args.length <= 1, "Usage: npm run prove -- [preflight.json]");
    if (args.length) {
      const file = statSync(args[0]);
      valid(
        file.isFile() && file.size <= 65536,
        "Use a preflight file up to 64 KiB",
      );
      let snapshot;
      try {
        snapshot = JSON.parse(readFileSync(args[0], "utf8"));
      } catch {
        throw Error("Cannot read preflight JSON");
      }
      prove(snapshot);
    } else {
      const archive = loadArchive("evidence");
      replay(archive);
      prove(historical(archive, "healthy").snapshot);
    }
  } else if (
    cmd === "experiment" ||
    cmd === "benchmark" ||
    (cmd === "payroll" && args.some((a) => a.startsWith("--")))
  ) {
    runExperiment(args, cmd === "benchmark");
  } else if (cmd === "payroll") {
    valid(args.length <= 1, "Usage: npm run payroll -- [instructions.csv]");
    const sample = !args.length;
    const path = args[0] ?? "fixtures/payroll.csv";
    let csv: string;
    try {
      const file = statSync(path);
      valid(file.isFile() && file.size <= 65536, "Too large");
      csv = readFileSync(path, "utf8");
    } catch {
      throw Error("Cannot open CSV. Supply a readable file up to 64 KiB.");
    }
    const groups = payrollGroups(csv);
    const folder = mkdtempSync(".local/payroll-");
    const wasm = ".local/merkle/soroban_merkle_distribution_contract.wasm";
    const report = [
      "# PayoutDiff · payroll review",
      "",
      "Every four consecutive rows form an independent local distribution. A–D follow CSV order. Contact, ID and verification fields are excluded. Amounts remain visible. Each row in the table below is a separate scenario in DEMO.",
      "",
      "| Input rows | Blocked | Newly late claims | Amount |",
      "| --- | --- | --- | ---: |",
    ];
    let status = 0;
    for (const [i, rows] of groups.entries()) {
      const prefix = join(folder, "group-" + (i + 1));
      const policy = prefix + "-policies.json";
      writeFileSync(policy, JSON.stringify(rows, null, 2) + "\n");
      const m = run(wasm, wasm, policy, "retry-first", prefix);
      if (sample)
        assert.deepEqual(
          m.raw.observations,
          referenceExamples().merkle.raw.observations,
        );
      for (const row of m.cases.filter(
        (r) => r.policy.blocked.filter(Boolean).length === 1,
      )) {
        const withheld = roles.filter((_, index) => row.policy.blocked[index]);
        const late = roles.filter((_, index) => row.delta[index] === "new");
        report.push(
          "| " +
            (4 * i + 1) +
            "–" +
            (4 * i + 4) +
            " | " +
            withheld.join() +
            " | " +
            (row.newlyLate === null ? "Unknown" : late.join(", ") || "None") +
            " | " +
            (row.newlyLate === null ? "Unknown" : units(row.newlyLate)) +
            " |",
        );
      }
      if (m.decision === "hold") status = 1;
      else if (m.decision === "recheck" && !status) status = 2;
    }
    report.push(
      "",
      "Review the retry order before release. For independent claims, try the next recipient after a refusal, retain the original liability and resubmit the unpaid claims after repair. See each group file for all 16 combinations and the exact WASM hash.",
    );
    const summary = report.join("\n") + "\n";
    writeFileSync(join(folder, "summary.md"), summary);
    console.log(summary);
    console.log(
      "Open each group-N.json in Build lab. Files saved in " + folder,
    );
    if (sample)
      console.log(
        "Payroll example reproduced. The retry-first policy remains on hold.",
      );
    else process.exitCode = status;
  } else if (cmd === "merkle") {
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
    valid(!args.length, "Use npm run gate to compare custom builds");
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
