import { challenge, type Snapshot } from "./preflight.js";
import { units } from "./review.js";
import { parseInput, uniqueOptions } from "./input.js";
import { parseArgs } from "node:util";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import {
  appendFileSync,
  mkdtempSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import {
  prepare,
  hostMarkdown,
  checkHost,
  sample,
  type Experiment,
  type HostComparison,
} from "./experiment.js";
import { readAmounts } from "./payroll.js";
import { valid } from "./scenarios.js";

const wasm = ".local/merkle/soroban_merkle_distribution_contract.wasm";
const digest = () =>
  createHash("sha256").update(readFileSync(wasm)).digest("hex");
function contents(path: string) {
  try {
    const file = statSync(path);
    valid(file.isFile() && file.size <= 65536, "Input too large");
    return readFileSync(path, "utf8");
  } catch {
    throw Error("Expected a readable local file up to 64 KiB");
  }
}
export function experimentOptions(args: string[]): Experiment {
  const { values, positionals, tokens } = parseArgs({
    tokens: true,
    args,
    allowPositionals: true,
    strict: true,
    options: {
      retries: { type: "string" },
      blocked: { type: "string" },
      attempts: { type: "string" },
      size: { type: "string" },
      plan: { type: "string" },
    },
  });
  uniqueOptions(tokens);
  const int = (s: string) => {
    valid(/^(0|[1-9][0-9]{0,4})$/.test(s), "Use whole numbers for the policy");
    return Number(s);
  };
  if (values.plan !== undefined) {
    valid(
      Object.keys(values).length === 1 && !positionals.length,
      "Use --plan on its own",
    );
    return parseInput(contents(values.plan), "Invalid plan JSON");
  }
  valid(
    positionals.length <= 1 &&
      !(positionals.length && values.size !== undefined),
    "Supply one CSV or a sample size",
  );
  const amounts = positionals.length
    ? readAmounts(contents(positionals[0]))
    : sample(int(values.size ?? "4")).amounts;
  return {
    amounts,
    blocked:
      values.blocked === "none"
        ? []
        : (values.blocked ?? "1").split(",").map(int),
    attempts: int(values.attempts ?? String(amounts.length)),
    retries:
      values.retries === "always" ? "always" : int(values.retries ?? "0"),
  };
}
function measure(spec: Experiment, folder: string) {
  const input = prepare(spec);
  const sha256 = digest();
  const proc = spawnSync(
    "cargo",
    [
      "run",
      "--quiet",
      "--locked",
      "--example",
      "runner",
      "--",
      "--scale",
      wasm,
    ],
    {
      input: JSON.stringify(input),
      encoding: "utf8",
      timeout: 600000,
      maxBuffer: 2000000,
    },
  );
  if (proc.error) throw proc.error;
  if (proc.status !== 0)
    throw Error("Incomplete Soroban run · " + proc.stderr.slice(0, 500));
  valid(digest() === sha256, "WASM changed during execution");
  const record: HostComparison = {
    format: "payoutdiff.experiment.v1",
    sha256,
    spec,
    readings: JSON.parse(proc.stdout),
  };
  const result = checkHost(record);
  const summary = hostMarkdown(record);
  const prefix = join(folder, "run-" + input.amounts.length);
  writeFileSync(prefix + ".json", JSON.stringify(record) + "\n");
  writeFileSync(prefix + ".md", summary);
  console.log(summary);
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary + "\n");
  return result;
}
export function runExperiment(args: string[], benchmark: boolean) {
  const folder = mkdtempSync(".local/experiment-");
  if (benchmark) {
    valid(args.length === 0, "Benchmark sizes are fixed");
    for (const n of [10, 100, 1000]) {
      const report = measure(sample(n), folder);
      valid(
        report.before.late.length === n - 1 && !report.after.late.length,
        "Unexpected benchmark outcome",
      );
    }
  } else {
    const report = measure(experimentOptions(args), folder);
    process.exitCode =
      report.after.decision === "pass"
        ? 0
        : report.after.decision === "hold"
          ? 1
          : 2;
  }
  console.log("Host results saved in " + folder);
}

export function prove(snapshot: Snapshot) {
  const { plan, trial, affected, count, late } = challenge(snapshot);
  const folder = mkdtempSync(".local/challenge-");
  const description = [
    "## PayoutDiff · retry check",
    "",
    "Source · Testnet " + snapshot.code + " · ledger " + snapshot.ledger,
    "One extra refusal at a time · " +
      affected +
      " of " +
      count +
      " trials leave other recipients late under continuous retry.",
    trial === null
      ? "Replaying the supplied eligibility pattern."
      : "Largest eligible delay · add a refusal at row " + trial + ".",
    "The replay uses fictional DEMO and fresh recipients. It preserves row amounts and the " +
      plan.attempts +
      "-attempt deadline.",
    "",
  ].join("\n");
  console.log(description);
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, description + "\n");
  writeFileSync(join(folder, "plan.json"), JSON.stringify(plan) + "\n");
  writeFileSync(join(folder, "selection.md"), description);
  const measured = measure(plan, folder);
  valid(
    measured.before.lateAmount === late && measured.after.decision === "pass",
    "Proposed policy failed to reproduce the comparison",
  );
  console.log(
    "Local host · eligible amount late " +
      units(late) +
      " → 0 DEMO · paid once after recovery",
  );
  console.log("Files saved in " + folder);
}
