import { useState } from "react";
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
  comparisonSummary,
  readCreditInput,
  rowList,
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
const amounts = (values: string[]) =>
  units(values.reduce((n, x) => n + BigInt(x), 0n));
const command =
  "node index.mjs policy.json candidate.json --baseline base.json";
const defaults = () =>
  [terms, prior, change].map((d) => JSON.stringify(d, null, 2));

function Inputs({ set }: { set: (next: Pair | null) => void }) {
  const [fields, edit] = useState(defaults);
  const [error, fail] = useState(false);
  const reset = (next: string[]) => {
    edit(next);
    fail(false);
    set(null);
  };
  function review() {
    try {
      const [policy, base, candidate] = fields.map(readCreditInput);
      compareCredits(policy, base, candidate);
      fail(false);
      set({ policy, base, candidate });
    } catch {
      set(null);
      fail(true);
    }
  }
  return (
    <section className="card diffinput">
      <h2>Compare your own test runs</h2>
      <p>
        Paste synthetic data for one asset. Keep the same recipients in the same
        row order and supply every attempt, including refusals. The review stays
        in this tab. Limit each file to 512 KiB.
      </p>
      <div className="casefields">
        {["Reviewer policy", "Baseline credits", "Candidate credits"].map(
          (label, i) => (
            <label key={label}>
              {label}
              <textarea
                value={fields[i]}
                spellCheck={false}
                autoComplete="off"
                onChange={(e) =>
                  reset(fields.map((v, j) => (i === j ? e.target.value : v)))
                }
              />
            </label>
          ),
        )}
      </div>
      <div className="caselinks">
        <button className="primary" onClick={review}>
          Compare locally <ArrowRight />
        </button>
        <button className="out" onClick={() => reset(defaults())}>
          Reset example
        </button>
        <button className="out" onClick={() => reset(["", "", ""])}>
          Clear inputs
        </button>
      </div>
      {error && (
        <p role="alert">
          RECHECK · Check the JSON, unique fields, row numbers, attempt count
          and base units in all three inputs.
        </p>
      )}
    </section>
  );
}

function Breakdown({ data, diff }: { data: Pair; diff: CreditDiff }) {
  const { policy, base, candidate } = data;
  const { before, after, firstChange } = diff;
  const [page, show] = useState(0);
  const start = page * 10;
  const blocked = new Set(policy.blocked);
  const transfers = policy.amounts.map(() => 0);
  for (const { row, credit } of candidate.window)
    if (credit !== "0") transfers[row - 1]++;

  const old = new Set(before.late),
    current = new Set(after.late);
  const step = firstChange === null ? null : firstChange - 1;
  const slots = Array.from(
    { length: Math.min(3, policy.attempts) },
    (_, i) => i + Math.max(0, Math.min(policy.attempts - 3, (step ?? 0) - 1)),
  );
  return (
    <section className="card diffgrid">
      <div className="diffhead">
        <h2>Payment attempts</h2>
        <span>
          {step === null
            ? "All attempts match"
            : "First change · #" + firstChange}
        </span>
      </div>
      <div
        className="diffslots"
        style={{
          gridTemplateColumns:
            "1.1fr repeat(" + slots.length + ", minmax(0, 1fr))",
        }}
      >
        <span>Run</span>
        {slots.map((i) => (
          <span key={i}>#{i + 1}</span>
        ))}
        {[base, candidate].map((t, r) => (
          <div key={r} className="difftrack">
            <b>{r ? "Candidate" : "Baseline"}</b>
            {slots.map((i) => {
              const { row, credit } = t.window[i];
              return (
                <div className={i === step ? "diverged" : ""} key={i}>
                  <b>Row {row}</b>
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
      <table className="diffrows">
        <thead>
          <tr>
            <th scope="col">Claim</th>
            <th scope="col">Baseline</th>
            <th scope="col">Candidate</th>
            <th scope="col">Impact</th>
          </tr>
        </thead>
        <tbody>
          {policy.amounts.slice(start, start + 10).map((due, i) => {
            const j = start + i,
              row = j + 1;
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
                <td>{units(before.paid[j])}</td>
                <td>{units(paid)}</td>
                <td>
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
            <th scope="row">Paid</th>
            <td>{amounts(before.paid)}</td>
            <td>{amounts(after.paid)}</td>
            <td>
              {amounts(before.paid) === amounts(after.paid)
                ? "Same total"
                : "Total changed"}
            </td>
          </tr>
        </tfoot>
      </table>
      {policy.amounts.length > 10 && (
        <div className="diffpages">
          <button disabled={page === 0} onClick={() => show(page - 1)}>
            <ArrowLeft />
            Previous
          </button>
          {start + 1}–{Math.min(start + 10, policy.amounts.length)} of{" "}
          {policy.amounts.length}
          <button
            disabled={start + 10 >= policy.amounts.length}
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
function Result({
  data,
  mode,
  switchTo,
}: {
  data: Pair;
  mode: number;
  switchTo: (i: number) => void;
}) {
  const { policy, base, candidate } = data;
  const diff = compareCredits(policy, base, candidate);
  const { after, before, newShortfall, newlyLate } = diff;
  const pass = after.decision === "pass";
  return (
    <>
      <div className="casegrid diffcards">
        <div className={"diffbrief " + (pass ? "good" : "bad")} role="status">
          <b>{after.decision.toUpperCase()}</b>
          <span>
            {units(after.missing)} {mode !== 2 && "DEMO "}late at cutoff
          </span>
        </div>
        <Breakdown data={data} diff={diff} />
        <section className="card diffdecision" role="status">
          <div>
            <span className={"verdict " + (pass ? "good" : "bad")}>
              {pass ? <CircleCheck /> : <CirclePause />}
              {after.decision.toUpperCase()}
            </span>{" "}
            Candidate · baseline {before.decision.toUpperCase()}
          </div>
          <h2>
            {units(newShortfall)}{" "}
            <small>{mode !== 2 && "DEMO "}newly late</small>
          </h2>
          {mode === 0 ? (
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
              {after.issues.map((reason) => (
                <p key={reason}>{reason}</p>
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
              <dd>{amounts(candidate.recovery)}</dd>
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
          {mode !== 2 && (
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
          <CopyValue value={command} />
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
            Three local runs of Stellar’s unchanged Merkle distribution
            contract, with synthetic amounts and mocked setup and issuer
            authorizations. The same root fixes the recipients and amounts.
            Refusals consume one attempt. Both the baseline and the changed
            order miss the deadline. The fix is a third recording.
          </p>
          <div className="caselinks">
            <code>npm run case</code>
            <span>
              WASM {short(ref.sha256)} <CopyValue value={ref.sha256} />
            </span>
            <span>
              Merkle root {short(ref.root)} <CopyValue value={ref.root} />
            </span>
            <a className="out" href="#case">
              Try the SDP amounts <ArrowRight size={14} />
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
export function CreditComparison() {
  const [mode, pick] = useState(0);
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
      <div hidden={mode !== 2}>
        <Inputs set={set} />
      </div>
      {data && (
        <Result key={mode} data={data} mode={mode} switchTo={switchTo} />
      )}
    </div>
  );
}
