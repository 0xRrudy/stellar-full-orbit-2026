import { diagnose } from "./diagnosis.js";
import { validateDispatch, upstreamLink, type Dispatch } from "./dispatch.js";
import { compare, evaluate, units } from "./review.js";
import { roles } from "./plan.js";
import { parseScenarios, valid, type Observation } from "./scenarios.js";

export type ModuleRef = {
  adapter: "queue" | "grants" | Dispatch;
  sha256: string;
};
export type Recording = {
  format: "payoutdiff.host.v1";
  builds: [ModuleRef, ModuleRef];
  scenarios: unknown;
  observations: [Observation[], Observation[]][];
};

// Keep re-exports limited to the versioned observation schema. An imported
// file can also contain old verdicts, contact information or private notes.
function recordingOnly(input: Recording): Recording {
  const build = ({ adapter, sha256 }: ModuleRef) => ({ adapter, sha256 });
  const trace = (steps: Observation[]): Observation[] =>
    steps.map(({ phase, balances, paid, reserve, transfers, claim }) => ({
      phase,
      balances,
      paid,
      reserve,
      transfers: transfers.map(({ index, amount }) => ({ index, amount })),
      ...(claim
        ? {
            claim: {
              authorized: claim.authorized,
              index: claim.index,
              root: claim.root,
              status: claim.status,
            },
          }
        : {}),
    }));
  // parseScenarios already rejects unrecognized fields on every scenario.
  return {
    format: input.format,
    scenarios: input.scenarios,
    builds: [build(input.builds[0]), build(input.builds[1])],
    observations: input.observations.map(([a, b]) => [trace(a), trace(b)]),
  };
}

export function reviewMatrix(input: unknown) {
  const raw = input as Recording;
  valid(
    raw?.format === "payoutdiff.host.v1" &&
      Array.isArray(raw.builds) &&
      raw.builds.length === 2,
    "Expected a local PayoutDiff recording",
  );
  for (const build of raw.builds) {
    valid(
      build &&
        ["queue", "grants", "rotate", "retry-first"].includes(build.adapter) &&
        typeof build.sha256 === "string" &&
        /^[a-f0-9]{64}$/.test(build.sha256),
      "Invalid module reference",
    );
  }
  const [left, right] = raw.builds;
  const dispatch = left.adapter === "rotate" && right.adapter === "retry-first";
  valid(
    dispatch
      ? left.sha256 === right.sha256
      : left.adapter === "queue" && ["grants", "queue"].includes(right.adapter),
    "Incompatible module pair",
  );
  const scenarios = parseScenarios(raw.scenarios);
  valid(
    Array.isArray(raw.observations) &&
      raw.observations.length === scenarios.length,
    "Missing scenario observations",
  );
  const cases = scenarios.map(({ name, policy }, i) => {
    if (raw.builds.some((b) => b.adapter === "grants"))
      valid(
        !policy.atomic && policy.batch === 4,
        "Grants require an independent full scan",
      );
    const pair = raw.observations[i];
    valid(
      Array.isArray(pair) && pair.length === 2,
      "Both observations required",
    );
    const a = evaluate(policy, pair[0]),
      b = evaluate(policy, pair[1]);
    if (dispatch) {
      const root = validateDispatch(pair[0], policy, "rotate");
      valid(
        root === validateDispatch(pair[1], policy, "retry-first"),
        "Paired Merkle roots differ",
      );
    } else
      valid(
        pair.every((steps) => steps.every((s) => s.claim === undefined)),
        "Unexpected claim annotations",
      );
    const diff = compare(a, b);
    return { name, policy, base: a, candidate: b, steps: pair, ...diff };
  });
  const holds = cases.filter((c) => c.decision === "hold").length;
  const gaps = cases.filter((c) => c.decision === "recheck").length;
  const regressions = cases.filter((c) => c.delta.includes("new")).length;
  const decision = holds ? "hold" : gaps ? "recheck" : "pass";
  const recording = recordingOnly(raw);
  return {
    raw: recording,
    cases: cases.map((row, i) => ({
      ...row,
      steps: recording.observations[i],
    })),
    decision,
    holds,
    gaps,
    regressions,
    dispatch,
  };
}
export type Matrix = ReturnType<typeof reviewMatrix>;
export type Row = Matrix["cases"][number];

// Reassess the same observations in reverse when returning to a prior queue build.
export function reverseQueue({ raw }: Matrix) {
  valid(
    raw.builds.every((b) => b.adapter === "queue"),
    "Two queue builds required",
  );
  return reviewMatrix({
    ...raw,
    builds: [...raw.builds].reverse(),
    observations: raw.observations.map(([base, candidate]) => [
      candidate,
      base,
    ]),
  });
}

export function matrixMarkdown(matrix: Matrix) {
  const [a, b] = matrix.raw.builds;
  const header = [
    "## PayoutDiff · " + matrix.decision.toUpperCase(),
    "",
    "Local Soroban host · " +
      matrix.cases.length +
      " paired scenarios · " +
      matrix.regressions +
      " with newly late claims",
    "",
    "Baseline (" + a.adapter + ") `" + a.sha256 + "`",
    "",
    "Candidate (" + b.adapter + ") `" + b.sha256 + "`",
    "",
    ...(matrix.dispatch
      ? [
          "The same Merkle distribution WASM was used twice. Only the local dispatch order changed. Refused attempts count toward this deadline.",
          "",
          "[Reference contract](" +
            upstreamLink +
            ") · Local scheduling experiment",
          "",
        ]
      : []),
    "| Scenario | " +
      (matrix.dispatch ? "Attempts" : "Calls") +
      " | Blocked | Base paid | Candidate paid | Newly late | Verdict |",
    "| --- | ---: | --- | ---: | ---: | --- | --- |",
  ];
  const details: string[] = [];
  for (const row of matrix.cases) {
    const blocked =
      roles.filter((_, i) => row.policy.blocked[i]).join(", ") || "None";
    const due = row.policy.deadline - 1;
    const fresh = roles.filter((_, i) => row.delta[i] === "new").join(", ");
    const amount =
      row.newlyLate === null
        ? "Unconfirmed"
        : units(row.newlyLate) + (fresh ? " (" + fresh + ")" : "");
    header.push(
      "| " +
        [
          row.name,
          row.policy.deadline,
          blocked,
          units(row.base.curve[due]),
          units(row.candidate.curve[due]),
          amount,
          row.decision.toUpperCase(),
        ].join(" | ") +
        " |",
    );
    if (row.decision !== "pass" || row.base.issues.length) {
      const reason = diagnose(row.base, row.candidate);
      details.push(
        "- **" +
          row.name +
          "** · " +
          [
            ...row.base.issues.map((x) => "base " + x),
            ...row.candidate.issues.map((x) => "candidate " + x),
            ...row.base.gaps,
            ...row.candidate.gaps,
            ...roles
              .map((role, i) => role + " " + row.delta[i])
              .filter((_, i) =>
                ["improved", "existing"].includes(row.delta[i]),
              ),
          ].join(" · ") +
          " — " +
          reason.title +
          ". " +
          reason.detail +
          " " +
          reason.action,
      );
    }
  }
  return [
    ...header,
    "",
    ...details,
    "",
    "Amounts are DEMO per scenario. Rows are independent experiments. No network transactions were sent.",
    "",
  ].join("\n");
}

// Only switch between independently recorded observations. No interpolation.
export function byEligibility(matrix: Matrix) {
  if (matrix.cases.length !== 16) return null;
  const first = matrix.cases[0].policy;
  const lookup = new Map<number, number>();
  for (const [i, { policy: p }] of matrix.cases.entries()) {
    if (
      p.atomic !== first.atomic ||
      p.batch !== first.batch ||
      p.deadline !== first.deadline ||
      p.amounts.join() !== first.amounts.join()
    )
      return null;
    const mask = p.blocked.reduce(
      (bits, blocked, bit) => (blocked ? bits | (1 << bit) : bits),
      0,
    );
    if (lookup.has(mask)) return null;
    lookup.set(mask, i);
  }
  return Array.from({ length: 16 }, (_, mask) => lookup.get(mask)!);
}
