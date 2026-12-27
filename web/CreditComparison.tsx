import { Activity, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  CircleCheck,
  CirclePause,
  Download,
  FileJson,
  GitCompareArrows,
  RotateCcw,
  Terminal,
} from "lucide-react";
import {
  compareCredits,
  comparisonCsv,
  comparisonSummary,
  rowList,
  totalPaid,
  type CreditDiff,
} from "../engine/credit-diff";
import { type Credits, type CreditPolicy } from "../engine/credits";
import { amountToUnits } from "../engine/scenarios";
import { units } from "../engine/review";
import { CopyValue, downloadText, save, short } from "./common";
import terms from "../fixtures/equal/policy.json";
import prior from "../fixtures/equal/base.json";
import change from "../fixtures/equal/change.json";
import fix from "../fixtures/equal/fix.json";
import ref from "../fixtures/equal/reference.json";
import script from "../action/index.mjs?raw";
import { useCreditFields } from "./CreditFields";
import "./comparison.css";

const repo = "https://github.com/0xRrudy/stellar-full-orbit-2026";
const base = prior as Credits,
  policy = terms as CreditPolicy;
const sample = (fixed: boolean) => ({
  policy,
  base,
  candidate: (fixed ? fix : change) as Credits,
});
type Pair = ReturnType<typeof sample>;
const command =
  "node index.mjs policy.json candidate.json --baseline base.json";
const defaults = () =>
  [terms, prior, change].map((d) => JSON.stringify(d, null, 2));
const resultId = "local-comparison-result";

function Inputs({ set }: { set: (next: Pair | null) => void }) {
  const { inputs, reset, read, disabled } = useCreditFields(
    defaults,
    () => set(null),
    resultId,
  );
  function review() {
    const data = read();
    if (data)
      set({
        policy: data.policy,
        base: data.traces[0],
        candidate: data.traces[1],
      });
  }
  return (
    <section className="card diffinput">
      <h2>Compare your own test runs</h2>
      <p>
        Open JSON files or paste synthetic data for one asset. Keep the same
        recipients in the same row order and supply every attempt, including
        refusals. The review stays in this tab. Limit each file to 512 KiB.
      </p>
      {inputs}
      <div className="caselinks">
        <button className="primary" onClick={review} disabled={disabled}>
          Compare locally <ArrowRight />
        </button>
        <button className="out" onClick={() => reset(defaults())}>
          Reset example
        </button>
        <button className="out" onClick={() => reset(["", "", ""])}>
          Clear inputs
        </button>
      </div>
    </section>
  );
}

function Breakdown({ data, diff }: { data: Pair; diff: CreditDiff }) {
  const { policy, base, candidate } = data;
  const { before, after, firstChange } = diff;
  const [page, show] = useState(0);
  const [filter, select] = useState("All rows");
  const groups = new Map([
    ["All rows", policy.amounts.map((_, i) => i + 1)],
    ["Newly late", diff.newlyLate],
    ["Still late", diff.stillLate],
    ["No longer late", diff.noLongerLate],
    ["Blocked", policy.blocked],
  ]);
  const rows = groups.get(filter)!;
  const start = page * 10;
  const blocked = new Set(policy.blocked);
  const transfers = policy.amounts.map(() => 0);
  for (const { row, credit } of candidate.window)
    if (credit !== "0") transfers[row - 1]++;

  const old = new Set(before.late),
    current = new Set(after.late);
  const step = firstChange === null ? null : firstChange - 1;
  const baseTotal = totalPaid(before.paid);
  const candidateTotal = totalPaid(after.paid);
  const wide =
    [baseTotal, candidateTotal, ...policy.amounts].some((v) => v.length > 6) ||
    [before, after].some((run) => run.paid.some((v) => units(v).length > 6));
  const slots = Array.from(
    { length: Math.min(3, policy.attempts) },
    (_, i) => i + Math.max(0, Math.min(policy.attempts - 3, (step ?? 0) - 1)),
  );
  return (
    <section className={"card diffgrid" + (wide ? " long-amounts" : "")}>
      <div className="diffhead">
        <h2>Payment attempts</h2>
        <span>
          {step === null
            ? "Cutoff attempts match"
            : "First change · #" + firstChange}
        </span>
      </div>
      <div
        className="diffslots"
        style={{
          gridTemplateColumns: wide
            ? "minmax(0, 1fr)"
            : "1.1fr repeat(" + slots.length + ", minmax(0, 1fr))",
        }}
      >
        {!wide && (
          <>
            <span>Run</span>
            {slots.map((i) => (
              <span key={i}>#{i + 1}</span>
            ))}
          </>
        )}
        {[base, candidate].map((t, r) => (
          <div key={r} className="difftrack">
            <b>{r ? "Candidate" : "Baseline"}</b>
            {slots.map((i) => {
              const { row, credit } = t.window[i];
              return (
                <div className={i === step ? "diverged" : ""} key={i}>
                  <b>
                    {wide && "#" + (i + 1) + " · "}Row {row}
                  </b>
                  <span className={credit === "0" ? "" : "green"}>
                    {credit === "0" ? "No credit" : "+" + units(credit)}
                  </span>
                </div>
              );
            })}
          </div>
        ))}
      </div>
      <div className="diffhead">
        <h2>Credits at cutoff</h2>
        <span>
          {policy.attempts} attempts · {after.eligible} eligible
        </span>
      </div>
      {policy.amounts.length > 10 && (
        <label className="diffrowsfilter">
          Show claims
          <select
            value={filter}
            onChange={(event) => {
              select(event.target.value);
              show(0);
            }}
          >
            {[...groups].map(([name, list]) => (
              <option key={name} value={name} disabled={!list.length}>
                {name} ({list.length})
              </option>
            ))}
          </select>
        </label>
      )}
      <table className="diffrows">
        <thead className={wide ? "sr-only" : undefined}>
          <tr>
            <th scope="col">Claim</th>
            <th scope="col">Baseline</th>
            <th scope="col">Candidate</th>
            <th scope="col">Impact</th>
          </tr>
        </thead>
        <tbody>
          {rows.slice(start, start + 10).map((row) => {
            const j = row - 1,
              due = policy.amounts[j];
            const a = old.has(row),
              b = current.has(row);
            const paid = after.paid[j];
            const excess = BigInt(paid) > BigInt(amountToUnits(due));
            const repeated = transfers[j] > 1;
            const impact = blocked.has(row)
              ? paid === "0"
                ? "Blocked"
                : "Blocked credit"
              : excess
                ? "Overpaid"
                : repeated
                  ? "Multiple credits"
                  : b
                    ? a
                      ? "Still late"
                      : "Newly late"
                    : a
                      ? "No longer late"
                      : "On time";
            return (
              <tr key={row}>
                <th scope="row">
                  Row {row}
                  <small>Due {due}</small>
                </th>
                <td data-label="Baseline">{units(before.paid[j])}</td>
                <td data-label="Candidate">{units(paid)}</td>
                <td data-label="Impact">
                  <span
                    className={
                      b ||
                      excess ||
                      repeated ||
                      (blocked.has(row) && paid !== "0")
                        ? "bad"
                        : blocked.has(row)
                          ? "neutral"
                          : "good"
                    }
                  >
                    {impact}
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">
              Paid{policy.amounts.length > 10 && <small>All rows</small>}
            </th>
            <td data-label="Baseline">{baseTotal}</td>
            <td data-label="Candidate">{candidateTotal}</td>
            <td data-label="Total">
              {baseTotal === candidateTotal ? "Same total" : "Total changed"}
            </td>
          </tr>
        </tfoot>
      </table>
      {rows.length > 10 && (
        <div className="diffpages">
          <button disabled={page === 0} onClick={() => show(page - 1)}>
            <ArrowLeft />
            Previous
          </button>
          <span aria-live="polite">
            {start + 1}–{Math.min(start + 10, rows.length)} of {rows.length}
          </span>
          <button
            disabled={start + 10 >= rows.length}
            onClick={() => show(page + 1)}
          >
            Next
            <ArrowRight />
          </button>
        </div>
      )}
    </section>
  );
}
export function Result({
  data,
  mode,
  switchTo,
  schedule,
}: {
  data: Pair;
  mode: number;
  switchTo: (i: number) => void;
  schedule?: typeof ref;
}) {
  const { policy, base, candidate } = data;
  const diff = compareCredits(policy, base, candidate);
  const { after, before, newShortfall, newlyLate } = diff;
  const pass = after.decision === "pass";
  const source = schedule ?? ref;
  // A zero delta can hide a claim that was already late, an accounting
  // failure or a retry that moved funds despite an on-time payout.
  const retryPaid = candidate.retry !== "0" && after.missing === "0";
  const reason =
    !pass && !retryPaid && after.missing === "0"
      ? (after.issues[0] ?? "No eligible recipients")
      : undefined;
  const existing = newShortfall === "0" && after.missing !== "0";
  const amount = units(
    retryPaid ? candidate.retry : existing ? after.missing : newShortfall,
  );
  const unit = mode !== 2 ? "DEMO " : "";
  const label = retryPaid
    ? "extra on retry"
    : existing
      ? "late at cutoff"
      : "newly late";
  const brief =
    reason ??
    (retryPaid
      ? amount + " extra on retry"
      : units(after.missing) + " " + unit + "late at cutoff");
  return (
    <>
      <div
        className="casegrid diffcards"
        id={mode === 2 ? resultId : undefined}
        role="group"
        aria-label={after.decision.toUpperCase() + " · " + brief}
        tabIndex={mode === 2 ? -1 : undefined}
      >
        <div className={"diffbrief " + (pass ? "good" : "bad")} role="status">
          <b>{after.decision.toUpperCase()}</b>
          <span>{brief}</span>
        </div>
        <Breakdown key={mode} data={data} diff={diff} />
        <section className="card diffdecision" role="status">
          <div>
            <span className={"verdict " + (pass ? "good" : "bad")}>
              {pass ? <CircleCheck /> : <CirclePause />}
              {after.decision.toUpperCase()}
            </span>{" "}
            Candidate · baseline {before.decision.toUpperCase()}
          </div>
          {reason ? (
            <h2 className="diffreason">{reason}</h2>
          ) : (
            <h2 className={amount.length > 10 ? "longvalue" : undefined}>
              {amount}{" "}
              <small>
                {unit}
                {label}
              </small>
            </h2>
          )}
          {schedule ? (
            <p>
              {pass
                ? "All eight eligible rows are paid. Row 1 can claim its 10 DEMO after recovery."
                : "Newly late rows · " + rowList(newlyLate)}
              <br />
              No longer late · {rowList(diff.noLongerLate)}
              <br />
              Still late · {rowList(diff.stillLate)}
            </p>
          ) : mode === 0 ? (
            <p>
              Row 2 loses its slot to row 3. Each run pays 45 DEMO, yet a
              different person misses the cutoff.
            </p>
          ) : mode === 1 ? (
            <p>
              Move past row 1 after the refusal. Both eligible claims settle on
              time and 10 DEMO stays reserved for row 1.
            </p>
          ) : (
            <>
              <p>
                Newly late rows · {rowList(newlyLate)}
                <br />
                No longer late · {rowList(diff.noLongerLate)}
                <br />
                Still late · {rowList(diff.stillLate)}
              </p>
              {after.issues
                .filter((issue) => issue !== reason)
                .map((issue) => (
                  <p key={issue}>{issue}</p>
                ))}
              {after.decision === "recheck" && (
                <p>Include at least one eligible recipient.</p>
              )}
            </>
          )}
          <dl>
            <div>
              <dt>Eligible shortfall</dt>
              <dd>{units(after.missing)}</dd>
            </div>
            <div>
              <dt>Held at cutoff</dt>
              <dd>{units(candidate.held)}</dd>
            </div>
            <div>
              <dt>Paid during repair</dt>
              <dd>{totalPaid(candidate.recovery)}</dd>
            </div>
            <div>
              <dt>Final reserve</dt>
              <dd>{units(candidate.finalReserve)}</dd>
            </div>
            <div>
              <dt>Paid again on retry</dt>
              <dd>{units(candidate.retry)}</dd>
            </div>
          </dl>
          {mode !== 2 && !schedule && (
            <button className="difffix" onClick={() => switchTo(mode ? 0 : 1)}>
              {mode ? (
                <>
                  <RotateCcw /> Revert to the change
                </>
              ) : (
                <>
                  Try the fix <ArrowRight />
                </>
              )}
            </button>
          )}
          <button
            className="diffsummary"
            onClick={() =>
              downloadText(
                "comparison.md",
                comparisonSummary(policy, base, candidate),
              )
            }
          >
            <Download /> Download job summary
          </button>
          <button
            className="diffcsv"
            onClick={() =>
              downloadText(
                "all-claims.csv",
                comparisonCsv(policy, base, candidate),
              )
            }
          >
            <Download /> All {policy.amounts.length}{" "}
            {policy.amounts.length === 1 ? "claim" : "claims"} · CSV
          </button>
        </section>
      </div>
      <section className="card caserun">
        <div className="casetitle">
          <Terminal />
          <h2>Repeat this comparison with Node 24</h2>
        </div>
        <p>
          Save these four files together. The same check runs offline and in
          GitHub Actions. Only PASS exits successfully.
        </p>
        <div className="casecommand">
          <code>{command}</code>
          <CopyValue value={command} label="Copy command" />
        </div>
        <div className="caselinks">
          <button
            className="out"
            onClick={() => downloadText("index.mjs", script)}
          >
            <Download /> index.mjs
          </button>
          {Object.entries({ policy, base, candidate }).map(([key, value]) => (
            <button
              key={key}
              className="out"
              onClick={() => save(key + ".json", value)}
            >
              <FileJson />
              {key}.json
            </button>
          ))}
          <a
            className="out"
            href={repo + "/blob/main/docs/action.md"}
            target="_blank"
            rel="noreferrer"
          >
            Use in a pull request <ArrowUpRight size={15} />
          </a>
        </div>
      </section>
      {mode !== 2 ? (
        <section className="casesources">
          <h2>How this was recorded</h2>
          <p>
            {schedule ? "Seventy schedules and one repair" : "Three local runs"}{" "}
            of Stellar’s unchanged Merkle distribution contract, with synthetic
            amounts and mocked setup and issuer authorizations. The same root
            fixes the recipients and amounts. Refusals consume one attempt. Both
            the baseline and the changed order miss the deadline. The fix is a
            separate recording.
          </p>
          <div className="caselinks">
            <code>npm run case</code>
            <span>
              WASM {short(source.sha256)}{" "}
              <CopyValue value={source.sha256} label="Copy WASM hash" />
            </span>
            <span>
              Merkle root {short(source.root)}{" "}
              <CopyValue value={source.root} label="Copy Merkle root" />
            </span>
            <a className="out" href="#case">
              Try the SDP amounts <ArrowRight size={14} />
            </a>
            <a className="out" href="#review/check">
              Verify Testnet receipts <ArrowRight size={14} />
            </a>
          </div>
        </section>
      ) : (
        <p>
          Results rely on your observations. Verify the asset, row identities
          and source build in your test. Downloaded files include row numbers
          and amounts.
        </p>
      )}
    </>
  );
}
export function CreditComparison({
  mode,
  pick,
}: {
  mode: number;
  pick: (mode: number) => void;
}) {
  const [own, set] = useState<Pair | null>(null);
  const data = mode === 2 ? own : sample(mode === 1);
  const switchTo = (i: number) => {
    pick(i);
    set(null);
  };
  return (
    <div className="opencase comparison">
      <div className="headline">
        <div>
          <div className="kicker">
            <span className="verdict neutral">
              <GitCompareArrows /> Compare traces
            </span>
            {mode === 2 ? "Local inputs" : "Recorded Soroban host"}
          </div>
          <h1>
            {
              [
                "Same amount paid. A different person waits.",
                "Both eligible recipients get paid on time.",
                "Who missed the cutoff?",
              ][mode]
            }
          </h1>
          <p>
            {mode === 2
              ? "Review two runs against one independent payout policy."
              : "Row 1 cannot receive DEMO. Keep the contract, recipients and three-attempt cutoff fixed."}
          </p>
        </div>
        <a className="out" href="#fifo">
          <ArrowLeft size={15} /> Testnet review
        </a>
      </div>
      <div className="comparison-options">
        <div
          className="casetoggle"
          role="group"
          aria-label="Compare payout traces"
        >
          {["Changed order", "Move on", "Use my traces"].map((label, i) => (
            <button
              key={label}
              aria-pressed={mode === i}
              onClick={() => {
                if (mode !== i) switchTo(i);
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <a className="caselaunch" href="#schedules">
          Explore 70 schedules <ArrowRight size={15} />
        </a>
        <a className="caselaunch" href="#exports">
          Compare SDP exports <ArrowRight size={15} />
        </a>
      </div>
      <Activity mode={mode === 2 ? "visible" : "hidden"}>
        <Inputs set={set} />
      </Activity>
      {data && <Result data={data} mode={mode} switchTo={switchTo} />}
    </div>
  );
}
