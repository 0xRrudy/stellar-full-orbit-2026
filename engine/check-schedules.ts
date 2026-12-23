import assert from "node:assert/strict";
import {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { comparisonSummary } from "./credit-diff.js";
import type { CreditPolicy, Credits } from "./credits.js";
import { prepare } from "./experiment.js";
import { orders, reviewSchedules, schedulesCsv } from "./schedules.js";

type RecordHost = (
  input: ReturnType<typeof prepare> & { dispatch: number[] },
) => { root: string; trace: Credits };

export function checkSchedules(host?: { record: RecordHost; sha256: string }) {
  const load = (name: string) =>
    JSON.parse(
      readFileSync(join("fixtures/schedules", name + ".json"), "utf8"),
    );
  const policy: CreditPolicy = load("policy");
  const archived: Credits[] = load("traces");
  const reference = load("reference");
  assert.equal(
    reference.sha256,
    JSON.parse(readFileSync("fixtures/equal/reference.json", "utf8")).sha256,
  );
  assert.match(reference.root, /^[0-9a-f]{64}$/);
  const input = prepare({
    amounts: policy.amounts,
    blocked: policy.blocked,
    attempts: policy.attempts,
    retries: 0,
  });
  const traces = host
    ? orders.map((dispatch, i) => {
        const { root, trace } = host.record({ ...input, dispatch });
        assert.equal(root, reference.root, "Recipient mapping changed");
        assert.deepEqual(
          trace,
          archived[i],
          "Host credits differ in run " + (i + 1),
        );
        return trace;
      })
    : archived;
  const report = reviewSchedules(policy, traces);
  const { samples, groups, sharing, pairs, base, change, fix } = report;
  assert.deepEqual(
    [samples.length, groups.size, sharing, pairs, groups.get("220")],
    [70, 17, 66, 160, 8],
  );
  mkdirSync(".local", { recursive: true });
  const folder = mkdtempSync(".local/schedules-");
  function save(name: string, value: unknown) {
    writeFileSync(
      join(folder, name + ".json"),
      JSON.stringify(value, null, 2) + "\n",
    );
  }
  save("policy", policy);
  save("reference", {
    root: reference.root,
    sha256: host?.sha256 ?? reference.sha256,
  });
  save("traces", traces);
  save("base", base.trace);
  for (const [name, run] of [
    ["change", change],
    ["fix", fix],
  ] as const) {
    save(name, run.trace);
    writeFileSync(
      join(folder, name + ".md"),
      comparisonSummary(policy, base.trace, run.trace),
    );
  }
  writeFileSync(join(folder, "schedules.csv"), schedulesCsv(report));
  const summary = [
    "## PayoutDiff · " +
      (host ? "71 fresh local Soroban runs" : "71 recorded local Soroban runs"),
    "",
    samples.length +
      " sets of four recipients, " +
      groups.size +
      " totals. " +
      sharing +
      " sets share their total with another set.",
    "",
    "At attempt 6 the schedules diverge. Both pay " +
      base.total +
      " DEMO by attempt 9.",
    "Rows " +
      base.onTime.join(", ") +
      " lose their slots to rows " +
      change.onTime.join(", ") +
      ". Both runs are HOLD.",
    "",
    "Repair · PASS · " +
      fix.total +
      " DEMO paid to all eight eligible recipients. Row 1 keeps its 10 DEMO reserve. No extra credit on retry.",
    "",
    "Synthetic claims. Setup and issuer authorization are mocked. No network transactions.",
    "",
  ].join("\n");
  console.log(summary + "\nReports saved in " + folder);
  if (host && process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
  if (host && reference.sha256 !== host.sha256)
    console.log(
      "Different WASM build. All recorded credits and roots matched.",
    );
}
