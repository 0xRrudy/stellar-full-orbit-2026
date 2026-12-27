import { readLocalText } from "./local-input.js";
import {
  compareExports,
  exportLimit,
  readRoster,
  readSnapshot,
  statusSummary,
} from "./exports.js";

const args = process.argv.slice(2);
const demo = !args.length;
try {
  if (!demo && args.length !== 3)
    throw Error(
      "Supply instructions.csv baseline.csv candidate.csv in that order.",
    );
  const files = demo
    ? ["instructions", "base", "change", "repair"].map(
        (n) => "fixtures/exports/" + n + ".csv",
      )
    : args;
  const [instructions, base, change, repair] = files.map((x, i) =>
    readLocalText(x, i === 0 ? 65536 : exportLimit),
  );
  const roster = readRoster(instructions);
  const report = compareExports(
    roster,
    readSnapshot(base),
    readSnapshot(change),
  );
  if (demo) {
    const fixed = compareExports(
      roster,
      readSnapshot(change),
      readSnapshot(repair),
    );
    if (
      report.before !== "600" ||
      report.pending !== "100" ||
      report.failed !== "300" ||
      report.newlyOpen !== "400" ||
      fixed.count ||
      fixed.after !== "600"
    )
      throw Error("Unexpected sample result.");
    console.log(
      "Synthetic SDP test snapshots · the example succeeds when it catches the gap.",
    );
    console.log(statusSummary(report));
    console.log(statusSummary(fixed));
  } else {
    console.log(statusSummary(report));
    process.exitCode = report.count ? 1 : 0;
  }
} catch (e) {
  console.error(
    "RECHECK · " +
      (e instanceof Error
        ? e.message
        : "Cannot compare the supplied test files."),
  );
  process.exitCode = 2;
}
