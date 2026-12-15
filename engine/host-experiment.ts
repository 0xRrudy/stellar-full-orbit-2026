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
    valid(statSync(path).size <= 65536, "Input too large");
    return readFileSync(path, "utf8");
  } catch {
    throw Error("Expected a readable local file up to 64 KiB");
  }
}
function options(args: string[]): Experiment {
  const { values, positionals } = parseArgs({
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
  const int = (s: string) => {
    valid(/^(0|[1-9][0-9]{0,4})$/.test(s), "Use whole numbers for the policy");
    return Number(s);
  };
  if (values.plan !== undefined) {
    valid(
      Object.keys(values).length === 1 && !positionals.length,
      "Use --plan on its own",
    );
    const data = contents(values.plan);
    let spec;
    try {
      spec = JSON.parse(data);
    } catch {
      throw Error("Invalid plan JSON");
    }
    valid(
      spec &&
        Object.keys(spec).sort().join() === "amounts,attempts,blocked,retries",
      "Invalid plan fields",
    );
    return spec;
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
    const report = measure(options(args), folder);
    process.exitCode = report.after.decision === "pass" ? 0 : 1;
  }
  console.log("Host results saved in " + folder);
}
